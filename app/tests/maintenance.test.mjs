import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

// Transpile the production modules in memory. No generated source files or test framework dependency.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const cache = new Map();
function load(file) {
  if (file.endsWith('.json')) return JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!path.extname(file)) file += '.ts';
  if (cache.has(file)) return cache.get(file).exports;
  const module = { exports: {} };
  cache.set(file, module);
  const source = fs.readFileSync(file, 'utf8').replaceAll('import.meta.env.BASE_URL', '"/"')
    .replaceAll('__ASSET_VERSION__', '"test-deployment"');
  const output = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2021, esModuleInterop: true } }).outputText;
  vm.runInThisContext(`(function(require,module,exports){${output}\n})`, { filename: file })(
    (specifier) => load(path.resolve(path.dirname(file), specifier)), module, module.exports);
  return module.exports;
}
const lib = (name) => load(path.join(root, 'app/src/lib', name));
const { parseTree, loadTree } = lib('treeData');
const { buildReducer, initialBuild, previewAllocation } = lib('buildState');
const { buildPoints, classAtStart, validateBuild, requirementsMet } = lib('buildRules');
const { serializeBuild, deserializeBuild } = lib('buildSerializer');
const { DATASET } = lib('dataset');
const { Atlas, validateTreeAssets } = lib('atlas');
const { addAscendancyPreviews } = lib('ascendancyPreviews');
const raw = JSON.parse(fs.readFileSync(path.join(root, 'data', DATASET.file), 'utf8'));
const tree = parseTree(raw);
const select = (idx, id) => {
  let state = buildReducer(initialBuild, { type: 'selectClass', idx, tree });
  if (id) state = buildReducer(state, { type: 'selectAsc', id, tree });
  assert.equal(state.error, null);
  return state;
};
const click = (state, key) => buildReducer(state, { type: 'clickNode', tree, node: tree.nodes.get(key) });
const encode = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');
const legacy = { v: '0.5', c: 6, a: null, m: 0, b: 123, al: '', as: '' };

test('atlas metadata and image requests share the deployment version and metadata is revalidated', async () => {
  const fetchBefore = globalThis.fetch, imageBefore = globalThis.Image;
  const requests = [];
  try {
    globalThis.fetch = async (url, options) => {
      requests.push({ url, cache: options.cache });
      return Response.json({ frames: { example: { frame: { x: 0, y: 0, w: 10, h: 10 } } },
        meta: { image: 'example.webp', scale: '0.5', size: { w: 10, h: 10 } } });
    };
    globalThis.Image = class {
      naturalWidth = 10;
      naturalHeight = 10;
      set src(url) { requests.push({ url }); queueMicrotask(() => this.onload?.()); }
    };
    await new Atlas().load('example');
    assert.deepEqual(requests, [
      { url: '/assets/example.json?v=test-deployment', cache: 'no-cache' },
      { url: '/assets/example.webp?v=test-deployment' },
    ]);
  } finally { globalThis.fetch = fetchBefore; globalThis.Image = imageBefore; }
});

test('reveal previews preserve the official graph and register positions against the artwork', () => {
  const preview = addAscendancyPreviews(tree);
  assert.equal(tree.nodes.size, 4863);
  assert.equal(tree.classes[4].ascendancies.length, 0);
  assert.equal(preview.revision, tree.revision);
  const first = preview.nodes.get('preview:Shadow:Assassin:first-blood');
  const dark = preview.nodes.get('preview:Shadow:Assassin:dark-fortune');
  const picture = lib('backgrounds').ASCENDANCY_BACKGROUNDS.find((p) => p.frame === 'classShadow:Class1');
  assert.ok(Math.abs(first.x - picture.x) < picture.size / 2 && Math.abs(first.y - picture.y) < picture.size / 2);
  assert.ok(dark.y > first.y);
  assert.ok(preview.adjacency.get(first.key).includes('preview:Shadow:Assassin:dark-fortune-path'));
  assert.equal(preview.classes[4].ascendancies[0].name, 'Assassin');
  assert.equal(preview.nodes.size, tree.nodes.size + 88);
  assert.equal(preview.nodeList.filter((n) => n.previewSocket && n.ascendancyId === 'preview:Shadow:Assassin').length, 2);
  assert.equal(preview.edges.filter((e) => e.asc === 'preview:Shadow:Assassin').length, 18);
});

