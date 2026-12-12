// Pack names and sizes for the lobby, and loading a pack's templates for the host.
import META from './pack-meta.json';
import { PACKS as ALL_PACKS } from './pack-rules.js';
import { loadChunk, template } from './templates.js';
import { shuffle } from './util.js';

export const PACKS = ALL_PACKS.filter((p) => META[p.id] && META[p.id].count);
export const DEFAULT_PACKS = ['hall'];
export const packSize = (id, spicy = true) => (META[id] ? META[id].count - (spicy ? 0 : META[id].spicy || 0) : 0);
export const gifCount = (ids) => (ids.includes('all') ? ['all'] : ids).reduce((n, id) => n + ((META.gifs || {})[id]?.count || 0), 0);

// a game never needs more than this many chunks (5000 templates each) per pack
const MAX_CHUNKS = 3;

export function cleanPacks(ids) {
  if (!Array.isArray(ids)) return null;
  const ok = [...new Set(ids.filter((id) => META[id]))];
  return ok.length ? ok : null;
}

// template ids to draw from for these packs. Big packs get their most popular chunk plus a couple of random
// ones, so a game never downloads the whole thing but every template still gets a shot over time.
export async function loadPool(ids, withGifs = false, spicy = false) {
  if (ids.includes('all')) ids = ['all'];
  const load = (prefix, meta) => {
    const jobs = [];
    for (const id of ids) {
      if (!meta[id]) continue;
      const rest = shuffle([...Array(meta[id].chunks).keys()].slice(1)).slice(0, MAX_CHUNKS - 1);
      for (const c of [0, ...rest]) jobs.push(loadChunk(prefix + id, c));
    }
    return Promise.all(jobs).then((lists) => [...new Set(lists.flat())].filter((id) => spicy || !template(id).spicy));
  };
  const [stills, gifs] = await Promise.all([load('', META), withGifs ? load('gif-', META.gifs || {}) : []]);
  return { stills, gifs };
}
