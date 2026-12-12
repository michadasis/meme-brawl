// Lobby music, made on the fly with WebAudio so there are no audio files to ship (or license).
// A lazy lo-fi loop: four jazzy chords, a walking-ish bass, soft drums and a pentatonic melody
// that gets rewritten every few bars so it doesn't get stale while people wait.
import { save, store } from './util.js';

const BPM = 86;
const BEAT = 60 / BPM;
const STEP = BEAT / 4; // 16th notes
const SWING = 0.18;

const midi = (n) => 440 * Math.pow(2, (n - 69) / 12);

// Fmaj7 - Em7 - Dm7 - Cmaj9 voicings, plus the bass root of each
const CHORDS = [
  { notes: [53, 57, 60, 64], bass: 41 },
  { notes: [52, 55, 59, 62], bass: 40 },
  { notes: [50, 53, 57, 60], bass: 38 },
  { notes: [48, 52, 55, 59, 62], bass: 36 },
];
const SCALE = [60, 62, 64, 67, 69, 72, 74, 76];

let ctx = null;
let out = null;
let timer = 0;
let nextTime = 0;
let step = 0;
let melody = [];
let playing = false;
let off = store('musicOff', false);
let noise = null;

function setup() {
  if (ctx) return true;
  const C = window.AudioContext || window.webkitAudioContext;
  if (!C) return false;
  ctx = new C();
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 2400;
  out = ctx.createGain();
  out.gain.value = 0;
  out.connect(lp).connect(ctx.destination);
  noise = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
  const d = noise.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return true;
}

function note(freq, at, len, { type = 'triangle', vol = 0.05, attack = 0.02 } = {}) {
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, at);
  g.gain.setValueAtTime(0.0001, at);
  g.gain.linearRampToValueAtTime(vol, at + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, at + len);
  o.connect(g).connect(out);
  o.start(at);
  o.stop(at + len + 0.05);
}

function hit(at, { vol = 0.05, len = 0.05, freq = 7000, q = 0.8 } = {}) {
  const src = ctx.createBufferSource();
  src.buffer = noise;
  const f = ctx.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.value = freq;
  f.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(vol, at);
  g.gain.exponentialRampToValueAtTime(0.0001, at + len);
  src.connect(f).connect(g).connect(out);
  src.start(at);
  src.stop(at + len + 0.02);
}

function kick(at) {
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.frequency.setValueAtTime(110, at);
  o.frequency.exponentialRampToValueAtTime(42, at + 0.18);
  g.gain.setValueAtTime(0.22, at);
  g.gain.exponentialRampToValueAtTime(0.0001, at + 0.3);
  o.connect(g).connect(out);
  o.start(at);
  o.stop(at + 0.32);
}

// a new 4 bar phrase: mostly rests, some short notes, leaning on chord tones
function writeMelody() {
  melody = [];
  let last = 2 + Math.floor(Math.random() * 3);
  for (let i = 0; i < 64; i++) {
    const strong = i % 4 === 0;
    if (Math.random() < (strong ? 0.45 : 0.16)) {
      last = Math.max(0, Math.min(SCALE.length - 1, last + Math.round((Math.random() - 0.5) * 4)));
      melody[i] = SCALE[last];
    }
  }
}

function schedule(at, i) {
  const bar = Math.floor(i / 16) % 4;
  const s16 = i % 16;
  const chord = CHORDS[bar];
  if (i % 64 === 0 && Math.floor(i / 64) % 2 === 0) writeMelody();

  if (s16 === 0) chord.notes.forEach((n, k) => note(midi(n), at + k * 0.012, BEAT * 3.6, { vol: 0.022, attack: 0.08 }));
  if (s16 === 10) chord.notes.slice(1).forEach((n) => note(midi(n), at, BEAT * 1.2, { vol: 0.014, attack: 0.03 }));
  if (s16 === 0 || s16 === 6 || s16 === 8) note(midi(chord.bass), at, BEAT * 0.9, { type: 'sine', vol: 0.09, attack: 0.01 });
  if (s16 === 14) note(midi(chord.bass + 7), at, BEAT * 0.4, { type: 'sine', vol: 0.06, attack: 0.01 });

  if (s16 === 0 || s16 === 7) kick(at);
  if (s16 === 4 || s16 === 12) hit(at, { vol: 0.09, len: 0.16, freq: 1800, q: 0.6 });
  if (s16 % 2 === 0) hit(at, { vol: s16 % 4 === 0 ? 0.028 : 0.016 });

  const m = melody[i % 64];
  if (m) note(midi(m), at, STEP * 2.5, { type: 'sine', vol: 0.045, attack: 0.01 });
}

function tick() {
  while (nextTime < ctx.currentTime + 0.15) {
    const swing = step % 2 === 1 ? STEP * SWING : 0;
    schedule(nextTime + swing, step);
    nextTime += STEP;
    step++;
  }
}

function fade(to, secs) {
  const t = ctx.currentTime;
  out.gain.cancelScheduledValues(t);
  out.gain.setValueAtTime(out.gain.value, t);
  out.gain.linearRampToValueAtTime(to, t + secs);
}

export const music = {
  get off() { return off; },
  // safe to call over and over, only does anything when it isn't already in that state
  play() {
    playing = true;
    if (off || timer || !setup()) return;
    if (ctx.state === 'suspended') ctx.resume();
    nextTime = ctx.currentTime + 0.1;
    step = 0;
    timer = setInterval(tick, 40);
    fade(0.9, 1.5);
  },
  stop() {
    playing = false;
    if (!timer) return;
    clearInterval(timer);
    timer = 0;
    fade(0, 0.6);
  },
  toggle() {
    off = !off;
    save('musicOff', off);
    if (off) { const was = playing; this.stop(); playing = was; } else if (playing) this.play();
    return off;
  },
};

// browsers keep audio locked until someone interacts, so retry on the first tap if we were meant to be playing
addEventListener('pointerdown', () => { if (playing && !timer) music.play(); else if (ctx && ctx.state === 'suspended') ctx.resume(); });
