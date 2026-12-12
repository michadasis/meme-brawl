// Splits src/templates.json into public/packs/<pack>-<n>.json chunks so nobody has to download the whole list.
// Only the host loads the packs they picked; everyone else gets the templates they need from the host.
// Runs before dev and build (see package.json), the output isn't committed.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { PACKS, packsOf } from '../src/pack-rules.js';

const CHUNK = 5000;
const root = new URL('..', import.meta.url);
const all = JSON.parse(readFileSync(new URL('src/templates.json', root), 'utf8'));

const byPack = Object.fromEntries(PACKS.map((p) => [p.id, []]));
all.forEach((t, rank) => {
  for (const id of packsOf(t, rank)) byPack[id].push(t);
});

const dir = new URL('public/packs/', root);
rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });

const meta = {};
for (const [id, list] of Object.entries(byPack)) {
  if (!list.length) continue;
  const chunks = Math.ceil(list.length / CHUNK);
  for (let c = 0; c < chunks; c++) {
    // pack ids stay out of the chunks, the file name already says which pack it is
    const slice = list.slice(c * CHUNK, (c + 1) * CHUNK).map(({ p, ...t }) => t);
    writeFileSync(new URL(`${id}-${c}.json`, dir), JSON.stringify(slice));
  }
  meta[id] = { count: list.length, chunks };
}
writeFileSync(new URL('src/pack-meta.json', root), JSON.stringify(meta, null, 2) + '\n');
console.log(Object.entries(meta).map(([id, m]) => `${id} ${m.count}`).join(', '));
