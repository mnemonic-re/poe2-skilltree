import placements from "../../../data/ascendancy-backgrounds.json";
import type { ParsedTree } from "../types";

/** Artwork-only world placements, independent of unreleased passive IDs and descriptions. */
export interface BackgroundPlacement {
  label?: string;
  empty?: boolean;
  className: string;
  atlas: string;
  frame: string;
  x: number;
  y: number;
  size: number;
}

// Positions use the same world coordinates as the passive tree, so pan/zoom keeps
// these illustrations anchored where future skill nodes will be placed.
export const ASCENDANCY_BACKGROUNDS: BackgroundPlacement[] = placements;

/** Resolve one shared translation for artwork, nodes, connections and hit testing.
 * Selection alone controls this view; allocating points never changes its origin.
 */
export function getAscendancyView(tree: ParsedTree, id: string | null) {
  if (!id || !tree.ascStart.has(id)) return null;
  const cls = tree.classes.find((c) => c.ascendancies.some((a) => a.id === id));
  const ascendancy = cls?.ascendancies.find((a) => a.id === id);
  if (!cls || !ascendancy) return null;
  const frame = ascendancy.backgroundFrame ?? `class${cls.name}:Class${id.match(/\d$/)?.[0]}`;
  const background = ASCENDANCY_BACKGROUNDS.find((p) => p.className === cls.name && p.frame === frame && !p.empty);
  if (background) return { dx: -background.x, dy: -background.y, size: background.size, background };
  // Keep a future ascendancy usable even if it has no illustration yet.
  const nodes = tree.nodeList.filter((n) => n.ascendancyId === id && !n.hidden);
  const minX = Math.min(...nodes.map((n) => n.x)), maxX = Math.max(...nodes.map((n) => n.x));
  const minY = Math.min(...nodes.map((n) => n.y)), maxY = Math.max(...nodes.map((n) => n.y));
  return { dx: -(minX + maxX) / 2, dy: -(minY + maxY) / 2,
    size: Math.max(maxX - minX, maxY - minY) + 300, background: null };
}
