import placements from "../../../data/ascendancy-backgrounds.json";

/** Artwork-only world placements, independent of unreleased passive IDs and descriptions. */
export interface BackgroundPlacement {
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
