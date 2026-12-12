// toasts at the top and the big title card between phases
import { box } from './store.js';

let n = 0;

export const toasts = box([]);

export function toast(text, kind = '') {
  const id = ++n;
  toasts.set((list) => [...list, { id, text, kind, out: false }]);
  setTimeout(() => toasts.set((list) => list.map((t) => (t.id === id ? { ...t, out: true } : t))), 3400);
  setTimeout(() => toasts.set((list) => list.filter((t) => t.id !== id)), 3800);
}

export const splashes = box(null);

export function splash(title, sub) {
  const id = ++n;
  splashes.set({ id, title, sub, out: false });
  setTimeout(() => splashes.set((s) => (s && s.id === id ? { ...s, out: true } : s)), 1500);
  setTimeout(() => splashes.set((s) => (s && s.id === id ? null : s)), 1900);
}
