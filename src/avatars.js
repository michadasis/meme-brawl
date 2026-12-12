// Little blob faces built from parts, so an avatar is just four numbers to send around.
import { clamp, randInt } from './util.js';

const INK = '#16130f';
export const SKINS = ['#ff7a59', '#ffd23f', '#5ec8f2', '#7fd18b', '#b98cff', '#ff9ec4', '#f2a65a', '#e8e4da', '#9aa3ad'];

const s = `stroke="${INK}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"`;

const EYES = [
  // dots
  `<circle cx="24" cy="29" r="3.4" fill="${INK}"/><circle cx="40" cy="29" r="3.4" fill="${INK}"/>`,
  // big
  `<circle cx="23" cy="28" r="6.5" fill="#fff" ${s}/><circle cx="41" cy="28" r="6.5" fill="#fff" ${s}/><circle cx="24" cy="29" r="2.6" fill="${INK}"/><circle cx="40" cy="29" r="2.6" fill="${INK}"/>`,
  // sleepy
  `<path d="M18 29q5 4 10 0M36 29q5 4 10 0" fill="none" ${s}/>`,
  // angry
  `<path d="M17 21l10 4M47 21l-10 4" fill="none" ${s}/><circle cx="24" cy="30" r="3.2" fill="${INK}"/><circle cx="40" cy="30" r="3.2" fill="${INK}"/>`,
  // shades
  `<path d="M13 24h17v5a6 6 0 0 1-6 6h-5a6 6 0 0 1-6-6zM34 24h17v5a6 6 0 0 1-6 6h-5a6 6 0 0 1-6-6z" fill="${INK}"/><path d="M29 26h6" ${s}/><path d="M17 27l3-2M38 27l3-2" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/>`,
  // dead
  `<path d="M19 25l8 8M27 25l-8 8M37 25l8 8M45 25l-8 8" ${s}/>`,
  // side eye
  `<ellipse cx="23" cy="28" rx="6.5" ry="5" fill="#fff" ${s}/><ellipse cx="41" cy="28" rx="6.5" ry="5" fill="#fff" ${s}/><circle cx="26.5" cy="28.5" r="2.4" fill="${INK}"/><circle cx="44.5" cy="28.5" r="2.4" fill="${INK}"/>`,
  // one eyebrow up
  `<path d="M17 22q5-5 10-1M37 24h10" fill="none" ${s}/><circle cx="23" cy="29" r="3.2" fill="${INK}"/><circle cx="41" cy="29" r="3.2" fill="${INK}"/>`,
];

const MOUTHS = [
  `<path d="M23 40q9 8 18 0" fill="none" ${s}/>`,
  `<path d="M25 43h14" ${s}/>`,
  `<ellipse cx="32" cy="43" rx="6" ry="5" fill="${INK}"/><path d="M28 45.5q4-3 8 0" fill="#ff6b81"/>`,
  `<path d="M20 39h24q-2 10-12 10t-12-10z" fill="#fff" ${s}/><path d="M26 39v4M32 39v5M38 39v4" stroke="${INK}" stroke-width="2"/>`,
  `<path d="M23 40q9 7 18 0" fill="none" ${s}/><path d="M33 43.5v4a3.5 3.5 0 0 0 7 0v-6" fill="#ff6b81" ${s}/>`,
  `<path d="M21 43q3.5-4 7 0t7 0t7 0" fill="none" ${s}/>`,
  `<circle cx="32" cy="43" r="3.6" fill="${INK}"/>`,
  `<path d="M24 44q8-6 16 0" fill="none" ${s}/>`,
];

const EXTRAS = [
  '',
  // cap
  `<path d="M14 19q18-19 36 0z" fill="#e8402f" ${s}/><path d="M44 18q9 0 13 3" fill="none" ${s}/>`,
  // horns
  `<path d="M17 15l-4-11 10 7M47 15l4-11-10 7" fill="#e8402f" ${s}/>`,
  // halo
  `<ellipse cx="32" cy="5" rx="13" ry="3.2" fill="none" stroke="#f5c400" stroke-width="3"/>`,
  // bow
  `<path d="M32 9l-9-5v10zM32 9l9-5v10z" fill="#ff5fa2" ${s}/><circle cx="32" cy="9" r="2.4" fill="#ff5fa2" ${s}/>`,
  // sprout
  `<path d="M32 9V3" ${s}/><path d="M32 4q-8-3-10 2 6 3 10-2zM32 4q8-3 10 2-6 3-10-2z" fill="#58b368" ${s}/>`,
  // antenna
  `<path d="M32 8V1" ${s}/><circle cx="32" cy="1.5" r="3" fill="#e8402f" ${s}/>`,
  // party hat
  `<path d="M24 11l8-11 8 11z" fill="#4c7cf0" ${s}/><circle cx="32" cy="0.5" r="2.2" fill="#ffd23f"/>`,
];

export const PARTS = { c: SKINS.length, e: EYES.length, m: MOUTHS.length, x: EXTRAS.length };

export function randomAvatar() {
  return { c: randInt(PARTS.c), e: randInt(PARTS.e), m: randInt(PARTS.m), x: randInt(3) ? 0 : 1 + randInt(PARTS.x - 1) };
}

export function cleanAvatar(a) {
  if (!a || typeof a !== 'object') return randomAvatar();
  // only roll a random face when a part is actually missing, this runs every time a face is drawn
  let r = null;
  const out = {};
  for (const k of Object.keys(PARTS)) out[k] = Number.isInteger(a[k]) ? clamp(a[k], 0, PARTS[k] - 1) : (r = r || randomAvatar())[k];
  return out;
}

// the inside of the face's <svg>, <Avatar> wraps it
export function avatarInner(a) {
  a = cleanAvatar(a);
  return `<path d="M32 9c15 0 25 9 25 24 0 14-10 24-25 24S7 47 7 33C7 18 17 9 32 9z" fill="${SKINS[a.c]}" ${s}/>`
    + `<path d="M15 41q2 6 7 8" fill="none" stroke="#fff" stroke-opacity=".35" stroke-width="3" stroke-linecap="round"/>`
    + EYES[a.e] + MOUTHS[a.m] + EXTRAS[a.x];
}
