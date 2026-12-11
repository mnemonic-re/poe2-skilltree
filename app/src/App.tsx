import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { Camera } from "./lib/camera";
import { loadAtlases, validateTreeAssets, type AtlasSet } from "./lib/atlas";
import { loadTree } from "./lib/treeData";
import { buildReducer, initialBuild, ASC_BUDGET, type Tag } from "./lib/buildState";
import { buildPoints, classAtStart, ownsAscendancy, validateBuild } from "./lib/buildRules";
import { DATASET } from "./lib/dataset";
import { ASCENDANCY_BACKGROUNDS, getAscendancyView } from "./lib/backgrounds";
import { addAscendancyPreviews } from "./lib/ascendancyPreviews";
import type { ParsedTree, TreeNode } from "./types";
import TreeCanvas, { type FocusTarget } from "./components/TreeCanvas";
import SearchPanel from "./components/SearchPanel";
import ClassPanel from "./components/ClassPanel";
import BuildPanel from "./components/BuildPanel";
import BuildsPanel from "./components/BuildsPanel";
import Controls from "./components/Controls";
import HoverLayer, { type HoverHandle } from "./components/HoverLayer";
import { deserializeBuild, type BuildStateInfo } from "./lib/buildSerializer";

export default function App() {
  const cameraRef = useRef(new Camera());
  const hoverRef = useRef<HoverHandle>(null);
  const treeRef = useRef<ParsedTree | null>(null);
  const nonce = useRef(0);

  // load-time state (set once)
  const [ready, setReady] = useState(false);
  const [atlases, setAtlases] = useState<AtlasSet | null>(null);
  const [progress, setProgress] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [buildError, setBuildError] = useState<string | null>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);

  // view state
  const [query, setQuery] = useState("");
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const [focusTarget, setFocusTarget] = useState<FocusTarget | null>(null);
  const [pendingSelection, setPendingSelection] = useState<
    { kind: "class"; value: number | null } | { kind: "ascendancy"; value: string | null } | null
  >(null);
  // Panel visibility on mobile. Default false = "not manually opened"; CSS
  // shows panels on desktop regardless and hides them on mobile until a
  // `show-*` class is added by the edge toggles. This keeps the mobile default
  // purely CSS-media-driven (no reliance on JS innerWidth).
  const [showLeft, setShowLeft] = useState(false);
  const [showRight, setShowRight] = useState(false);

  // all selection + build-planner state in one reducer
  const [build, dispatch] = useReducer(buildReducer, initialBuild);
  const { selectedClass, selectedAsc, mode, alloc, ascAlloc, baseBudget } = build;

  const pendingBuild = useRef<BuildStateInfo | null>(null);

  const loadBuild = useCallback((buildState: BuildStateInfo): string | null => {
    const t = treeRef.current;
    const error = !t ? "Tree data is not ready." :
      buildState.dataRevision !== t.revision || buildState.version !== t.version ? "Build data revision does not match the loaded tree." : validateBuild(t, buildState);
    setBuildError(error);
    if (error || !t) return error;
    dispatch({ type: "loadBuild", build: buildState, tree: t });
    return null;
  }, []);

  // Sync hash changes or initial hash
  useEffect(() => {
    const handleHashChange = () => {
      const hash = window.location.hash;
      if (hash.startsWith("#build=") || hash.startsWith("#build-")) {
        const code = hash.replace("#build=", "").replace("#build-", "");
        const deserialized = deserializeBuild(code);
        if (deserialized.ok) {
          if (ready) {
            loadBuild(deserialized.build);
          } else {
            pendingBuild.current = deserialized.build;
          }
        } else { pendingBuild.current = null; setBuildError(deserialized.error); }
      }
    };

    window.addEventListener("hashchange", handleHashChange);
    handleHashChange();
    return () => window.removeEventListener("hashchange", handleHashChange);
  }, [ready, loadBuild]);

  // Load build once trees are ready
  useEffect(() => {
    if (ready && pendingBuild.current) {
      loadBuild(pendingBuild.current);
      pendingBuild.current = null;
    }
  }, [ready, loadBuild]);

  // ---- initial load ----
  useEffect(() => {
    let active = true;
    setLoadError(null);
    setProgress(0);
    (async () => {
      const [atl, official] = await Promise.all([
        loadAtlases(),
        loadTree((l, t) => { if (active && t > 0) setProgress(Math.min(0.99, l / t)); }),
      ]);
      const loaded = addAscendancyPreviews(official);
      validateTreeAssets(loaded, atl);
      if (!active) return;
      setProgress(1);
      treeRef.current = loaded;
      setAtlases(atl);
      setReady(true);
    })().catch((error) => { if (active) setLoadError(error instanceof Error ? error.message : "Unable to load tree data."); });
    return () => { active = false; };
  }, [loadAttempt]);

  const tree = treeRef.current;

  // ---- search ----
  const { results, hits } = useMemo(() => {
    if (!tree || query.trim().length < 1)
      return { results: [] as TreeNode[], hits: new Set<string>() };
    const q = query.trim().toLowerCase();
    const out: TreeNode[] = [];
    for (const n of tree.nodeList) {
      if (n.hidden || !n.name || n.name.startsWith("[DNT")) continue;
      if (n.name.toLowerCase().includes(q) || n.stats.some((s) => s.toLowerCase().includes(q))) {
        out.push(n);
        if (out.length >= 60) break;
      }
    }
    out.sort((a, b) => rank(b.kind) - rank(a.kind));
    return { results: out, hits: new Set(out.map((n) => n.key)) };
  }, [tree, query]);

  // ---- navigation ----
  const goTo = useCallback((x: number, y: number, zoom?: number) => {
    nonce.current++;
    setFocusTarget({ x, y, zoom, nonce: nonce.current });
  }, []);

  const resetView = useCallback(() => {
    const cam = cameraRef.current;
    const b = treeRef.current?.bounds;
    if (!b) return;
    const fit = Math.min(cam.vw / (b.maxX - b.minX), cam.vh / (b.maxY - b.minY)) * 0.92;
    goTo((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2, fit);
  }, [goTo]);

  const selectClass = useCallback(
    (idx: number | null, confirmed = false) => {
      const t = treeRef.current;
      if (!t) return;
      if (!confirmed && idx !== selectedClass && (alloc.size > 0 || ascAlloc.size > 0)) {
        setPendingSelection({ kind: "class", value: idx });
        return;
      }
      setBuildError(null);
      setFocusKey(null);
      dispatch({ type: "selectClass", idx, tree: t });
      const start = idx != null && t ? t.classStart.get(idx) : null;
      if (start) goTo(start.x, start.y, 0.13);
      else resetView();
    },
    [goTo, resetView, selectedClass, alloc.size, ascAlloc.size]
  );

  const selectAsc = useCallback(
    (id: string | null, confirmed = false) => {
      const t = treeRef.current;
      if (!t) return;
      if (!confirmed && id !== selectedAsc && (alloc.size > 0 || ascAlloc.size > 0)) {
        setPendingSelection({ kind: "ascendancy", value: id });
        return;
      }
      setBuildError(null);
      setFocusKey(null);
      dispatch({ type: "selectAsc", id, tree: t });
      if (!id) {
        const start = selectedClass === null ? null : t.classStart.get(selectedClass);
        if (start) goTo(start.x, start.y, 0.13);
      }
    },
    [goTo, selectedClass, selectedAsc, alloc.size, ascAlloc.size]
  );

  const pickSearch = useCallback(
    (n: TreeNode) => {
      setFocusKey(n.key);
      const view = treeRef.current && n.ascendancyId === selectedAsc ? getAscendancyView(treeRef.current, selectedAsc) : null;
      goTo(n.x + (view?.dx ?? 0), n.y + (view?.dy ?? 0), 0.6);
    },
    [goTo, selectedAsc]
  );

  const viewArtwork = useCallback((className: string) => {
    const pictures = ASCENDANCY_BACKGROUNDS.filter((p) => p.className === className);
    if (!pictures.length) return;
    const minX = Math.min(...pictures.map((p) => p.x - p.size / 2));
    const maxX = Math.max(...pictures.map((p) => p.x + p.size / 2));
    const minY = Math.min(...pictures.map((p) => p.y - p.size / 2));
    const maxY = Math.max(...pictures.map((p) => p.y + p.size / 2));
    const cam = cameraRef.current;
    // Reserve room for the desktop sidebars; collapse mobile panels for this preview.
    const availableWidth = cam.vw > 900 ? Math.max(240, cam.vw - 660) : cam.vw;
    const zoom = Math.min(availableWidth * 0.9 / (maxX - minX), cam.vh * 0.65 / (maxY - minY));
    setShowLeft(false);
    setShowRight(false);
    goTo((minX + maxX) / 2, (minY + maxY) / 2, zoom);
  }, [goTo]);

  // click a node: allocate, or switch ascendancy / focus when not allocatable
  const handleNodeClick = useCallback(
    (node: TreeNode | null, isRightClick?: boolean) => {
      if (!node) {
        setFocusKey(null);
        return;
      }
      const t = treeRef.current;
      if (!t) return;
      setBuildError(null);

      // Handle clicking a class start node directly to select/switch class
      if (node.classStartIndex && node.classStartIndex.length > 0) {
        const classIdx = classAtStart(t, node, selectedClass);
        if (classIdx !== null && selectedClass !== classIdx) {
          selectClass(classIdx);
        }
        return;
      }

      if (node.ascendancyId && selectedAsc !== node.ascendancyId) {
        if (ownsAscendancy(t, selectedClass, node.ascendancyId)) selectAsc(node.ascendancyId);
        else setBuildError("Select this ascendancy's class first.");
        return;
      }
      // Reveal nodes are descriptive previews; clicking highlights them without
      // attempting to spend points or repeatedly displaying allocation errors.
      if (node.preview) { setFocusKey(node.key); return; }
      if (!node.ascendancyId && selectedClass == null) {
        setFocusKey(node.key);
        return;
      }
      dispatch({ type: "clickNode", node, tree: t, isRightClick });
    },
    [selectedClass, selectedAsc, selectAsc, selectClass]
  );

  const setMode = useCallback((m: Tag) => dispatch({ type: "setMode", mode: m }), []);
  const setBaseBudget = useCallback((n: number) => {
    if (treeRef.current) dispatch({ type: "setBudget", n, tree: treeRef.current });
  }, []);
  const clearBuild = useCallback(() => dispatch({ type: "clear" }), []);

  // hover routes straight to HoverLayer — no App re-render per mousemove
  const onHover = useCallback((node: TreeNode | null, x: number, y: number) => {
    hoverRef.current?.setHover(node, x, y);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setQuery("");
        setFocusKey(null);
        selectClass(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectClass]);

  // ---- derived ----
  const startKey =
    selectedClass != null && tree ? tree.classStart.get(selectedClass)?.key ?? null : null;

  const allocated = useMemo(() => {
    const s = new Set<string>();
    if (!tree) return s;
    alloc.forEach((_t, k) => s.add(k));
    ascAlloc.forEach((k) => s.add(k));
    if (startKey) s.add(startKey);
    if (selectedAsc) {
      const a = tree.ascStart.get(selectedAsc);
      if (a) s.add(a.key);
    }
    return s;
  }, [tree, alloc, ascAlloc, startKey, selectedAsc]);

  const weaponTag = useMemo(() => {
    const m = new Map<string, 1 | 2>();
    alloc.forEach((t, k) => t !== 0 && m.set(k, t as 1 | 2));
    return m;
  }, [alloc]);

  // Move the entire selected diagram into the central opening immediately.
  // Memoizing by selection prevents spending points from changing the camera.
  const ascOffset = useMemo(() => tree ? getAscendancyView(tree, selectedAsc) : null, [tree, selectedAsc]);
  useEffect(() => {
    if (!ascOffset) return;
    const cam = cameraRef.current;
    const width = cam.vw > 900 ? Math.max(240, cam.vw - 660) : cam.vw;
    goTo(0, 0, Math.min(width * 0.85 / ascOffset.size, cam.vh * 0.75 / ascOffset.size));
    setShowLeft(false);
    setShowRight(false);
    hoverRef.current?.setHover(null, 0, 0);
  }, [ascOffset, goTo]);

  const points = useMemo(() => tree ? buildPoints(tree, build) : null, [tree, build]);

  const ascPrefixForClass =
    selectedClass != null && tree ? tree.classes[selectedClass].name : null;
  const activeOverrides =
    selectedClass != null && tree ? tree.classOverrides.get(selectedClass) ?? null : null;
  const className = selectedClass != null && tree ? tree.classes[selectedClass].name : undefined;

  if (!ready || !tree || !atlases || !points) {
    return (
      <div className="app">
        <div className="loader">
          {!loadError && <div className="loader__ring" />}
          <div className="loader__brand">PoE 2 Skill Tree</div>
          <div className="loader__label">"Conquerors of Wraeclast"</div>
          <div className="loader__label">
            {loadError ?? (progress >= 1 ? "Awakening the tree…" : "Drawing the passive tree")}
          </div>
          <div className="loader__bar">
            <div className="loader__fill" style={{ width: `${Math.round(progress * 100)}%` }} />
          </div>
          <div className="loader__pct">{Math.round(progress * 100)}%</div>
          {loadError && <button onClick={() => setLoadAttempt((n) => n + 1)}>Retry loading</button>}
        </div>
      </div>
    );
  }

  return (
    <div className={"app" + (showLeft ? " show-left" : "") + (showRight ? " show-right" : "")}>
      {pendingSelection && <div className="selection-confirm" role="alertdialog" aria-modal="true"
        aria-labelledby="selection-confirm-title" aria-describedby="selection-confirm-description"
        onKeyDown={(event) => {
          if (event.key === "Escape") { event.stopPropagation(); setPendingSelection(null); }
          if (event.key === "Tab") {
            event.preventDefault();
            const buttons = Array.from(event.currentTarget.querySelectorAll("button"));
            const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
            buttons[(index + (event.shiftKey ? -1 : 1) + buttons.length) % buttons.length]?.focus();
          }
        }}>
        <div className="selection-confirm__card">
          <h2 id="selection-confirm-title">Reset allocated points?</h2>
          <p id="selection-confirm-description">Changing your class or ascendancy will reset all passive, weapon-set and ascendancy points. Continue?</p>
          <div className="selection-confirm__actions">
            <button type="button" className="class-chip" onClick={() => {
              const next = pendingSelection;
              setPendingSelection(null);
              if (next.kind === "class") selectClass(next.value, true);
              else selectAsc(next.value, true);
            }}>Yes</button>
            <button type="button" className="class-chip" autoFocus onClick={() => setPendingSelection(null)}>No</button>
          </div>
        </div>
      </div>}
      <TreeCanvas
        tree={tree}
        atlases={atlases}
        camera={cameraRef.current}
        searchHits={hits}
        focusKey={focusKey}
        selectedClass={selectedClass}
        selectedAsc={selectedAsc}
        ascPrefixForClass={ascPrefixForClass}
        overrides={activeOverrides}
        allocated={allocated}
        weaponTag={weaponTag}
        ascOffset={ascOffset}
        alloc={alloc}
        ascAlloc={ascAlloc}
        mode={mode}
        build={build}
        focusTarget={focusTarget}
        onHover={onHover}
        onPick={handleNodeClick}
      />

      <SearchPanel
        query={query}
        setQuery={setQuery}
        results={results}
        total={results.length}
        onPick={pickSearch}
      />

      <div className="right-sidebar">
        <div className="panel dataset-info">
          <div className="panel__title">PoE 2 Skill Tree</div>
          <div>"Conquerors of Wraeclast"</div>
          <div>Tree data · {DATASET.gameVersion}</div>
          <div>{DATASET.status}</div>
        </div>
        <BuildsPanel
          build={build}
          tree={tree}
          onLoadBuild={loadBuild}
        />
      </div>

      <BuildPanel
        hasClass={selectedClass != null}
        mainUsed={points.main}
        budget={points.budget}
        baseBudget={baseBudget}
        bonus={points.bonus}
        sharedUsed={points.shared}
        sharedBudget={points.sharedBudget}
        ascUsed={points.asc}
        ascBudget={ASC_BUDGET}
        mode={mode}
        set1={points.set1}
        set2={points.set2}
        swapMax={points.weaponBudget}
        setMode={setMode}
        setBaseBudget={setBaseBudget}
        onClear={clearBuild}
      />

      <ClassPanel
        classes={tree.classes}
        selectedClass={selectedClass}
        selectedAsc={selectedAsc}
        onSelectClass={selectClass}
        onSelectAsc={selectAsc}
        onViewArtwork={viewArtwork}
      />

      <Controls camera={cameraRef.current} onReset={resetView} />

      <button
        className="edge-toggle left"
        onClick={() => setShowLeft((v) => !v)}
        aria-label="Toggle build stats and class panels"
      >
        {showLeft ? "‹" : "›"}
      </button>
      <button
        className="edge-toggle right"
        onClick={() => setShowRight((v) => !v)}
        aria-label="Toggle build manager"
      >
        {showRight ? "›" : "‹"}
      </button>

      <HoverLayer
        ref={hoverRef}
        tree={tree}
        allocated={ascAlloc}
        onChoose={(node) => {
          if (treeRef.current) dispatch({ type: "chooseOption", node, tree: treeRef.current });
        }}
        overrides={activeOverrides}
        className={className}
      />
      {(buildError || build.error) && <div className="build-message" role="alert">
        {buildError || build.error}
        {buildError && <button onClick={() => setBuildError(null)} aria-label="Dismiss message">×</button>}
      </div>}
    </div>
  );
}

function rank(kind: string): number {
  if (kind === "keystone") return 4;
  if (kind.includes("otable")) return 3;
  if (kind === "mastery") return 2;
  if (kind === "jewel") return 1;
  return 0;
}
