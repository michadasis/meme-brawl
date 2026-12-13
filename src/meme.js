// A meme is a template id plus caption boxes. Positions are fractions of the image and text size is
// a percent of its width, so the same meme looks identical at any size and in the exported PNG.
import { TEXT_COLORS } from './config.js';
import { template } from './templates.js';

export { template };

export const LINE_HEIGHT = 1.08;
export const STROKE = 0.14;

export function defaultBoxes() {
  return [
    { x: 0.04, y: 0.03, w: 0.92, text: '', size: 8, color: 0, caps: true },
    { x: 0.04, y: 0.8, w: 0.92, text: '', size: 8, color: 0, caps: true },
  ];
}

export function boxStyle(b) {
  const c = TEXT_COLORS[b.color] || TEXT_COLORS[0];
  return { left: b.x * 100 + '%', top: b.y * 100 + '%', width: b.w * 100 + '%', '--size': b.size, '--fill': c.fill, '--stroke': c.stroke };
}

export const sizeStyle = (t) => ({ '--ar': t.w / t.h, aspectRatio: `${t.w}/${t.h}` });

// keeps --u (1% of the meme's width in px) in sync with the element's size
const sizer = typeof ResizeObserver !== 'undefined'
  ? new ResizeObserver((entries) => {
    for (const e of entries) e.target.style.setProperty('--u', e.contentRect.width / 100 + 'px');
  })
  : null;

export function watchSize(node) {
  if (sizer) sizer.observe(node);
  return () => sizer && sizer.unobserve(node);
}

export const MISSING = { id: '', name: 'Missing template', url: '', w: 4, h: 3 };

// the podium can have dozens of GIF memes, only the ones on screen get to play
const onScreen = typeof IntersectionObserver !== 'undefined'
  ? new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (e.isIntersecting) e.target.play().catch(() => {});
      else e.target.pause();
    }
  }, { rootMargin: '200px' })
  : null;

export function watchPlay(video) {
  if (onScreen) onScreen.observe(video);
  return () => onScreen && onScreen.unobserve(video);
}

/* ---------- export to PNG ---------- */

const loaded = new Map();
function loadImage(url) {
  if (!loaded.has(url)) {
    loaded.set(url, new Promise((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = () => { loaded.delete(url); reject(new Error('image failed')); };
      img.src = url;
    }));
  }
  return loaded.get(url);
}

function wrap(ctx, text, max) {
  const lines = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const tryLine = line ? line + ' ' + word : word;
      if (ctx.measureText(tryLine).width <= max) { line = tryLine; continue; }
      if (line) lines.push(line);
      // a single word wider than the box gets broken up, same as overflow-wrap:anywhere
      line = '';
      for (const ch of word) {
        if (ctx.measureText(line + ch).width > max && line) { lines.push(line); line = ch; } else line += ch;
      }
    }
    lines.push(line);
  }
  return lines;
}

function captions(ctx, meme, W, H) {
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;
  for (const b of meme.boxes) {
    if (!b.text.trim()) continue;
    const c = TEXT_COLORS[b.color] || TEXT_COLORS[0];
    const fs = b.size / 100 * W;
    const lh = fs * LINE_HEIGHT;
    ctx.font = `${fs}px Anton, Impact, 'Arial Narrow', sans-serif`;
    const lines = wrap(ctx, b.caps ? b.text.toUpperCase() : b.text, b.w * W);
    const cx = (b.x + b.w / 2) * W;
    lines.forEach((line, i) => {
      const y = b.y * H + lh * i + lh / 2;
      ctx.lineWidth = fs * STROKE;
      ctx.strokeStyle = c.stroke;
      ctx.strokeText(line, cx, y);
      ctx.fillStyle = c.fill;
      ctx.fillText(line, cx, y);
    });
  }
}

export async function renderMeme(meme, maxW = 1000) {
  const t = template(meme.tpl);
  const img = await loadImage(t.url).catch(() => {
    if (!t.alt) throw new Error('image failed');
    t.url = t.alt;
    t.alt = null;
    return loadImage(t.url);
  });
  await document.fonts.load('40px Anton').catch(() => {});
  const W = Math.min(maxW, img.naturalWidth || t.w);
  const H = Math.round(W * (img.naturalHeight || t.h) / (img.naturalWidth || t.w));
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0, W, H);
  captions(ctx, meme, W, H);
  return canvas;
}

/* ---------- GIF memes as real GIFs ---------- */

// imgflip only lets its own site read the pixels of its videos, so they come through our domain
// (a rewrite in vercel.json, and the vite proxy locally)
const sameSite = (t) => `/media/${t.id}.mp4`;
const GIF_FPS = 10;
const GIF_SECS = 10;
const GIF_WIDTH = 480;

function seek(v, time) {
  return new Promise((ok) => {
    const done = () => { clearTimeout(timer); ok(); };
    const timer = setTimeout(done, 3000);
    v.addEventListener('seeked', done, { once: true });
    v.currentTime = time;
  });
}

export async function renderGif(meme, onProgress) {
  const t = template(meme.tpl);
  const [{ GIFEncoder, quantize, applyPalette }, v] = await Promise.all([
    import('gifenc'),
    new Promise((ok, no) => {
      const v = document.createElement('video');
      v.muted = true;
      v.playsInline = true;
      v.preload = 'auto';
      v.onloadeddata = () => ok(v);
      v.onerror = () => no(new Error('video failed'));
      v.src = sameSite(t);
    }),
  ]);
  await document.fonts.load('40px Anton').catch(() => {});
  const W = Math.min(GIF_WIDTH, v.videoWidth);
  const H = Math.round(W * v.videoHeight / v.videoWidth);
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  // long ones get cut off, nobody wants a 40MB GIF in the group chat
  const frames = Math.max(1, Math.round(Math.min(v.duration || 1, GIF_SECS) * GIF_FPS));
  const gif = GIFEncoder();
  for (let i = 0; i < frames; i++) {
    await seek(v, i / GIF_FPS);
    ctx.drawImage(v, 0, 0, W, H);
    captions(ctx, meme, W, H);
    const { data } = ctx.getImageData(0, 0, W, H);
    const palette = quantize(data, 256);
    gif.writeFrame(applyPalette(data, palette), W, H, { palette, delay: 1000 / GIF_FPS });
    onProgress?.((i + 1) / frames);
  }
  gif.finish();
  v.removeAttribute('src');
  v.load();
  return new Blob([gif.bytes()], { type: 'image/gif' });
}

function save(blob, name, ext) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${name.replace(/[^\w-]+/g, '-').toLowerCase()}.${ext}`;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

export async function downloadMeme(meme, name = 'meme', onProgress) {
  if (template(meme.tpl)?.video) {
    save(await renderGif(meme, onProgress), name, 'gif');
    return;
  }
  const canvas = await renderMeme(meme, 1200);
  save(await new Promise((r) => canvas.toBlob(r, 'image/png')), name, 'png');
}
