import { pathFrom } from "./allocation";
import { budgetError, isClassAvailable, nodeRestriction, ownsAscendancy, pruneBuild, validateBuild } from "./buildRules";
import { DATASET } from "./dataset";
import type { ParsedTree, TreeNode } from "../types";

export const ASC_BUDGET = DATASET.ascendancyBudget;

// Weapon-set tag on an allocated main-tree node: 0 = shared (gold),
// 1 = Set I (red), 2 = Set II (green).
export type Tag = 0 | 1 | 2;

export interface BuildState {
  selectedClass: number | null;
  selectedAsc: string | null;
  mode: Tag;
  alloc: Map<string, Tag>;
  ascAlloc: Set<string>;
  baseBudget: number;
  error: string | null;
}

export const initialBuild: BuildState = {
  selectedClass: null, selectedAsc: null, mode: 0,
  alloc: new Map(), ascAlloc: new Set(), baseBudget: DATASET.passiveBudget, error: null,
};

export type BuildAction =
  | { type: "chooseOption"; node: TreeNode; tree: ParsedTree }
  | { type: "selectClass"; idx: number | null; tree: ParsedTree }
  | { type: "selectAsc"; id: string | null; tree: ParsedTree }
  | { type: "clickNode"; node: TreeNode; tree: ParsedTree; isRightClick?: boolean }
  | { type: "setMode"; mode: Tag }
  | { type: "setBudget"; n: number; tree: ParsedTree }
  | { type: "clear" }
  | { type: "loadBuild"; build: Omit<BuildState, "error">; tree: ParsedTree };

/** Shared proposal for hover and click; no allocation may bypass the final validator. */
function allocationProposal(tree: ParsedTree, s: BuildState, node: TreeNode): { keys: string[]; tag: Tag; error: string | null } {
  const tag = node.ascendancyId ? 0 : s.mode;
  const reject = (error: string) => ({ keys: [], tag, error });
  const restriction = nodeRestriction(tree, s, node, tag);
  // Choice parents may be part of the path, so check the option again after constructing it.
  if (restriction && !node.isMultipleChoiceOption) return reject(restriction);
  let sources: Set<string>;
  if (node.ascendancyId) {
    const start = tree.ascStart.get(node.ascendancyId);
    if (!start || !ownsAscendancy(tree, s.selectedClass, node.ascendancyId) || s.selectedAsc !== node.ascendancyId) return reject("Choose an ascendancy belonging to your class.");
    if (start.key === node.key || s.ascAlloc.has(node.key)) return reject("This node is already allocated.");
    sources = new Set([start.key, ...s.ascAlloc]);
  } else {
    const start = s.selectedClass === null ? null : tree.classStart.get(s.selectedClass);
    if (!start) return reject("Select a class first.");
    if (node.classStartIndex?.length || s.alloc.has(node.key)) return reject("This node is already allocated or is a class start.");
    sources = new Set([start.key, ...s.ascAlloc]);
    for (const [key, layer] of s.alloc) if (layer === 0 || layer === tag) sources.add(key);
  }
  const path = pathFrom(tree.adjacency, sources, node.key, (key) => {
    const n = tree.nodes.get(key);
    if (!n) return false;
    if (node.ascendancyId) {
      return n.ascendancyId === node.ascendancyId &&
        // An option is a leaf choice, never a bridge used to bypass its paid parent.
        (!n.isMultipleChoiceOption || key === node.key) &&
        (!n.unlockConstraint || !nodeRestriction(tree, s, n, tag));
    }
    const layer = s.alloc.get(key);
    return !n.ascendancyId && !n.classStartIndex?.length && (layer === undefined || layer === 0 || layer === tag) && !nodeRestriction(tree, s, n, tag);
  });
  if (!path) return reject("No eligible path reaches this node. Check its prerequisites.");
  const next = { ...s, alloc: new Map(s.alloc), ascAlloc: new Set(s.ascAlloc) };
  for (const key of path) node.ascendancyId ? next.ascAlloc.add(key) : next.alloc.set(key, tag);
  return { keys: path, tag, error: validateBuild(tree, next) };
}

