// Pack names and sizes for the lobby, and loading a pack's templates for the host.
import META from './pack-meta.json';
import { PACKS as ALL_PACKS } from './pack-rules.js';
import { loadChunk } from './templates.js';
import { shuffle } from './util.js';

export const PACKS = ALL_PACKS.filter((p) => META[p.id]);
export const DEFAULT_PACKS = ['hall'];
export const packSize = (id) => (META[id] ? META[id].count : 0);

// a game never needs more than this many chunks (5000 templates each) per pack
const MAX_CHUNKS = 3;

export function cleanPacks(ids) {
  if (!Array.isArray(ids)) return null;
  const ok = [...new Set(ids.filter((id) => META[id]))];
  return ok.length ? ok : null;
}

// template ids to draw from for these packs. Big packs get their most popular chunk plus a couple of random
// ones, so a game never downloads the whole thing but every template still gets a shot over time.
export async function loadPool(ids) {
  if (ids.includes('all')) ids = ['all'];
  const jobs = [];
  for (const id of ids) {
    const n = META[id].chunks;
    const rest = shuffle([...Array(n).keys()].slice(1)).slice(0, MAX_CHUNKS - 1);
    for (const c of [0, ...rest]) jobs.push(loadChunk(id, c));
  }
  const lists = await Promise.all(jobs);
  return [...new Set(lists.flat())];
}
