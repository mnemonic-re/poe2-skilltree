import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PUB = path.join(ROOT, 'app/public');
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/tree-manifest.json'), 'utf8'));
if (path.basename(manifest.file) !== manifest.file || !manifest.gameVersion || !manifest.revision ||
    !/^[a-f0-9]{64}$/.test(manifest.sha256) ||
    ![manifest.passiveBudget, manifest.ascendancyBudget, manifest.weaponSetBudget].every((v) => Number.isInteger(v) && v >= 0)) {
  throw new Error('Invalid tree manifest.');
}
const source = path.join(ROOT, 'data', manifest.file);
const bytes = fs.readFileSync(source);
const tree = JSON.parse(bytes.toString('utf8'));
const hash = createHash('sha256').update(JSON.stringify(tree)).digest('hex');
if (hash !== manifest.sha256 || manifest.revision !== `poe2-${manifest.gameVersion}-${hash.slice(0, 12)}`) {
  throw new Error('Canonical tree JSON changed without updating its manifest checksum and data revision.');
}
if (!tree.nodes || (tree.edges !== undefined && !Array.isArray(tree.edges)) || !Array.isArray(tree.classes)) throw new Error('Invalid tree export.');
const assetsDir = path.join(ROOT, 'assets');
const assets = fs.readdirSync(assetsDir);
// Validate inputs before publishing any generated data. Missing files must fail preparation.
for (const name of ['skills', 'skills-disabled', 'frame', 'mastery-effect-active']) {
  if (!assets.includes(`${name}.json`)) throw new Error(`Missing required atlas: ${name}.`);
}
for (const file of assets.filter((name) => name.endsWith('.json'))) {
  const atlas = JSON.parse(fs.readFileSync(path.join(assetsDir, file), 'utf8'));
  if (!atlas.frames || !atlas.meta?.image || !fs.existsSync(path.join(assetsDir, atlas.meta.image))) {
    throw new Error(`Missing atlas image or metadata: ${file}.`);
  }
}
fs.mkdirSync(path.join(PUB, 'data'), { recursive: true });
fs.mkdirSync(path.join(PUB, 'assets'), { recursive: true });
for (const file of assets) fs.copyFileSync(path.join(assetsDir, file), path.join(PUB, 'assets', file));
fs.copyFileSync(source, path.join(PUB, 'data', manifest.file));
// Remove the explicitly retired generated dataset on existing local installations too.
const retired = path.join(PUB, 'data/data-0.4.json');
if (fs.existsSync(retired)) fs.unlinkSync(retired);
console.log(`Prepared PoE 2 ${manifest.gameVersion} (${manifest.revision}).`);
