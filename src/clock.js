// The countdown. Every snapshot carries the time left, but network lag makes it wobble a little each time,
// so only take it when it's a new timer or we've drifted noticeably, otherwise the bar jitters.
import { useEffect, useLayoutEffect, useRef } from 'react';
import { sfx } from './sfx.js';

let deadline = 0;
let clockKey = '';
let current = null;
let lastSecond = -1;
const frames = new Set();

export function syncClock(s) {
  current = s;
  if (!s || s.endsIn == null) { deadline = 0; clockKey = ''; return; }
  const key = [s.phase, s.round, s.vote ? s.vote.idx : '', s.duration].join(':');
  const fresh = performance.now() + s.endsIn;
  if (key !== clockKey || !deadline || Math.abs(fresh - deadline) > 400) deadline = fresh;
  clockKey = key;
}

export function now() {
  if (!current || !deadline) return null;
  const left = Math.max(0, deadline - performance.now());
  const secs = Math.ceil(left / 1000);
  return {
    left,
    secs,
    frac: current.duration ? left / current.duration : 0,
    hurry: secs <= 10 && current.phase === 'make',
  };
}

// runs every frame so the bar and ring move smoothly instead of in 100ms steps
(function frame() {
  requestAnimationFrame(frame);
  const t = now();
  if (!t) return;
  if (t.secs !== lastSecond) {
    lastSecond = t.secs;
    if (t.secs > 0 && t.secs <= 5 && current.phase === 'make' && !current.make?.done) sfx.tick();
    if (t.secs > 0 && t.secs <= 3 && current.phase === 'vote') sfx.tick();
  }
  for (const f of frames) f(t);
})();

// The timers write straight to the DOM through refs. Re-rendering a whole screen 60 times a second
// for one number would be silly.
export function useFrame(fn, paintNow = false) {
  const latest = useRef(fn);
  useLayoutEffect(() => {
    latest.current = fn;
    if (paintNow) { const t = now(); if (t) fn(t); }
  });
  useEffect(() => {
    const f = (t) => latest.current(t);
    frames.add(f);
    return () => { frames.delete(f); };
  }, []);
}