test('Assassin allocates, refunds and saves normally while empty sockets remain unavailable', () => {
  const preview = addAscendancyPreviews(tree);
  let state = buildReducer(initialBuild, { type: 'selectClass', idx: 4, tree: preview });
  state = buildReducer(state, { type: 'selectAsc', id: 'preview:Shadow:Assassin', tree: preview });
  assert.equal(state.error, null);
  const node = preview.nodes.get('preview:Shadow:Assassin:first-blood');
  assert.ok(previewAllocation(preview, state, node));
  state = buildReducer(state, { type: 'clickNode', tree: preview, node });
  assert.equal(state.error, null);
  assert.ok(state.ascAlloc.has(node.key));
  assert.equal(node.preview, false);
  const saved = deserializeBuild(serializeBuild(state));
  assert.equal(saved.ok, true);
  assert.equal(validateBuild(preview, saved.build), null);
  const socket = preview.nodes.get('preview:Shadow:Assassin:socket-left');
  assert.equal(previewAllocation(preview, state, socket), null);
  state = buildReducer(state, { type: 'clickNode', tree: preview, node: preview.nodes.get('preview:Shadow:Assassin:first-blood-path') });
  assert.equal(state.error, null);
  assert.equal(state.ascAlloc.size, 0);
});

test('Abyssal Lich anchors its full 19-point variant and preserves exported orbit connections', () => {
  const preview = addAscendancyPreviews(tree);
  const id = 'preview:Witch:AbyssalLich';
  const nodes = preview.nodeList.filter((n) => n.ascendancyId === id);
  const start = preview.ascStart.get(id);
  assert.equal(nodes.length, 19);
  assert.equal(nodes.filter((n) => n.kind === 'ascNotable').length, 9);
  assert.equal(nodes.filter((n) => n.kind === 'ascNormal').length, 9);
  const picture = lib('backgrounds').ASCENDANCY_BACKGROUNDS.find((p) => p.frame === 'classWitch:AbyssalLich');
  assert.equal(start.x, picture.x);
  assert.ok(Math.abs(start.y - (picture.y - 1410)) < 0.001);
  const edges = preview.edges.filter((e) => e.asc === id);
  assert.equal(edges.length, 18);
  assert.equal(edges.filter((e) => e.arc).length, 16);
  for (const [key, name] of [['2516', 'Steward of Kulemak'], ['2877', 'Unwilling Offering'], ['23352', 'Rupture the Flesh'], ['26085', 'Umbral Well']]) {
    assert.equal(preview.nodes.get(`${id}:${key}`).name, name);
  }
  assert.equal(preview.nodes.get(`${id}:17788`).previewSocket, true);
  assert.ok(preview.nodes.get(`${id}:51142`).stats[0].includes('6%'));
  assert.equal(preview.classes[1].ascendancies.find((a) => a.id === id).backgroundFrame, 'classWitch:AbyssalLich');
  assert.equal(tree.classes[1].ascendancies.some((a) => a.id === id), false);
});

test('reveal icon references are checked against the exact screenshot atlas', () => {
  const preview = addAscendancyPreviews(tree);
  const atlas = (name) => {
    const frames = JSON.parse(fs.readFileSync(path.join(root, 'assets', `${name}.json`), 'utf8')).frames;
    return { has: (key) => key in frames };
  };
  const set = { skills: atlas('skills'), frame: atlas('frame'), previews: {
    'assassin-reveal': atlas('assassin-reveal'), 'abyssal-lich-reveal': atlas('abyssal-lich-reveal'),
    'infiltrator-reveal': atlas('infiltrator-reveal'),
    'knight-reveal': atlas('knight-reveal'),
  } };
  assert.doesNotThrow(() => validateTreeAssets(preview, set));
  assert.throws(() => validateTreeAssets(preview, { ...set, previews: {} }), /Missing reveal icon/);
});

test('canonical export parses, preserves rules, and filters unavailable ascendancies', () => {
  assert.equal(tree.nodes.size, 4863);
  assert.equal(tree.nodes.get('8415').isFree, true);
  assert.equal(tree.nodes.get('479').unlockConstraint.ascendancy, 'Druid1');
  assert.equal(tree.classes[1].ascendancies.some((a) => a.id === 'Witch3b'), false);
  assert.equal(tree.classes[3].ascendancies.length, 0);
});

test('free nodes do not spend ascendancy points', () => {
  for (const [idx, asc, key] of [[1, 'Witch2', '8415'], [6, 'Warrior3', '9988']]) {
    const state = click(select(idx, asc), key);
    assert.equal(state.error, null);
    assert.ok(state.ascAlloc.has(key));
    assert.equal(buildPoints(tree, state).asc, 0);
  }
});

