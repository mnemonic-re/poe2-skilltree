import type {
  RawData,
  RawNode,
  RawEdge,
  RawGrantedSkill,
  SkillDescription,
  ParsedTree,
  TreeNode,
  TreeEdge,
  NodeKind,
  NodeOverride,
  SkillOverride,
} from "../types";
import { DATASET } from "./dataset";
import { ASCENDANCY_BACKGROUNDS } from "./backgrounds";
import { cleanStat } from "./text";

const ARC_TOL = 0.14; // radius mismatch tolerance for treating an edge as an arc

/** Preserve every supplied skill tab and its current exported values. */
function grantedSkills(skill?: RawGrantedSkill): SkillDescription[] | undefined {
  if (!skill) return undefined;
  const text = (p: { name: string; values: [string, number][] }) => cleanStat(
    `${p.name}${p.name && p.values.length ? ": " : ""}${p.values.map(([value]) => value).join(", ")}`);
  const tags = cleanStat(skill.properties?.find((p) => !p.values.length)?.name ?? "").split(", ").filter(Boolean);
  const tabs = skill.gemTabs?.flatMap((tab) => tab.pages.map((page) => ({ tab, page }))) ?? [];
  return (tabs.length ? tabs : [{ tab: { name: skill.typeLine }, page: { skillName: skill.typeLine, stats: [], properties: [] } }]).map(({ tab, page }, index) => ({
    name: page.skillName ?? tab.name ?? skill.typeLine,
    category: tags[0] ?? "Skill", tags: tags.slice(1),
    properties: [...(index === 0 ? skill.properties?.filter((p) => p.values.length) ?? [] : []), ...(page.properties ?? [])].map(text),
    requirements: [...(skill.requirements ?? []), ...(skill.weaponRequirements ?? [])].map(text),
    description: index === 0 ? cleanStat(skill.secDescrText ?? "") : "",
    stats: (page.stats ?? []).map(cleanStat), quality: [],
  }));
}

/** Ascendancy variants share their base geometry and replace effects by export ID. */
function expandAscendancyVariants(raw: RawData): RawData {
  const expanded = { ...raw, nodes: { ...raw.nodes } };
  for (const cls of raw.classes) for (const asc of cls.ascendancies) {
    if (!asc.overridePairs || Object.values(raw.nodes).some((n) => n.ascendancyId === asc.id && n.isAscendancyStart)) continue;
    const sourceId = raw.nodes[Object.keys(asc.overridePairs)[0]]?.ascendancyId;
    if (!sourceId) throw new Error(`Missing base geometry for ${asc.name}.`);
    const base = Object.entries(raw.nodes).filter(([, n]) => n.ascendancyId === sourceId);
    const keys = new Map(base.map(([key]) => [key, `variant:${asc.id}:${key}`]));
    for (const [key, node] of base) {
      const overrideId = asc.overridePairs[key];
      const entry = overrideId === undefined ? undefined : raw.skillOverrides?.[String(overrideId)];
      const override = Array.isArray(entry) ? entry.find((n) => (n as RawNode).ascendancyId === asc.id) : entry;
      if (overrideId !== undefined && !override) throw new Error(`Missing ${asc.name} override: ${overrideId}.`);
      expanded.nodes[keys.get(key)!] = { ...node, ...override, ascendancyId: asc.id,
        name: node.isAscendancyStart ? asc.name : override?.name ?? node.name,
        in: (node.in ?? []).filter((k) => keys.has(String(k))).map((k) => keys.get(String(k))!),
        out: (node.out ?? []).filter((k) => keys.has(String(k))).map((k) => keys.get(String(k))!),
        connections: (node.connections ?? []).filter((e) => keys.has(String(e.to))).map((e) => ({ ...e, to: keys.get(String(e.to))! })),
        unlockConstraint: node.unlockConstraint ? { ...node.unlockConstraint,
          nodes: node.unlockConstraint.nodes?.map((k) => keys.get(String(k)) ?? k) } : undefined,
      };
    }
  }
  return expanded;
}

export function classifyKind(n: RawNode): NodeKind {
  if (n.ascendancyId) {
    if (n.isAscendancyStart) return "ascStart";
    if (n.isNotable || n.isKeystone) return "ascNotable";
    return "ascNormal";
  }
  if (n.isKeystone) return "keystone";
  if (n.isNotable) return "notable";
  if (n.isMastery) return "mastery";
  if (n.isJewelSocket) return "jewel";
  return "small";
}

export type ProgressFn = (loaded: number, total: number) => void;

