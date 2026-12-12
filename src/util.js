export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

export function el(html) {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}

export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const randInt = (n) => Math.floor(Math.random() * n);
export const pick = (arr) => arr[randInt(arr.length)];

export function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = randInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function uid(len = 12) {
  const abc = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let s = '';
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  for (const b of bytes) s += abc[b % abc.length];
  return s;
}

// no vowels so a random code never spells anything rude
const CODE_LETTERS = 'BCDFGHJKLMNPQRSTVWXZ';
export function roomCode() {
  let s = '';
  for (let i = 0; i < 4; i++) s += CODE_LETTERS[randInt(CODE_LETTERS.length)];
  return s;
}
export const cleanCode = (s) => String(s || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);

export const params = new URLSearchParams(location.search);

export function debounce(fn, ms) {
  let t = 0;
  const d = (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
  d.flush = (...args) => { clearTimeout(t); fn(...args); };
  d.cancel = () => clearTimeout(t);
  return d;
}

export function store(key, fallback) {
  try {
    const v = localStorage.getItem('memebrawl.' + key);
    return v == null ? fallback : JSON.parse(v);
  } catch { return fallback; }
}
export function save(key, value) {
  try { localStorage.setItem('memebrawl.' + key, JSON.stringify(value)); } catch { /* private mode */ }
}

// family friendly mode: blanks out the usual suspects, keeps the first letter so it still reads as a joke
const SWEARS = new RegExp(`(?<!\\p{L})((?:fuck|shit|bitch|bastard|cunt|dick|cock|pussy|asshole|arsehole|piss|wank|twat|slut|whore|porn|nigg|fag|retard|motherfuck|γαμ|μαλακ|πουτ|σκατ|αρχιδ)\\p{L}*|(?:ass|arse|damn|crap|sex|sexy|wtf|stfu|gtfo))(?!\\p{L})`, 'giu');
export const family = (s) => String(s).replace(SWEARS, (w) => w[0] + '*'.repeat(Math.max(1, w.length - 1)));