test('choice costs only its parent, blocks siblings, and disappears when parent is refunded', () => {
  let state = click(select(10, 'Monk3'), '52395');
  const parentCost = buildPoints(tree, state).asc;
  state = click(state, '664');
  assert.equal(state.error, null);
  assert.ok(state.ascAlloc.has('52395'));
  const cost = buildPoints(tree, state).asc;
  assert.equal(cost, parentCost);
  assert.equal(previewAllocation(tree, state, tree.nodes.get('26283')), null);
  const blocked = click(state, '26283');
  assert.match(blocked.error, /current choice/);
  assert.equal(blocked.ascAlloc.has('26283'), false);
  state = click(state, '52395');
  assert.equal(state.ascAlloc.has('664'), false);
  assert.equal(validateBuild(tree, state), null);
});

test('all Spirit Walker prerequisites are required and refund prunes Sacred Unity', () => {
  let state = select(8, 'Huntress2');
  assert.equal(previewAllocation(tree, state, tree.nodes.get('28254')), null);
  for (const key of ['41401', '62743', '46070']) {
    state = click(state, key);
    assert.equal(state.error, null);
  }
  const before = buildPoints(tree, state).asc;
  state = click(state, '28254');
  assert.equal(state.error, null);
  assert.ok(state.ascAlloc.has('28254'));
  assert.equal(buildPoints(tree, state).asc, before);
  state = click(state, '41401');
  assert.equal(state.ascAlloc.has('28254'), false);
});

test('Oracle unlocks are enforced and refunded prerequisites prune dependent main nodes', () => {
  const locked = tree.nodes.get('479');
  assert.equal(requirementsMet(select(6), locked), false);
  let state = click(select(11, 'Druid1'), '5571');
  assert.equal(state.error, null);
  assert.equal(requirementsMet(state, locked), true);
  state = click(state, '479');
  assert.equal(state.error, null);
  assert.ok(state.alloc.has('479'));
  state = click(state, '5571');
  assert.equal(state.alloc.has('479'), false);
  assert.equal(validateBuild(tree, state), null);
});

test('alternate starts use exported grant edges and lose support when the grant is refunded', () => {
  let state = click(select(2, 'Ranger3'), '12795');
  assert.equal(state.error, null);
  assert.ok(state.ascAlloc.has('12795'));
  state = click(state, '44871');
  assert.equal(state.error, null);
  assert.ok(state.alloc.has('44871'));
  assert.equal(state.alloc.size, 1);
  state = click(state, '12795');
  assert.equal(state.alloc.has('44871'), false);
});

test('weapon conversion changes shared/weapon caps without adding 100 total passive points', () => {
  const state = click(select(9, 'Mercenary2'), '8272');
  assert.equal(state.error, null);
  const points = buildPoints(tree, state);
  assert.equal(points.sharedBudget, 23);
  assert.equal(points.weaponBudget, 125);
  assert.equal(points.budget, 123);
});

test('two weapon paths pay for the larger set and cannot route through each other', () => {
  let state = select(6);
  const neighbors = tree.adjacency.get(tree.classStart.get(6).key).filter((k) => !tree.nodes.get(k).ascendancyId);
  state = buildReducer(state, { type: 'setMode', mode: 1 });
  state = click(state, neighbors[0]);
  state = buildReducer(state, { type: 'setMode', mode: 2 });
  state = click(state, neighbors[1]);
  assert.equal(state.error, null);
  assert.equal(buildPoints(tree, state).main, 1);
  assert.equal(state.alloc.size, 2);
  const invalid = { ...state, alloc: new Map([[neighbors[0], 1], ['479', 2]]) };
  assert.notEqual(validateBuild(tree, invalid), null);
});

test('shared starts preserve selected classes and unavailable classes/foreign ascendancies are rejected', () => {
  const start = tree.classStart.get(6);
  assert.equal(classAtStart(tree, start, 6), 6);
  assert.equal(classAtStart(tree, start, null), 6);
  assert.match(buildReducer(select(6), { type: 'selectAsc', id: 'Witch2', tree }).error, /belonging/);
  assert.match(buildReducer(initialBuild, { type: 'selectClass', idx: 0, tree }).error, /not available/);
});

