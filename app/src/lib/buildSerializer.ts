import type { BuildState, Tag } from "./buildState";
import { DATASET } from "./dataset";

export interface BuildStateInfo extends Omit<BuildState, "error"> {
  version: string;
  dataRevision: string;
}

export type BuildDecode = { ok: true; build: BuildStateInfo } | { ok: false; error: string };

/** Legacy links are pinned to the original export, never to whatever occupies the holder later. */
const LEGACY_REVISION = "poe2-0.5-2acd71fef0c6";

/** New saves include a format version and an independent data revision. */
export function serializeBuild(state: Omit<BuildState, "error">): string {
  const obj = {
    f: 1, v: DATASET.gameVersion, r: DATASET.revision,
    c: state.selectedClass, a: state.selectedAsc, m: state.mode, b: state.baseBudget,
    al: [...state.alloc].map(([key, tag]) => `${key}:${tag}`).join(","),
    as: [...state.ascAlloc].join(","),
  };
  const bytes = new TextEncoder().encode(JSON.stringify(obj));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Validate untrusted structures before constructing Maps or letting the UI read class indices. */
export function deserializeBuild(input: string): BuildDecode {
  const fail = (error: string): BuildDecode => ({ ok: false, error });
  try {
    const str = input.trim().split(/#build=|#build-|\?build=/).pop()!;
    if (!str || str.length > 100000 || !/^[A-Za-z0-9_+/-]+={0,2}$/.test(str)) return fail("Invalid build link or code.");
    const base64 = str.replace(/-/g, "+").replace(/_/g, "/");
    const obj = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))));
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) return fail("Invalid build data.");
    if (obj.v === "0.4") return fail("0.4 builds have been retired and cannot be loaded. Your saved entry has been kept.");
    if (obj.f !== undefined && obj.f !== 1) return fail("Unsupported build format.");
    const legacy = obj.f === undefined && obj.r === undefined && obj.v === "0.5";
    const revision = legacy ? LEGACY_REVISION : obj.r;
    if (obj.v !== DATASET.gameVersion || revision !== DATASET.revision ||
        (legacy && DATASET.legacyBuildRevision !== LEGACY_REVISION)) {
      return fail("This build uses a different tree revision and cannot be loaded into the current data.");
    }
    if ((obj.c !== null && (!Number.isInteger(obj.c) || obj.c < 0)) ||
        (obj.a !== null && typeof obj.a !== "string") || ![0, 1, 2].includes(obj.m) ||
        !Number.isInteger(obj.b) || obj.b < 0 || obj.b > 1000 || typeof obj.al !== "string" || typeof obj.as !== "string") {
      return fail("Build contains invalid class, mode, budget, or allocation fields.");
    }
    const alloc = new Map<string, Tag>(), ascAlloc = new Set<string>();
    for (const part of obj.al ? obj.al.split(",") : []) {
      if (!/^\d+:[012]$/.test(part)) return fail("Build contains an invalid passive allocation.");
      const [key, tag] = part.split(":");
      if (alloc.has(key)) return fail("Build contains duplicate passive allocations.");
      alloc.set(key, Number(tag) as Tag);
    }
    for (const key of obj.as ? obj.as.split(",") : []) {
      if (!/^(?:\d+|variant:Witch3b:\d+|effect:(?:\d+|variant:Witch3b:\d+):\d+|preview:(?:Shadow:(?:Assassin|Infiltrator)|Duelist:Knight):[a-z-]+)$/.test(key) || ascAlloc.has(key) || alloc.has(key)) return fail("Build contains invalid or duplicate ascendancy allocations.");
      ascAlloc.add(key);
    }
    return { ok: true, build: {
      version: obj.v, dataRevision: revision, selectedClass: obj.c, selectedAsc: obj.a,
      mode: obj.m, baseBudget: obj.b, alloc, ascAlloc,
    } };
  } catch {
    return fail("Invalid build link or code.");
  }
}
