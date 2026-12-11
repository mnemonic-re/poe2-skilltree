import type { ParsedTree, TreeNode } from "../types";
import type { BuildState, Tag } from "./buildState";
import { DATASET } from "./dataset";

export type AllocationState = Pick<BuildState, "selectedClass" | "selectedAsc" | "alloc" | "ascAlloc" | "baseBudget">;

/** Revealed classes can use their exported main-tree starts before ascendancy assets arrive. */
export function isClassAvailable(tree: ParsedTree, index: number): boolean {
  const c = tree.classes[index];
  return Number.isInteger(index) && !!c && tree.classStart.has(index) &&
    (c.ascendancies.length > 0 || DATASET.previewClasses.includes(c.name));
}

/** Choice options select a paid parent effect; neither options nor explicit free nodes spend points. */
export function pointCost(n: TreeNode): number {
  return n.isFree || n.isMultipleChoiceOption || n.kind === "ascStart" || n.classStartIndex?.length ? 0 : 1;
}

/** Ownership uses the available class records, never an ascendancy-name prefix. */
export function ownsAscendancy(tree: ParsedTree, classIndex: number | null, id: string): boolean {
  return classIndex !== null && !!tree.classes[classIndex]?.ascendancies.some((a) => a.id === id) && tree.ascStart.has(id);
}

/** Keep an already-selected member of a shared start; otherwise prefer an available class. */
export function classAtStart(tree: ParsedTree, node: TreeNode, selected: number | null): number | null {
  const indices = node.classStartIndex ?? [];
  if (selected !== null && indices.includes(selected)) return selected;
  return indices.find((i) => isClassAvailable(tree, i)) ?? null;
}

/** All exported node prerequisites are required; weapon layers cannot satisfy one another. */
export function requirementsMet(s: AllocationState, node: TreeNode, layer: Tag = 0): boolean {
  const has = (key: string) => s.ascAlloc.has(key) || s.alloc.get(key) === 0 || (layer !== 0 && s.alloc.get(key) === layer);
  const c = node.unlockConstraint;
  return (!c?.ascendancy || c.ascendancy === s.selectedAsc) &&
    (!c?.nodes || c.nodes.every((key) => has(String(key)))) &&
    (!node.isMultipleChoiceOption || (!!node.multipleChoiceParent && s.ascAlloc.has(node.multipleChoiceParent)));
}

/** Explain why a node is unavailable rather than admitting placeholders or conflicting choices. */
export function nodeRestriction(tree: ParsedTree, s: AllocationState, node: TreeNode, layer: Tag): string | null {
  if (node.previewSocket) return "This empty socket cannot be allocated.";
  if (node.preview) return "Reveal preview: inspect this node's description. Allocation awaits the official tree data.";
  if (node.kind === "mastery" || !node.name || node.name.startsWith("[DNT")) return "This node is not available in the current dataset.";
  if (node.ascendancyId) {
    if (node.ascendancyId !== s.selectedAsc || !ownsAscendancy(tree, s.selectedClass, node.ascendancyId)) return "Choose an ascendancy belonging to your class.";
  } else if (node.classStartIndex?.length && !node.classStartIndex.includes(s.selectedClass ?? -1)) {
    return "Other class starting nodes cannot be allocated.";
  }
  if (!requirementsMet(s, node, layer)) return "Allocate this node's required passives and ascendancy first.";
  if (node.isMultipleChoiceOption && [...s.ascAlloc].some((key) => key !== node.key && tree.nodes.get(key)?.multipleChoiceParent === node.multipleChoiceParent)) {
    return "Refund the current choice before selecting another option.";
  }
  return null;
}

/**
 * Count each active weapon tree once: shared + max(Set I, Set II).
 * A paired negative passive modifier and positive weapon modifier converts regular
 * points to weapon-only points, preserving the total active-tree budget.
 */
export function buildPoints(tree: ParsedTree, s: AllocationState) {
  let shared = 0, set1 = 0, set2 = 0, asc = 0, bonus = 0, passiveDelta = 0, weaponDelta = 0;
  const addModifiers = (n: TreeNode) => {
    bonus += n.grantedPassivePoints ?? 0;
    passiveDelta += n.passivePointsGranted ?? 0;
    weaponDelta += n.weaponPassivePointsGranted ?? 0;
  };
  for (const [key, tag] of s.alloc) {
    const n = tree.nodes.get(key);
    if (!n) continue;
    if (tag === 0) { shared += pointCost(n); addModifiers(n); }
    else if (tag === 1) set1 += pointCost(n);
    else set2 += pointCost(n);
  }
  for (const key of s.ascAlloc) {
    const n = tree.nodes.get(key);
    if (n) { asc += pointCost(n); addModifiers(n); }
  }
  const converted = Math.min(Math.max(0, -passiveDelta), Math.max(0, weaponDelta));
  const sharedBudget = s.baseBudget + bonus + passiveDelta;
  return {
    shared, set1, set2, asc, bonus, passiveDelta,
    main: shared + Math.max(set1, set2),
    budget: Math.max(0, sharedBudget + converted),
    sharedBudget: Math.max(0, sharedBudget),
    weaponBudget: Math.max(0, DATASET.weaponSetBudget + weaponDelta),
  };
}