test('Duelist and Shadow select their real main-tree starts without placeholder ascendancies', () => {
  for (const index of [3, 4]) {
    let state = select(index);
    assert.equal(state.selectedClass, index);
    assert.equal(tree.classes[index].ascendancies.length, 0);
    assert.equal(classAtStart(tree, tree.classStart.get(index), index), index);
    const neighbor = tree.adjacency.get(tree.classStart.get(index).key).find((key) => !tree.nodes.get(key).ascendancyId);
    state = click(state, neighbor);
    assert.equal(state.error, null);
    assert.ok(state.alloc.has(neighbor));
    assert.equal(validateBuild(tree, state), null);
    assert.equal(deserializeBuild(serializeBuild(state)).ok, true);
  }
});

test('legacy 0.5 and new revisioned saves round-trip; 0.4 and other revisions fail clearly', () => {
  const old = deserializeBuild(encode(legacy));
  assert.equal(old.ok, true);
  assert.equal(validateBuild(tree, old.build), null);
  const state = click(select(1, 'Witch2'), '8415');
  const next = deserializeBuild(serializeBuild(state));
  assert.equal(next.ok, true);
  assert.deepEqual(next.build.ascAlloc, state.ascAlloc);
  assert.equal(next.build.dataRevision, tree.revision);
  assert.match(deserializeBuild(encode({ ...legacy, v: '0.4' })).error, /retired/);
  assert.match(deserializeBuild(encode({ ...legacy, f: 1, r: 'poe2-1.0' })).error, /revision/);
});

test('malformed saves, foreign nodes, multiple choices, disconnected branches and overspending fail', () => {
  for (const patch of [{ m: 9 }, { b: -1 }, { c: '6' }, { al: '12:7' }, { al: '12:0,12:1' }, { as: '1,1' }]) {
    assert.equal(deserializeBuild(encode({ ...legacy, ...patch })).ok, false);
  }
  assert.match(validateBuild(tree, { ...select(6), selectedClass: 999 }), /unavailable/);
  assert.match(validateBuild(tree, { ...select(6), alloc: new Map([['999999', 0]]) }), /Invalid/);
  assert.match(validateBuild(tree, { ...select(6), alloc: new Map([['479', 0]]) }), /required/);
  let state = click(select(10, 'Monk3'), '664');
  state = { ...state, ascAlloc: new Set([...state.ascAlloc, '26283']) };
  assert.match(validateBuild(tree, state), /current choice/);
  const zero = { ...select(6), baseBudget: 0 };
  const key = tree.adjacency.get(tree.classStart.get(6).key).find((k) => !tree.nodes.get(k).ascendancyId);
  assert.equal(previewAllocation(tree, zero, tree.nodes.get(key)), null);
  assert.match(click(zero, key).error, /budget/);
});

test('replacement checks reject missing nodes, connections, overrides and unsupported constraints', () => {
  let bad = structuredClone(raw);
  delete bad.nodes['44871'];
  assert.throws(() => parseTree(bad), /missing node/);
  bad = structuredClone(raw);
  bad.edges = bad.edges.filter((e) => ![String(e.from), String(e.to)].includes('44871'));
  assert.throws(() => parseTree(bad), /Missing exported connection/);
  bad = structuredClone(raw);
  bad.nodes['479'].unlockConstraint.unrecognised = true;
  assert.throws(() => parseTree(bad), /unlock/);
  const atlas = (name) => {
    const frames = JSON.parse(fs.readFileSync(path.join(root, 'assets', `${name}.json`), 'utf8')).frames;
    return { has: (key) => key in frames };
  };
  const set = { skills: atlas('skills'), frame: atlas('frame') };
  assert.doesNotThrow(() => validateTreeAssets(tree, set));
  assert.throws(() => validateTreeAssets(tree, { ...set, skills: { has: () => false } }), /Missing passive icon/);
  assert.throws(() => validateTreeAssets(tree, { ...set, frame: { has: () => false } }), /Missing node frame/);
});

test('HTTP failures and stale holder contents produce actionable errors', async () => {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async () => new Response('', { status: 404 });
    await assert.rejects(loadTree(), /HTTP 404/);
    globalThis.fetch = async () => new Response('{}');
    await assert.rejects(loadTree(), /declared revision/);
    globalThis.fetch = async () => new Response(fs.readFileSync(path.join(root, 'data', DATASET.file)));
    assert.equal((await loadTree()).revision, DATASET.revision);
  } finally { globalThis.fetch = original; }
});


