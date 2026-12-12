import { useSyncExternalStore } from 'react';

// A value the game code writes to and components subscribe to. The room, toasts and the splash all
// live outside React (the network doesn't care about renders), this is how the screens hear about them.
export function box(initial) {
  let value = initial;
  const subs = new Set();
  return {
    get: () => value,
    set(next) {
      value = typeof next === 'function' ? next(value) : next;
      subs.forEach((f) => f());
    },
    subscribe(f) {
      subs.add(f);
      return () => subs.delete(f);
    },
  };
}

export const useBox = (b) => useSyncExternalStore(b.subscribe, b.get);