export function budgetError(tree: ParsedTree, s: AllocationState): string | null {
  const p = buildPoints(tree, s);
  if (p.asc > DATASET.ascendancyBudget) return "Ascendancy point budget exceeded.";
  if (p.set1 > p.weaponBudget || p.set2 > p.weaponBudget) return "Weapon-set point budget exceeded. Refund weapon-set nodes first.";
  if (p.shared > p.sharedBudget) return "Shared passive budget exceeded. Refund or move shared nodes to a weapon set first.";
  if (p.main > p.budget) return "Passive point budget exceeded.";
  return null;
}

/**
 * Prune to a fixed point: removing a requirement can disconnect further requirements.
 * Allocated ascendancies seed main-tree reachability only via exported cross-tree edges,
 * so remote starting branches disappear when their grant is refunded.
 */
export function pruneBuild(tree: ParsedTree, state: AllocationState): AllocationState {
  const s = { ...state, alloc: new Map(state.alloc), ascAlloc: new Set(state.ascAlloc) };
  const flood = (roots: string[], allowed: (key: string) => boolean) => {
    const seen = new Set(roots), queue = [...roots];
    for (let i = 0; i < queue.length; i++) for (const key of tree.adjacency.get(queue[i]) ?? []) {
      if (!seen.has(key) && allowed(key)) { seen.add(key); queue.push(key); }
    }
    return seen;
  };
  let changed: boolean;
  do {
    const count = s.alloc.size + s.ascAlloc.size;
    for (const key of s.ascAlloc) {
      const n = tree.nodes.get(key);
      if (!n || !requirementsMet(s, n)) s.ascAlloc.delete(key);
    }
    const ascStart = s.selectedAsc ? tree.ascStart.get(s.selectedAsc) : null;
    const ascReach = ascStart ? flood([ascStart.key], (k) => s.ascAlloc.has(k)) : new Set<string>();
    for (const key of s.ascAlloc) if (!ascReach.has(key)) s.ascAlloc.delete(key);
    const start = s.selectedClass === null ? null : tree.classStart.get(s.selectedClass);
    const roots = start ? [start.key, ...s.ascAlloc] : [];
    const reached = ([0, 1, 2] as const).map((layer) => flood(roots, (key) => {
      const n = tree.nodes.get(key), tag = s.alloc.get(key);
      return !!n && !n.ascendancyId && tag !== undefined && (tag === 0 || tag === layer) && !nodeRestriction(tree, s, n, layer);
    }));
    for (const [key, tag] of s.alloc) if (!reached[tag].has(key)) s.alloc.delete(key);
    changed = count !== s.alloc.size + s.ascAlloc.size;
  } while (changed);
  return s;
}

/** Validate without silently repairing or discarding a user's imported allocations. */
export function validateBuild(tree: ParsedTree, s: AllocationState): string | null {
  if (!Number.isInteger(s.baseBudget) || s.baseBudget < 0 || s.baseBudget > 1000) return "Passive budget must be a whole number between 0 and 1000.";
  if (s.selectedClass !== null && !isClassAvailable(tree, s.selectedClass)) return "This build's class is unavailable.";
  if (s.selectedAsc !== null && !ownsAscendancy(tree, s.selectedClass, s.selectedAsc)) return "This ascendancy does not belong to the selected class or is unavailable.";
  if (s.selectedClass === null && (s.alloc.size || s.ascAlloc.size)) return "Allocated builds must select a class.";
  for (const [key, tag] of s.alloc) {
    const n = tree.nodes.get(key);
    if (![0, 1, 2].includes(tag) || !n || n.ascendancyId || n.classStartIndex?.length) return `Invalid main-tree allocation: ${key}.`;
    if (tag !== 0 && (n.grantedPassivePoints || n.passivePointsGranted || n.weaponPassivePointsGranted)) return "Budget-granting main passives must be shared.";
    const error = nodeRestriction(tree, s, n, tag);
    if (error) return `${n.name}: ${error}`;
  }
  for (const key of s.ascAlloc) {
    const n = tree.nodes.get(key);
    if (!n || !n.ascendancyId || n.kind === "ascStart") return `Invalid ascendancy allocation: ${key}.`;
    const error = nodeRestriction(tree, s, n, 0);
    if (error) return `${n.name}: ${error}`;
  }
  const pruned = pruneBuild(tree, s);
  if (pruned.alloc.size !== s.alloc.size || pruned.ascAlloc.size !== s.ascAlloc.size) return "Build contains disconnected nodes or unmet prerequisites.";
  return budgetError(tree, s);
}