test('Infiltrator registers the supplied diagram and enforces free exclusive choices', () => {
  const view = addAscendancyPreviews(tree);
  const id = 'preview:Shadow:Infiltrator';
  const nodes = view.nodeList.filter((n) => n.ascendancyId === id);
  assert.equal(nodes.filter((n) => !n.hidden).length, 19);
  assert.equal(nodes.filter((n) => n.kind === 'ascNotable').length, 8);
  assert.equal(nodes.filter((n) => n.hidden).length, 7);
  assert.ok(nodes.every((n) => !n.preview));
  let state = buildReducer(initialBuild, { type: 'selectClass', idx: 4, tree: view });
  state = buildReducer(state, { type: 'selectAsc', id, tree: view });
  const choose = (suffix) => { state = buildReducer(state, { type: 'chooseOption', tree: view, node: view.nodes.get(id + ':' + suffix) }); assert.equal(state.error, null); };
  choose('heist-maligaro');
  const spent = buildPoints(view, state).asc;
  assert.ok(state.ascAlloc.has(id + ':grand-heist'));
  choose('heist-izaro');
  assert.equal(state.ascAlloc.has(id + ':heist-maligaro'), false);
  assert.equal(state.ascAlloc.has(id + ':heist-izaro'), true);
  assert.equal(buildPoints(view, state).asc, spent);
  choose('forge-leylines');
  choose('forge-fragments');
  assert.equal(state.ascAlloc.has(id + ':forge-leylines'), false);
  assert.equal(state.ascAlloc.has(id + ':forge-fragments'), true);
  const decoded = deserializeBuild(serializeBuild(state));
  assert.equal(decoded.ok, true);
  assert.equal(validateBuild(view, decoded.build), null);
  state = buildReducer(state, { type: 'clickNode', tree: view, node: view.nodes.get(id + ':grand-heist') });
  assert.equal(state.ascAlloc.has(id + ':heist-izaro'), false);
});


test('The Knight has complete exclusive choices, correct ownership and save support', () => {
  const view = addAscendancyPreviews(tree);
  const id = 'preview:Duelist:Knight';
  const nodes = view.nodeList.filter((n) => n.ascendancyId === id);
  assert.equal(nodes.filter((n) => !n.hidden).length, 16);
  assert.equal(nodes.filter((n) => n.kind === 'ascNotable').length, 7);
  assert.equal(nodes.filter((n) => n.hidden).length, 7);
  const standards = nodes.filter((n) => n.multipleChoiceParent === id + ':bannerlord');
  assert.equal(standards.length, 5);
  assert.ok(standards.every((n) => n.skills.length === 1 && n.skills[0].description && !n.descriptionPending));
  let state = buildReducer(initialBuild, { type: 'selectClass', idx: 3, tree: view });
  state = buildReducer(state, { type: 'selectAsc', id, tree: view });
  const choose = (suffix) => { state = buildReducer(state, { type: 'chooseOption', tree: view, node: view.nodes.get(id + ':' + suffix) }); assert.equal(state.error, null); };
  choose('standard-maraketh');
  const points = buildPoints(view, state).asc;
  for (const suffix of ['standard-karui', 'standard-vaal', 'standard-ezomyte', 'standard-kalguuran']) {
    choose(suffix);
    assert.equal(buildPoints(view, state).asc, points);
    assert.equal(standards.filter((n) => state.ascAlloc.has(n.key)).length, 1);
  }
  choose('crusade-single');
  choose('crusade-surrounded');
  assert.equal(state.ascAlloc.has(id + ':crusade-single'), false);
  const decoded = deserializeBuild(serializeBuild(state));
  assert.equal(decoded.ok, true);
  assert.equal(validateBuild(view, decoded.build), null);
  assert.equal(view.classes[4].ascendancies.some((a) => a.id === id), false);
});


test('every available ascendancy resolves an immediate centre view with zero allocated points', () => {
  const view = addAscendancyPreviews(tree);
  const { getAscendancyView } = lib('backgrounds');
  const { pickNode } = load(path.join(root, 'app/src/render/draw.ts'));
  assert.equal(getAscendancyView(view, null), null);
  for (const [index, cls] of view.classes.entries()) for (const asc of cls.ascendancies) {
    let state = buildReducer(initialBuild, { type: 'selectClass', idx: index, tree: view });
    state = buildReducer(state, { type: 'selectAsc', id: asc.id, tree: view });
    assert.equal(state.error, null);
    assert.equal(state.ascAlloc.size, 0);
    const offset = getAscendancyView(view, state.selectedAsc);
    assert.ok(offset?.background, asc.name);
    assert.equal(offset.background.x + offset.dx, 0, asc.name);
    assert.equal(offset.background.y + offset.dy, 0, asc.name);
    const node = view.nodeList.find((n) => n.ascendancyId === asc.id && n.kind === 'ascNotable');
    assert.equal(pickNode(view, node.x + offset.dx, node.y + offset.dy, asc.id, offset)?.key, node.key, asc.name);
  }
});

