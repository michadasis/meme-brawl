// A meme is a template id plus caption boxes. Positions are fractions of the image and text size is
// a percent of its width, so the same meme looks identical at any size and in the exported PNG.
import { TEXT_COLORS } from './config.js';
import { media, template } from './templates.js';
import { el, esc } from './util.js';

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
  return `left:${b.x * 100}%;top:${b.y * 100}%;width:${b.w * 100}%;--size:${b.size};--fill:${c.fill};--stroke:${c.stroke}`;
}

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

const MISSING = { id: '', name: 'Missing template', url: '', w: 4, h: 3 };

// the podium can have dozens of GIF memes, only the ones on screen get to play
const onScreen = typeof IntersectionObserver !== 'undefined'
  ? new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (e.isIntersecting) e.target.play().catch(() => {});
      else e.target.pause();
    }
  }, { rootMargin: '200px' })
  : null;

export function memeView(meme) {
  const t = template(meme.tpl) || MISSING;
  const node = el(`<div class="meme" style="--ar:${t.w / t.h};aspect-ratio:${t.w}/${t.h}">
    ${media(t, t.video ? '' : 'loading="lazy"')}${t.video ? '<span class="gif-tag">GIF</span>' : ''}
    ${meme.boxes.filter((b) => b.text.trim()).map((b) => `<div class="mbox" style="${boxStyle(b)}"><div class="mtext${b.caps ? ' caps' : ''}">${esc(b.text)}</div></div>`).join('')}
  </div>`);
  watchSize(node);
  const video = t.video && node.querySelector('video');
  if (video && onScreen) onScreen.observe(video);
  return node;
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
  return canvas;
}

export async function downloadMeme(meme, name = 'meme') {
  const canvas = await renderMeme(meme, 1200);
  const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${name.replace(/[^\w-]+/g, '-').toLowerCase()}.png`;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
