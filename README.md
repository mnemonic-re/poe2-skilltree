# PoE 2 Skill Tree - "Conquerors of Wraeclast"

A JSON-driven passive-tree viewer and planner using the existing 0.5 export while awaiting the official 1.0 tree. Duelist and Shadow are selectable at their exported main-tree starts; their ascendancy artwork and nodes are pending. There is one dataset and no version comparison.

## Local development

From `app`, run `npm ci` and `npm run dev`. The preparation step validates and copies the canonical data and asset files into ignored `app/public` directories. `npm test` runs allocation, save compatibility, and data-integrity checks; `npm run typecheck` checks TypeScript without producing a build. GitHub Pages deployment remains configured for the `main` branch.

## Replacing tree data

`data/data-0.5.json` is the only canonical tree JSON. Its filename remains a temporary holder; it does not determine the actual game version. `data/tree-manifest.json` records that version, point-budget defaults, source, and data revision.

When the official 1.0 export is available:

1. Inspect schema and rule changes, then replace the holder contents and matching assets from [GGG's official export](https://github.com/grindinggear/poe2-skilltree-export).
2. Set `gameVersion` to the actual imported version. Compute `sha256` over the UTF-8 bytes of `JSON.stringify(JSON.parse(fileContents))`. Set `revision` to `poe2-<gameVersion>-<first 12 checksum characters>`.
3. Clear `legacyBuildRevision` for a replacement export. Legacy revisionless 0.5 saves are pinned to the original dataset and must never be treated as 1.0 builds. New saves carry the actual version and revision independently of the holder filename.
4. Review budget defaults, `previewClasses`, and `exportExceptions` against the new export. Exceptions currently document two stale Druid override references and three missing icon paths used by six class variants; those variants retain their base-node artwork. Do not copy exceptions forward without checking them.
5. Run preparation, regression checks, and TypeScript checks, then verify the viewer and class starts on desktop and mobile. The loader rejects checksum/revision mismatches, missing graph references, unsupported constraints, and missing required artwork, with a retry message.

Valid original 0.5 share codes and local saves remain supported. Retired 0.4 entries are kept in browser storage but rejected with an explanation. Imports also validate ownership, connectivity, prerequisites, choices, and budgets; invalid allocations are never silently migrated.

## Allocation rules

Free nodes and multiple-choice options cost zero; the choice parent retains its normal cost. All listed unlock prerequisites must be allocated. Removing prerequisites prunes unsupported branches, including branches reached through alternate-start grants. Shared and weapon-set paths retain separate connectivity.

The passive counter uses shared points plus the larger weapon set. Paired passive/weapon modifiers convert points into weapon-only points without increasing the total active-tree budget. Refunding a budget modifier is blocked if the remaining allocations exceed their caps; the viewer explains which points must be refunded first.

The shipped 0.5 export is the primary rule input. Additional reference for [weapon-set accounting](https://www.poe2wiki.net/wiki/Weapon_set) and [Sacred Unity's three required spirits](https://allthings.how/path-of-exile-2-spirit-walker-passives-and-ascendancy-nodes-0-5-0/).

Local planning and development notes live in `dev/`, which is entirely ignored by Git. No builds are staged, committed, or deployed automatically during maintenance.

## Ascendancy artwork placement

`data/ascendancy-backgrounds.json` controls world positions and sizes independently of passive data. Shadow has two illustrations side by side below the main tree, cropped from `assets/background-shadow.webp` using its companion atlas JSON.

Select **Shadow → Assassin** to inspect the reveal preview on the left illustration. `data/assassin-preview.json` contains the screenshot-registered layout: 18 graph nodes, two empty sockets, and 18 connections. First Blood, Marked for Death, and Dark Fortune include the supplied descriptions, granted skills, and keyword explanations. Other effects remain unspecified. Icons are drawn from the preserved supplied screenshot via `assets/assassin-reveal.json`; no unrelated icons are substituted. Preview nodes are read-only and use namespaced IDs independently of the official export. The second Shadow illustration remains ready for its reveal content.

Select **Witch → Abyssal Lich** for its complete 19-point preview near Lich. `data/abyssal-lich-preview.json` combines the Lich geometry from the supplied 0.55 export with all 13 Abyssal Lich overrides, preserving its 18 connections and 16 orbit arcs. The layout is anchored to the reference picture's starting pin. Icons use the supplied reference JPEG atlas. This preview does not switch the main tree to 0.55 or affect original 0.5 saves.