async function fetchTextWithProgress(url: string, onProgress?: ProgressFn): Promise<string> {
  const res = await fetch(url, { signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`Unable to load tree data (HTTP ${res.status}).`);
  const total = Number(res.headers.get("content-length") || 0);
  if (!res.body || !total) {
    const text = await res.text();
    onProgress?.(text.length, text.length);
    return text;
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.length;
    onProgress?.(received, total);
  }
  const all = new Uint8Array(received);
  let pos = 0;
  for (const c of chunks) {
    all.set(c, pos);
    pos += c.length;
  }
  return new TextDecoder().decode(all);
}

/** Load the single canonical export and reject mismatched/cached revisions. */
export async function loadTree(onProgress?: ProgressFn): Promise<ParsedTree> {
  const text = await fetchTextWithProgress(
    `${import.meta.env.BASE_URL}data/${DATASET.file}?v=${encodeURIComponent(DATASET.revision)}`,
    onProgress
  );
  const raw = JSON.parse(text);
  // Hash JSON content consistently across platforms, independent of file encoding layout.
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(raw)));
  const hash = Array.from(new Uint8Array(digest), (v) => v.toString(16).padStart(2, "0")).join("");
  if (hash !== DATASET.sha256 || DATASET.revision !== `poe2-${DATASET.gameVersion}-${hash.slice(0, 12)}`) {
    throw new Error("Tree data does not match its declared revision. Refresh or update the data manifest.");
  }
  return parseTree(raw);
}