test('all selected ascendancy backgrounds render at the centre before allocating a point', () => {
  const view = addAscendancyPreviews(tree);
  const { getAscendancyView, ASCENDANCY_BACKGROUNDS } = lib('backgrounds');
  const { renderTree } = load(path.join(root, 'app/src/render/draw.ts'));
  const { Camera } = lib('camera');
  const previous = globalThis.Path2D;
  globalThis.Path2D = class { moveTo() {} lineTo() {} arc() {} quadraticCurveTo() {} };
  try {
    const cam = new Camera(); cam.setViewport(1400, 900); cam.zoom = 0.2;
    const context = new Proxy({}, { get: (target, key) => key in target ? target[key] : () => {} });
    const draws = [];
    const atlas = { frames: {}, has: () => false, drawCentered: () => 100 };
    const previews = Object.fromEntries(view.nodeList.filter((n) => n.iconAtlas).map((n) => [n.iconAtlas, atlas]));
    const backgrounds = Object.fromEntries(ASCENDANCY_BACKGROUNDS.map((p) => [p.atlas, {
      drawCentered: (_ctx, frame, x, y) => draws.push({ frame, x, y })
    }]));
    for (const [index, cls] of view.classes.entries()) for (const asc of cls.ascendancies) {
      draws.length = 0;
      const offset = getAscendancyView(view, asc.id);
      renderTree(context, cam, view, { skills: atlas, skillsDisabled: atlas, frame: atlas, mastery: atlas, backgrounds, previews }, {
        dpr: 1, selectedClass: index, selectedAsc: asc.id, ascOffset: offset, allocated: new Set(), weaponTag: new Map(),
        searchHits: new Set(), previewKeys: new Set(), previewTag: 0, focusKey: null, hoverKey: null, time: 0,
      });
      assert.ok(draws.some((d) => d.frame === offset.background.frame && d.x === 0 && d.y === 0), asc.name);
    }
  } finally { if (previous === undefined) delete globalThis.Path2D; else globalThis.Path2D = previous; }
});


test('changing ascendancy or class resets every allocation layer', () => {
  let state = select(6, 'Warrior1');
  const ascNode = tree.nodeList.find((n) => n.ascendancyId === 'Warrior1' && n.kind === 'ascNormal');
  state = click(state, ascNode.key);
  assert.equal(state.error, null);
  assert.ok(buildPoints(tree, state).asc > 0);
  const origin = tree.classStart.get(6);
  const candidates = tree.nodeList.filter((n) => !n.ascendancyId && !n.classStartIndex && n.kind === 'small')
    .sort((a,b) => Math.hypot(a.x-origin.x,a.y-origin.y)-Math.hypot(b.x-origin.x,b.y-origin.y));
  for (const mode of [0, 1, 2]) {
    state = buildReducer(state, { type: 'setMode', mode });
    let assigned = false;
    for (const node of candidates.slice(0,100)) {
      if (state.alloc.has(node.key)) continue;
      const next = click(state, node.key);
      if (!next.error && next.alloc.get(node.key) === mode) { state = next; assigned = true; break; }
    }
    assert.ok(assigned);
  }
  assert.ok([0, 1, 2].every((mode) => [...state.alloc.values()].includes(mode)));
  assert.equal(buildReducer(state, { type: 'selectAsc', id: 'Warrior1', tree }).ascAlloc.size, state.ascAlloc.size);
  for (const action of [{ type: 'selectAsc', id: 'Warrior2', tree }, { type: 'selectAsc', id: null, tree }, { type: 'selectClass', idx: 2, tree }]) {
    const next = buildReducer(state, action);
    assert.equal(next.error, null);
    assert.equal(next.alloc.size, 0);
    assert.equal(next.ascAlloc.size, 0);
    assert.equal(next.mode, 0);
    assert.equal(buildPoints(tree, next).asc, 0);
    assert.equal(next.baseBudget, state.baseBudget);
  }
});
