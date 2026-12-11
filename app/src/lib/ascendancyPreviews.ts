import assassin from "../../../data/assassin-preview.json";
import abyssalLich from "../../../data/abyssal-lich-preview.json";
import infiltrator from "../../../data/infiltrator.json";
import knight from "../../../data/knight.json";
import { DATASET } from "./dataset";
import { ASCENDANCY_BACKGROUNDS } from "./backgrounds";
import type { NodeKind, ParsedTree, SkillDescription, TreeNode } from "../types";

interface RevealChoice {
  descriptionPending?: boolean;
  id: string;
  name: string;
  stats: string[];
  skills?: SkillDescription[];
  definitions?: { name: string; text: string[] }[];
  flavourText?: string[];
}

interface PreviewDefinition {
  allocatable?: boolean;
  id: string;
  name: string;
  className: string;
  backgroundFrame: string;
  iconAtlas: string;
  reference: { x: number; y: number; size: number };
  nodes: { id: string; name: string; kind: NodeKind; x: number; y: number; icon?: string; stats: string[];
    previewSocket?: boolean;
    choices?: RevealChoice[];
    flavourText?: string[]; skills?: SkillDescription[]; definitions?: { name: string; text: string[] }[] }[];
  edges: string[][];
  curves?: Record<string, { x: number; y: number }>;
  arcs?: Record<string, { cx: number; cy: number; r: number; a0: number; a1: number; ccw: boolean }>;
}

export const ASCENDANCY_PREVIEWS = (DATASET.gameVersion === "1.0.0" ? [] : [assassin, infiltrator, knight, abyssalLich]) as PreviewDefinition[];

/**
 * Add supplied ascendancy layers without changing the official export or save revision.
 * Read-only reveals remain blocked; diagrams marked allocatable use normal rules.
 * Screenshot coordinates are registered to the existing artwork, then transformed
 * into world coordinates. Namespaced IDs cannot be confused with official skill IDs.
 */
export function addAscendancyPreviews(tree: ParsedTree): ParsedTree {
  const out: ParsedTree = { ...tree, nodes: new Map(tree.nodes), nodeList: [...tree.nodeList], edges: [...tree.edges],
    classes: tree.classes.map((c) => ({ ...c, ascendancies: [...c.ascendancies] })),
    ascStart: new Map(tree.ascStart), adjacency: new Map(tree.adjacency) };
  for (const preview of ASCENDANCY_PREVIEWS) {
    const background = ASCENDANCY_BACKGROUNDS.find((p) => p.frame === preview.backgroundFrame && p.className === preview.className);
    const cls = out.classes.find((c) => c.name === preview.className);
    if (!background || !cls) throw new Error(`Missing artwork/class for ${preview.name}.`);
    const keyOf = (id: string) => `${preview.id}:${id}`;
    const scale = background.size / preview.reference.size;
    for (const n of preview.nodes) {
      const key = keyOf(n.id);
      if (out.nodes.has(key)) throw new Error(`Duplicate reveal node: ${key}.`);
      const node: TreeNode = {
        key, name: n.name, kind: n.kind, ascendancyId: preview.id, ascendancyName: preview.name,
        x: background.x - background.size / 2 + (n.x - preview.reference.x) * scale,
        y: background.y - background.size / 2 + (n.y - preview.reference.y) * scale,
        orbit: 0, stats: n.stats, flavourText: n.flavourText ?? [], preview: !preview.allocatable,
        icon: n.icon, iconAtlas: preview.iconAtlas, skills: n.skills, definitions: n.definitions,
        previewSocket: n.previewSocket,
        isMultipleChoice: !!n.choices?.length,
      };
      out.nodes.set(key, node);
      out.nodeList.push(node);
      out.adjacency.set(key, []);
      if (node.kind === "ascStart") out.ascStart.set(preview.id, node);
      // These choices occupy the same numbered socket in the supplied image.
      // Represent them as free leaf effects so existing ownership, exclusivity,
      // refund and save validation rules apply without inventing world positions.
      for (const choice of n.choices ?? []) {
        const optionKey = keyOf(choice.id);
        if (out.nodes.has(optionKey)) throw new Error(`Duplicate choice: ${optionKey}.`);
        const option: TreeNode = { ...node, ...choice, key: optionKey, icon: undefined,
          kind: "ascNormal", hidden: true, isMultipleChoice: false,
          isMultipleChoiceOption: true, multipleChoiceParent: key,
          flavourText: choice.flavourText ?? [], skills: choice.skills, definitions: choice.definitions };
        out.nodes.set(optionKey, option);
        out.nodeList.push(option);
        out.adjacency.set(optionKey, [key]);
        out.adjacency.get(key)!.push(optionKey);
        out.edges.push({ fromKey: key, toKey: optionKey, fx: node.x, fy: node.y,
          tx: node.x, ty: node.y, asc: preview.id, hidden: true });
      }
    }
    for (const [from, to] of preview.edges) {
      const a = out.nodes.get(keyOf(from)), b = out.nodes.get(keyOf(to));
      if (!a || !b) throw new Error(`Missing reveal connection endpoint: ${from} → ${to}.`);
      const control = preview.curves?.[`${from}|${to}`];
      const curve = control ? {
        cx: background.x - background.size / 2 + (control.x - preview.reference.x) * scale,
        cy: background.y - background.size / 2 + (control.y - preview.reference.y) * scale,
      } : undefined;
      // Preserve source-export orbit geometry when the preview comes from JSON;
      // only the shared artwork transform changes centres/radii, never the angles.
      const sourceArc = preview.arcs?.[`${from}|${to}`];
      const arc = sourceArc ? { ...sourceArc,
        cx: background.x - background.size / 2 + (sourceArc.cx - preview.reference.x) * scale,
        cy: background.y - background.size / 2 + (sourceArc.cy - preview.reference.y) * scale,
        r: sourceArc.r * scale,
      } : undefined;
      out.edges.push({ fromKey: a.key, toKey: b.key, fx: a.x, fy: a.y, tx: b.x, ty: b.y, asc: preview.id, curve, arc });
      out.adjacency.get(a.key)!.push(b.key);
      out.adjacency.get(b.key)!.push(a.key);
    }
    if (!out.ascStart.has(preview.id)) throw new Error(`Missing reveal start for ${preview.name}.`);
    cls.ascendancies.push({ id: preview.id, name: preview.name, preview: !preview.allocatable, backgroundFrame: preview.backgroundFrame });
  }
  return out;
}