/** Parse and validate references before exposing the graph to allocation or rendering. */
export function parseTree(raw: RawData): ParsedTree {
  if (!raw || !raw.nodes || !Array.isArray(raw.classes) || (raw.edges !== undefined && !Array.isArray(raw.edges)) ||
      ![raw.min_x, raw.min_y, raw.max_x, raw.max_y].every(Number.isFinite) ||
      raw.max_x <= raw.min_x || raw.max_y <= raw.min_y) {
    throw new Error("Invalid passive-tree export structure or bounds.");
  }
  raw = expandAscendancyVariants(raw);

  const nodes = new Map<string, TreeNode>();
  const nodeList: TreeNode[] = [];
  const classStart = new Map<number, TreeNode>();
  const ascStart = new Map<string, TreeNode>();
  const effectKeys = new Map<string, string>();
  for (const [key, n] of Object.entries(raw.nodes)) for (const variant of n.variantEffects ?? []) {
    effectKeys.set(String(variant.effect), `effect:${key}:${variant.effect}`);
  }

  for (const [key, n] of Object.entries(raw.nodes)) {
    if (key === "root") continue; // export-only synthetic root, never allocatable
    if (!Number.isFinite(n.x) || !Number.isFinite(n.y)) throw new Error(`Node ${key} has no valid position.`);
    const tn: TreeNode = {
      key,
      id: n.id,
      name: n.name ?? "",
      icon: n.icon,
      kind: classifyKind(n),
      ascendancyId: n.ascendancyId,
      classStartIndex: n.classStartIndex,
      stats: n.stats ?? [],
      flavourText: n.flavourText ?? [],
      group: n.group,
      orbit: n.orbit ?? 0,
      x: n.x!,
      y: n.y!,
      grantedPassivePoints: n.grantedPassivePoints,
      passivePointsGranted: n.passivePointsGranted,
      weaponPassivePointsGranted: n.weaponPassivePointsGranted,
      isFree: n.isFree,
      isMultipleChoice: n.isMultipleChoice || n.isMultipleChoiceVariant,
      isMultipleChoiceOption: n.isMultipleChoiceOption,
      multipleChoiceParent: n.multipleChoiceParent == null ? undefined : String(n.multipleChoiceParent),
      unlockConstraint: n.unlockConstraint ? { ...n.unlockConstraint,
        nodes: n.unlockConstraint.nodes?.map((k) => raw.nodes[String(k)] ? k : effectKeys.get(String(k)) ?? k) } : undefined,
      skills: grantedSkills(n.grantedSkill),
    };
    nodes.set(key, tn);
    nodeList.push(tn);

    if (n.classStartIndex) for (const ci of n.classStartIndex) classStart.set(ci, tn);
    if (n.isAscendancyStart && n.ascendancyId && !ascStart.has(n.ascendancyId)) {
      ascStart.set(n.ascendancyId, tn);
    }
    for (const variant of n.variantEffects ?? []) {
      const optionKey = `effect:${key}:${variant.effect}`;
      const option: TreeNode = { ...tn, key: optionKey, hidden: true, icon: undefined,
        kind: n.ascendancyId ? "ascNormal" : "small",
        name: variant.grantedSkill?.typeLine ?? cleanStat(variant.stats?.[0] ?? `Option ${variant.effect}`),
        stats: variant.stats ?? [], skills: grantedSkills(variant.grantedSkill),
        isMultipleChoice: false, isMultipleChoiceOption: true, multipleChoiceParent: key,
        unlockConstraint: undefined, isFree: true };
      nodes.set(optionKey, option);
      nodeList.push(option);
    }
  }

  // Build edges with arc geometry where the connection follows an orbit.
  const edges: TreeEdge[] = [];
  const seen = new Set<string>();
  // Official 1.0 exports store orbit geometry on each node's connections.
  // Include ordinary in/out links as well; the existing edge deduplication
  // preserves connection geometry while keeping one undirected graph edge.
  const exportedEdges: RawEdge[] = raw.edges ?? [
    ...Object.entries(raw.nodes).flatMap(([from, n]) => (n.connections ?? []).map((e) => ({ ...e, from }))),
    ...Object.entries(raw.nodes).flatMap(([from, n]) => [...(n.out ?? []), ...(n.in ?? [])].map((to) => ({ from, to }))),
  ];
  for (const e of exportedEdges) {
    const fromKey = String(e.from);
    const toKey = String(e.to);
    const a = nodes.get(fromKey);
    const b = nodes.get(toKey);
    if (fromKey === "root" || toKey === "root") {
      if (!raw.nodes[fromKey] || !raw.nodes[toKey]) throw new Error("Invalid synthetic-root connection.");
      continue;
    }
    if (!a || !b) throw new Error(`Connection references a missing node: ${fromKey} → ${toKey}.`);
    const sig = fromKey < toKey ? `${fromKey}-${toKey}` : `${toKey}-${fromKey}`;
    if (seen.has(sig)) continue;
    seen.add(sig);

    const edge: TreeEdge = { fromKey, toKey, fx: a.x, fy: a.y, tx: b.x, ty: b.y };
    // Hide ascendancy-start spokes and any edge crossing between an ascendancy
    // and the rest of the tree (e.g. Pathfinder's "Path of the X" connectors).
    // Kept in adjacency for pathing; just not drawn.
    if (a.ascendancyId !== b.ascendancyId)
      edge.hidden = true;
    // tag intra-ascendancy edges so they can be offset to centre when selected
    if (a.ascendancyId && a.ascendancyId === b.ascendancyId) edge.asc = a.ascendancyId;

    if (e.orbit && typeof e.orbitX === "number" && typeof e.orbitY === "number") {
      const cx = e.orbitX;
      const cy = e.orbitY;
      const r = Math.hypot(a.x - cx, a.y - cy);
      const r2 = Math.hypot(b.x - cx, b.y - cy);
      if (r > 1 && Math.abs(r2 - r) / r < ARC_TOL) {
        const a0 = Math.atan2(a.y - cy, a.x - cx);
        const a1 = Math.atan2(b.y - cy, b.x - cx);
        let d = a1 - a0;
        while (d > Math.PI) d -= 2 * Math.PI;
        while (d < -Math.PI) d += 2 * Math.PI;
        if (Math.abs(d) > 0.001) {
          edge.arc = { cx, cy, r, a0, a1: a0 + d, ccw: d < 0 };
        }
      }
    }
    edges.push(edge);
  }
  for (const n of nodeList) if (n.hidden && n.isMultipleChoiceOption && n.multipleChoiceParent) {
    const parent = nodes.get(n.multipleChoiceParent)!;
    edges.push({ fromKey: parent.key, toKey: n.key, fx: parent.x, fy: parent.y,
      tx: n.x, ty: n.y, asc: n.ascendancyId, hidden: true });
  }

  // Undirected adjacency for pathfinding.
  const adjacency = new Map<string, string[]>();
  const addAdj = (a: string, b: string) => {
    let l = adjacency.get(a);
    if (!l) adjacency.set(a, (l = []));
    l.push(b);
  };
  for (const e of edges) {
    addAdj(e.fromKey, e.toKey);
    addAdj(e.toKey, e.fromKey);
  }
  for (const [key, n] of Object.entries(raw.nodes)) {
    if (key === "root") continue;
    for (const target of [...(n.in ?? []), ...(n.out ?? [])]) {
      if (target !== "root" && !adjacency.get(key)?.includes(String(target))) {
        throw new Error(`Missing exported connection: ${key} → ${target}.`);
      }
    }
  }

  // Per-class start-node overrides (e.g. Huntress/Witch/Druid reshape some
  // shared start nodes). overridePairs maps node id -> skillOverrides id.
  const skillOverrides = raw.skillOverrides ?? {};
  const classOverrides = new Map<number, Map<string, NodeOverride>>();
  raw.classes.forEach((c, i) => {
    if (!c.overridePairs) return;
    const m = new Map<string, NodeOverride>();
    for (const [nodeId, ovId] of Object.entries(c.overridePairs)) {
      // This pinned GGG export contains two stale Druid override keys. Exceptions
      // are explicit metadata, so new missing references still fail replacement checks.
      const stale = DATASET.exportExceptions.staleOverrides as Record<string, string[]>;
      if (!nodes.has(nodeId) && stale[String(i)]?.includes(nodeId)) continue;
      const ov = skillOverrides[String(ovId)];
      const pick: SkillOverride | undefined = Array.isArray(ov)
        ? ov.find((e) => (e.id ?? "").toLowerCase().startsWith(c.name.toLowerCase())) ?? ov[0]
        : ov;
      if (!nodes.has(nodeId) || !pick) throw new Error(`Invalid class override for ${c.name}: ${nodeId}.`);
      m.set(String(nodeId), { name: pick.name, stats: pick.stats ?? [], icon: pick.icon });
    }
    if (m.size) classOverrides.set(i, m);
  });

  for (const n of nodeList) {
    if (n.isMultipleChoiceOption && (!n.multipleChoiceParent || !nodes.get(n.multipleChoiceParent)?.isMultipleChoice)) {
      throw new Error(`Missing choice parent for ${n.name}.`);
    }
    const constraint = n.unlockConstraint;
    if (constraint && (Object.keys(constraint).some((k) => k !== "nodes" && k !== "ascendancy") ||
        (constraint.nodes && (!Array.isArray(constraint.nodes) || constraint.nodes.some((k) => !nodes.has(String(k))))) ||
        (constraint.ascendancy && !ascStart.has(constraint.ascendancy)))) {
      throw new Error(`Unsupported or invalid unlock requirement for ${n.name}.`);
    }
  }
  // Keep class indices stable for existing saves; filter only their selectable ascendancies.
  const classes = raw.classes.map((c, i) => {
    if (!c || typeof c.name !== "string" || !Array.isArray(c.ascendancies) || !classStart.has(i)) {
      throw new Error(`Missing class metadata or start for class ${i}.`);
    }
    return { ...c, ascendancies: c.ascendancies.filter((a) => a && a.name && !a.name.startsWith("[DNT") && ascStart.has(a.id)).map((a) => ({ ...a,
      backgroundFrame: a.id === "Witch3b" ? "classWitch:Class4" : `class${c.name}:Class${a.id.match(/\d$/)?.[0]}` })) };
  });

  // Unreleased GGG ascendancies contain empty placeholder graphs. Remove the
  // whole graph from rendering, hit testing and allocation; our reveal layers
  // are added separately with their own IDs after parsing the official export.
  const availableAscendancies = new Set(classes.flatMap((c) => c.ascendancies.map((a) => a.id)));
  for (const n of nodeList) {
    if (n.ascendancyId && !availableAscendancies.has(n.ascendancyId)) nodes.delete(n.key);
  }
  for (const id of ascStart.keys()) if (!availableAscendancies.has(id)) ascStart.delete(id);
  for (const key of adjacency.keys()) {
    if (!nodes.has(key)) adjacency.delete(key);
    else adjacency.set(key, adjacency.get(key)!.filter((target) => nodes.has(target)));
  }

  // Move complete ascendancy diagrams with their artwork. The export's artwork
  // offset locates its original centre relative to the start pin; only a shared
  // translation is applied, preserving node spacing and orbit geometry.
  const translations = new Map<string, { dx: number; dy: number }>();
  for (const c of classes) for (const a of c.ascendancies) {
    const p = ASCENDANCY_BACKGROUNDS.find((p) => p.className === c.name && p.frame === a.backgroundFrame);
    const start = ascStart.get(a.id);
    if (!p || !start || a.offsetX === undefined || a.offsetY === undefined) continue;
    translations.set(a.id, { dx: p.x - start.x - a.offsetX, dy: p.y - start.y - a.offsetY });
  }
  for (const n of nodes.values()) {
    const delta = n.ascendancyId && translations.get(n.ascendancyId);
    if (delta) { n.x += delta.dx; n.y += delta.dy; }
  }
  for (const e of edges) {
    const from = nodes.get(e.fromKey), to = nodes.get(e.toKey);
    if (!from || !to) continue;
    e.fx = from.x; e.fy = from.y; e.tx = to.x; e.ty = to.y;
    const delta = e.asc && translations.get(e.asc);
    if (delta && e.arc) { e.arc.cx += delta.dx; e.arc.cy += delta.dy; }
  }
  return {
    version: DATASET.gameVersion,
    revision: DATASET.revision,
    nodes,
    nodeList: nodeList.filter((n) => nodes.has(n.key)),
    edges: edges.filter((e) => nodes.has(e.fromKey) && nodes.has(e.toKey)),
    classes,
    bounds: { minX: raw.min_x, minY: raw.min_y, maxX: raw.max_x, maxY: raw.max_y },
    classStart,
    ascStart,
    classOverrides,
    adjacency,
  };
}
