// Sprite-atlas loader. Each atlas is a .webp packed image + .json frame map
// of the form { frames: { "<state>:<path>": { frame:{x,y,w,h} } }, meta:{scale} }.
import type { ParsedTree } from "../types";
import { DATASET } from "./dataset";
import { ASCENDANCY_BACKGROUNDS } from "./backgrounds";
import { ASCENDANCY_PREVIEWS } from "./ascendancyPreviews";

interface Frame {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface AtlasJson {
  frames: Record<string, { frame: Frame }>;
  meta: { image: string; scale: string; size: { w: number; h: number } };
}

export class Atlas {
  img!: HTMLImageElement;
  frames: Record<string, Frame> = {};
  scale = 0.5; // packed-image scale; display size = frame / scale

  async load(name: string): Promise<this> {
    const base = import.meta.env.BASE_URL; // "/" in dev, "/<repo>/" on GitHub Pages
    const version = encodeURIComponent(__ASSET_VERSION__);
    const response = await fetch(`${base}assets/${name}.json?v=${version}`, {
      cache: "no-cache", signal: AbortSignal.timeout(30000),
    });
    if (!response.ok) throw new Error(`Unable to load ${name} atlas (HTTP ${response.status}).`);
    const json: AtlasJson = await response.json();
    if (!json?.meta?.image || !json.frames || !(parseFloat(json.meta.scale) > 0)) throw new Error(`Invalid ${name} atlas metadata.`);
    this.scale = parseFloat(json.meta.scale);
    for (const [k, v] of Object.entries(json.frames)) this.frames[k] = v.frame;
    this.img = await loadImage(`${base}assets/${json.meta.image}?v=${version}`);
    for (const [key, frame] of Object.entries(this.frames)) {
      if (![frame.x, frame.y, frame.w, frame.h].every(Number.isFinite) || frame.x < 0 || frame.y < 0 ||
          frame.w <= 0 || frame.h <= 0 || frame.x + frame.w > this.img.naturalWidth || frame.y + frame.h > this.img.naturalHeight) {
        throw new Error(`Invalid sprite frame: ${key}.`);
      }
    }
    return this;
  }

  has(key: string): boolean {
    return key in this.frames;
  }

  /** Draw a frame centered at world (cx,cy), sized in world units. `size`
   *  overrides the natural size (frame / scale) when provided. */
  drawCentered(
    ctx: CanvasRenderingContext2D,
    key: string,
    cx: number,
    cy: number,
    size?: number,
    alpha = 1
  ): number {
    const f = this.frames[key];
    if (!f) return 0;
    const natW = f.w / this.scale;
    const natH = f.h / this.scale;
    const ratio = size ? size / Math.max(natW, natH) : 1;
    const w = natW * ratio;
    const h = natH * ratio;
    if (alpha !== 1) ctx.globalAlpha = alpha;
    ctx.drawImage(this.img, f.x, f.y, f.w, f.h, cx - w / 2, cy - h / 2, w, h);
    if (alpha !== 1) ctx.globalAlpha = 1;
    return Math.max(w, h);
  }
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const timeout = setTimeout(() => { img.src = ""; reject(new Error(`Timed out loading image: ${src}`)); }, 30000);
    img.onload = () => { clearTimeout(timeout); resolve(img); };
    img.onerror = () => { clearTimeout(timeout); reject(new Error(`Unable to load image: ${src}`)); };
    img.src = src;
  });
}

export interface AtlasSet {
  skills: Atlas;
  skillsDisabled: Atlas;
  frame: Atlas;
  mastery: Atlas;
  backgrounds: Record<string, Atlas>;
  previews: Record<string, Atlas>;
}

export async function loadAtlases(): Promise<AtlasSet> {
  const [skills, skillsDisabled, frame, mastery, backgroundEntries, previewEntries] = await Promise.all([
    new Atlas().load("skills"),
    new Atlas().load("skills-disabled"),
    new Atlas().load("frame"),
    new Atlas().load("mastery-effect-active"),
    Promise.all([...new Set(ASCENDANCY_BACKGROUNDS.map((p) => p.atlas))].map(async (name) =>
      [name, await new Atlas().load(name)] as const)),
    Promise.all([...new Set(ASCENDANCY_PREVIEWS.map((p) => p.iconAtlas))].map(async (name) =>
      [name, await new Atlas().load(name)] as const)),
  ]);
  const backgrounds = Object.fromEntries(backgroundEntries);
  for (const p of ASCENDANCY_BACKGROUNDS) {
    if (![p.x, p.y, p.size].every(Number.isFinite) || p.size <= 0 || !backgrounds[p.atlas]?.has(p.frame)) {
      throw new Error(`Invalid ascendancy artwork placement: ${p.frame}.`);
    }
  }
  return { skills, skillsDisabled, frame, mastery, backgrounds, previews: Object.fromEntries(previewEntries) };
}

/** Fail visibly if a replacement export references artwork that the renderer cannot draw. */
export function validateTreeAssets(tree: ParsedTree, set: AtlasSet): void {
  const checkIcon = (icon: string | undefined, name: string) => {
    if (icon && !["normalActive", "notableActive", "keystoneActive"].some((prefix) => set.skills.has(`${prefix}:${icon}`))) {
      throw new Error(`Missing passive icon for ${name}: ${icon}.`);
    }
  };
  for (const n of tree.nodeList) {
    if (n.iconAtlas) {
      if (n.icon && (!n.iconAtlas || !set.previews?.[n.iconAtlas]?.has(n.icon))) throw new Error(`Missing reveal icon for ${n.name}.`);
    } else if (n.kind !== "mastery") checkIcon(n.icon, n.name);
  }
  for (const overrides of tree.classOverrides.values()) for (const [key, n] of overrides) {
    // The pinned export has six variants referring to three unshipped icons.
    // Preserve the renderer's base-icon fallback only for these documented exceptions.
    if (n.icon && DATASET.exportExceptions.fallbackOverrideIcons.includes(n.icon)) checkIcon(tree.nodes.get(key)?.icon, n.name);
    else checkIcon(n.icon, n.name);
  }
  for (const key of ["KeystoneFrameUnallocated", "KeystoneFrameAllocated", "NotableFrameUnallocated", "NotableFrameAllocated",
    "AscendancyFrameNotableUnallocated", "AscendancyFrameNotableAllocated", "AscendancyFrameNormalUnallocated", "AscendancyFrameNormalAllocated",
    "AscendancyStartNode", "JewelFrameUnallocated", "JewelFrameAllocated", "PSSkillFrame", "PSSkillFrameActive"]) {
    if (!set.frame.has(`frame:${key}`)) throw new Error(`Missing node frame: ${key}.`);
  }
}
