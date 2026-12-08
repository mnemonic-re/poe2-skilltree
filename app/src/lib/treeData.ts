import type {
  RawData,
  RawNode,
  ParsedTree,
  TreeNode,
  TreeEdge,
  NodeKind,
  NodeOverride,
  SkillOverride,
} from "../types";
import { DATASET } from "./dataset";

const ARC_TOL = 0.14; // radius mismatch tolerance for treating an edge as an arc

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
  if (!raw || !raw.nodes || !Array.isArray(raw.classes) || !Array.isArray(raw.edges) ||
      ![raw.min_x, raw.min_y, raw.max_x, raw.max_y].every(Number.isFinite) ||
      raw.max_x <= raw.min_x || raw.max_y <= raw.min_y) {
    throw new Error("Invalid passive-tree export structure or bounds.");
  }

  const nodes = new Map<string, TreeNode>();
  const nodeList: TreeNode[] = [];
  const classStart = new Map<number, TreeNode>();
  const ascStart = new Map<string, TreeNode>();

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
      isMultipleChoice: n.isMultipleChoice,
      isMultipleChoiceOption: n.isMultipleChoiceOption,
      multipleChoiceParent: n.multipleChoiceParent == null ? undefined : String(n.multipleChoiceParent),
      unlockConstraint: n.unlockConstraint,
    };
    nodes.set(key, tn);
    nodeList.push(tn);

    if (n.classStartIndex) for (const ci of n.classStartIndex) classStart.set(ci, tn);
    if (n.isAscendancyStart && n.ascendancyId && !ascStart.has(n.ascendancyId)) {
      ascStart.set(n.ascendancyId, tn);
    }
  }

  // Build edges with arc geometry where the connection follows an orbit.
  const edges: TreeEdge[] = [];
  const seen = new Set<string>();
  for (const e of raw.edges) {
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
    if (a.kind === "ascStart" || b.kind === "ascStart" || a.ascendancyId !== b.ascendancyId)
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
    return { ...c, ascendancies: c.ascendancies.filter((a) => a && a.name && !a.name.startsWith("[DNT") && ascStart.has(a.id)) };
  });
  return {
    version: DATASET.gameVersion,
    revision: DATASET.revision,
    nodes,
    nodeList,
    edges,
    classes,
    bounds: { minX: raw.min_x, minY: raw.min_y, maxX: raw.max_x, maxY: raw.max_y },
    classStart,
    ascStart,
    classOverrides,
    adjacency,
  };
}
