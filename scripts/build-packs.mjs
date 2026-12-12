// Splits src/templates.json into public/packs/<pack>-<n>.json chunks so nobody has to download the whole list.
// Only the host loads the packs they picked; everyone else gets the templates they need from the host.
// Runs before dev and build (see package.json), the output isn't committed.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { PACKS, isSpicy, packsOf } from '../src/pack-rules.js';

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
    // spicy ones get flagged so the host can leave them out
    const slice = list.slice(c * CHUNK, (c + 1) * CHUNK).map(({ p, ...t }) => (isSpicy({ ...t, p }) ? { ...t, s: 1 } : t));
    writeFileSync(new URL(`${id}-${c}.json`, dir), JSON.stringify(slice));
  }
  meta[id] = { count: list.length, chunks, spicy: list.filter(isSpicy).length };
}
// animated templates get their own files per pack, they only load when the host turns GIF memes on
meta.gifs = {};
const gifPath = new URL('src/gifs.json', root);
const gifs = existsSync(gifPath) ? JSON.parse(readFileSync(gifPath, 'utf8')) : [];
const gifsByPack = Object.fromEntries(PACKS.map((p) => [p.id, []]));
gifs.forEach((t, rank) => {
  for (const id of packsOf(t, rank)) gifsByPack[id].push(isSpicy(t) ? { i: t.i, n: t.n, v: 1, s: 1 } : { i: t.i, n: t.n, v: 1 });
});
for (const [id, list] of Object.entries(gifsByPack)) {
  if (!list.length) continue;
  const chunks = Math.ceil(list.length / CHUNK);
  for (let c = 0; c < chunks; c++) writeFileSync(new URL(`gif-${id}-${c}.json`, dir), JSON.stringify(list.slice(c * CHUNK, (c + 1) * CHUNK)));
  meta.gifs[id] = { count: list.length, chunks };
}

writeFileSync(new URL('src/pack-meta.json', root), JSON.stringify(meta, null, 2) + '\n');
console.log(Object.entries(meta).filter(([id]) => id !== 'gifs').map(([id, m]) => `${id} ${m.count} (${m.spicy} spicy)`).join(', '));
console.log('gifs: ' + Object.entries(meta.gifs).map(([id, m]) => `${id} ${m.count}`).join(', '));