/** Preview is invalidated on every build change as well as hover changes. */
export function previewAllocation(tree: ParsedTree, s: BuildState, node: TreeNode): { keys: string[]; tag: Tag } | null {
  const proposal = allocationProposal(tree, s, node);
  return proposal.error ? null : proposal;
}

/** Reducer guards every entry point, including programmatic selections and imports. */
export function buildReducer(s: BuildState, a: BuildAction): BuildState {
  const fail = (error: string): BuildState => ({ ...s, error });
  switch (a.type) {
    case "chooseOption": {
      if (!a.node.isMultipleChoiceOption) return fail("This node is not a choice option.");
      const current = [...s.ascAlloc].find((key) => key !== a.node.key &&
        a.tree.nodes.get(key)?.multipleChoiceParent === a.node.multipleChoiceParent);
      // Swap free leaf effects atomically. If the replacement fails any normal
      // allocation check, preserve the original choice and return its error.
      const next = current ? buildReducer(s, { type: "clickNode", tree: a.tree, node: a.tree.nodes.get(current)! }) : s;
      const result = buildReducer(next, { type: "clickNode", tree: a.tree, node: a.node });
      return result.error ? fail(result.error) : result;
    }
    case "selectClass":
      if (a.idx !== null && !isClassAvailable(a.tree, a.idx)) return fail("This class is not available in the current dataset.");
      if (a.idx === s.selectedClass) return { ...s, error: null };
      return { ...initialBuild, baseBudget: s.baseBudget, selectedClass: a.idx, alloc: new Map(), ascAlloc: new Set() };
    case "selectAsc": {
      if (a.id && !ownsAscendancy(a.tree, s.selectedClass, a.id)) return fail("Choose an ascendancy belonging to your class.");
      if (a.id === s.selectedAsc) return { ...s, error: null };
      // Changing ascendancy starts a fresh allocation, just like changing class.
      // Clear shared and weapon-set passives as well as ascendancy choices.
      return { ...initialBuild, baseBudget: s.baseBudget, selectedClass: s.selectedClass,
        selectedAsc: a.id, alloc: new Map(), ascAlloc: new Set() };
    }
    case "setMode": return [0, 1, 2].includes(a.mode) ? { ...s, mode: a.mode, error: null } : s;
    case "setBudget": {
      const next = { ...s, baseBudget: a.n };
      const error = validateBuild(a.tree, next);
      return error ? fail(error) : { ...next, error: null };
    }
    case "clear": return { ...s, alloc: new Map(), ascAlloc: new Set(), error: null };
    case "clickNode": {
      const { node, tree } = a;
      const inAsc = !!node.ascendancyId;
      const current = inAsc ? s.ascAlloc.has(node.key) : s.alloc.has(node.key);
      if (current) {
        const next = { ...s, alloc: new Map(s.alloc), ascAlloc: new Set(s.ascAlloc) };
        inAsc ? next.ascAlloc.delete(node.key) : next.alloc.delete(node.key);
        const pruned = pruneBuild(tree, next);
        const error = budgetError(tree, pruned);
        return error ? fail(error) : { ...s, ...pruned, error: null };
      }
      if (a.isRightClick) return s;
      const proposal = allocationProposal(tree, s, node);
      if (proposal.error) return fail(proposal.error);
      const next = { ...s, alloc: new Map(s.alloc), ascAlloc: new Set(s.ascAlloc), error: null };
      for (const key of proposal.keys) inAsc ? next.ascAlloc.add(key) : next.alloc.set(key, proposal.tag);
      return next;
    }
    case "loadBuild": {
      const error = validateBuild(a.tree, a.build);
      return error ? fail(error) : { ...a.build, alloc: new Map(a.build.alloc), ascAlloc: new Set(a.build.ascAlloc), error: null };
    }
  }
}
