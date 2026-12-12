// Templates the page knows about. Nothing is bundled: the host downloads the packs it picked
// (public/packs, built by scripts/build-packs.mjs) and guests get each template from the host's snapshots.
const IMG = 'https://i.imgflip.com/';
const BY_ID = new Map();

// compact entry from the pack files -> what the game uses
export function unpack(t) {
  // animated templates are mp4s on imgflip, and their size isn't known until the video loads
  if (t.v) return { id: t.i, name: t.n, w: 1, h: 1, url: IMG + t.i + '.mp4', alt: null, video: true, sized: false, spicy: !!t.s };
  const png = t.e === 'p';
  return {
    id: t.i,
    name: t.n,
    w: t.w,
    h: t.h,
    url: IMG + t.i + (png ? '.png' : '.jpg'),
    // the file type wasn't checked for this one, so if the jpg 404s try the png
    alt: t.e === 'u' ? IMG + t.i + '.png' : null,
    video: false,
    sized: true,
    spicy: !!t.s,
  };
}

const EXT = (url) => (String(url).endsWith('.mp4') ? '.mp4' : String(url).endsWith('.png') ? '.png' : '.jpg');
const clean = (t) => t && typeof t.id === 'string' && /^[a-z0-9]{1,12}$/.test(t.id) && {
  id: t.id,
  name: String(t.name || '').slice(0, 120),
  w: Math.max(1, +t.w || 1),
  h: Math.max(1, +t.h || 1),
  url: IMG + t.id + EXT(t.url),
  alt: t.alt ? IMG + t.id + '.png' : null,
  video: EXT(t.url) === '.mp4',
  sized: !!t.sized || EXT(t.url) !== '.mp4',
};

export function register(t) {
  const c = clean(t);
  if (!c) return null;
  const had = BY_ID.get(c.id);
  if (!had) BY_ID.set(c.id, c);
  // the host may have measured a GIF since we last heard about it
  else if (!had.sized && c.sized) Object.assign(had, { w: c.w, h: c.h, sized: true });
  return BY_ID.get(c.id);
}

export const template = (id) => BY_ID.get(id);

// what goes over the wire to guests
export const wire = (id) => {
  const t = BY_ID.get(id);
  return t ? { id: t.id, name: t.name, w: t.w, h: t.h, url: t.url, alt: t.alt, sized: t.sized } : null;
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

// renders the template's image, or a looping muted video for GIF templates
export function media(t, extra = '') {
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  if (t.video) return `<video src="${esc(t.url)}" data-tpl="${esc(t.id)}" autoplay loop muted playsinline disablepictureinpicture preload="auto" ${extra}></video>`;
  return `<img src="${esc(t.url)}" alt="${esc(t.name)}" data-tpl="${esc(t.id)}" draggable="false" ${extra}>`;
}

// once a GIF's video knows its size, fix up the template and every meme showing it
addEventListener('loadedmetadata', (e) => {
  const v = e.target;
  if (!(v instanceof HTMLVideoElement) || !v.dataset.tpl || !v.videoWidth) return;
  const t = BY_ID.get(v.dataset.tpl);
  if (!t || t.sized) return;
  Object.assign(t, { w: v.videoWidth, h: v.videoHeight, sized: true });
  for (const n of document.querySelectorAll(`video[data-tpl="${t.id}"]`)) {
    const box = n.closest('.meme');
    if (box) { box.style.aspectRatio = `${t.w}/${t.h}`; box.style.setProperty('--ar', t.w / t.h); }
  }
}, true);

// one listener for every template <img> on the page instead of wiring each one up
addEventListener('error', (e) => {
  const img = e.target;
  if (!(img instanceof HTMLImageElement) || !img.dataset.tpl) return;
  const t = BY_ID.get(img.dataset.tpl);
  if (!t) return;
  if (t.alt) { t.url = t.alt; t.alt = null; }
  if (img.src !== t.url) img.src = t.url;
}, true);
