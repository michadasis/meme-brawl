// Tiny synth bleeps so there's no audio files to ship.
import { save, store } from './util.js';

let ctx = null;
let muted = store('muted', false);

function ac() {
  if (!ctx) {
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return null;
    ctx = new C();
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

// browsers only allow audio after a gesture, so wake it on the first tap
addEventListener('pointerdown', () => ac(), { once: true });

function tone(freq, { at = 0, len = 0.12, type = 'square', vol = 0.06, slide = 0 } = {}) {
  if (muted) return;
  const a = ac();
  if (!a) return;
  const t = a.currentTime + at;
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), t + len);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  o.connect(g).connect(a.destination);
  o.start(t);
  o.stop(t + len + 0.02);
}

export const sfx = {
  click: () => tone(520, { len: 0.05, vol: 0.03 }),
  join: () => { tone(440, { len: 0.08 }); tone(660, { at: 0.08, len: 0.1 }); },
  leave: () => { tone(500, { len: 0.08 }); tone(330, { at: 0.08, len: 0.12 }); },
  tick: () => tone(1200, { len: 0.03, type: 'triangle', vol: 0.05 }),
  go: () => { tone(392, { len: 0.1 }); tone(523, { at: 0.1, len: 0.1 }); tone(784, { at: 0.2, len: 0.2 }); },
  vote: (r) => tone([220, 330, 520][r] || 400, { len: 0.12, type: 'triangle', vol: 0.08, slide: (r - 1) * 120 }),
  reveal: () => { tone(300, { len: 0.25, type: 'sawtooth', vol: 0.03, slide: 500 }); },
  points: () => { tone(880, { len: 0.06, type: 'triangle' }); tone(1320, { at: 0.06, len: 0.12, type: 'triangle' }); },
  boo: () => tone(160, { len: 0.4, type: 'sawtooth', vol: 0.04, slide: -60 }),
  win: () => [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone(f, { at: i * 0.11, len: 0.16, type: 'triangle', vol: 0.07 })),
  get muted() { return muted; },
  toggle() { muted = !muted; save('muted', muted); return muted; },
};
