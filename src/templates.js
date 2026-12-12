// Templates the page knows about. Nothing is bundled: the host downloads the packs it picked
// (public/packs, built by scripts/build-packs.mjs) and guests get each template from the host's snapshots.
const IMG = 'https://i.imgflip.com/';
const BY_ID = new Map();

// compact entry from the pack files -> what the game uses
export function unpack(t) {
  const png = t.e === 'p';
  return {
    id: t.i,
    name: t.n,
    w: t.w,
    h: t.h,
    url: IMG + t.i + (png ? '.png' : '.jpg'),
    // the file type wasn't checked for this one, so if the jpg 404s try the png
    alt: t.e === 'u' ? IMG + t.i + '.png' : null,
  };
}

const clean = (t) => t && typeof t.id === 'string' && /^[a-z0-9]{1,12}$/.test(t.id) && {
  id: t.id,
  name: String(t.name || '').slice(0, 120),
  w: Math.max(1, +t.w || 1),
  h: Math.max(1, +t.h || 1),
  url: IMG + t.id + (String(t.url).endsWith('.png') ? '.png' : '.jpg'),
  alt: t.alt ? IMG + t.id + '.png' : null,
};

export function register(t) {
  const c = clean(t);
  if (!c) return null;
  if (!BY_ID.has(c.id)) BY_ID.set(c.id, c);
  return BY_ID.get(c.id);
}

export const template = (id) => BY_ID.get(id);

// what goes over the wire to guests
export const wire = (id) => {
  const t = BY_ID.get(id);
  return t ? { id: t.id, name: t.name, w: t.w, h: t.h, url: t.url, alt: t.alt } : null;
};

const chunks = new Map();
export function loadChunk(pack, n) {
  const key = `${pack}-${n}`;
  if (!chunks.has(key)) {
    chunks.set(key, fetch(`/packs/${key}.json`)
      .then((r) => { if (!r.ok) throw new Error('pack ' + key); return r.json(); })
      .then((list) => list.map((t) => { const u = unpack(t); BY_ID.set(u.id, BY_ID.get(u.id) || u); return u.id; }))
      .catch((err) => { chunks.delete(key); throw err; }));
  }
  return chunks.get(key);
}

// one listener for every template <img> on the page instead of wiring each one up
addEventListener('error', (e) => {
  const img = e.target;
  if (!(img instanceof HTMLImageElement) || !img.dataset.tpl) return;
  const t = BY_ID.get(img.dataset.tpl);
  if (!t) return;
  if (t.alt) { t.url = t.alt; t.alt = null; }
  if (img.src !== t.url) img.src = t.url;
}, true);
