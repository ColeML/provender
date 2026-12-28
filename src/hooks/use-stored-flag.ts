"use client";

import { useSyncExternalStore } from "react";

const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  // The storage event reaches every tab but the one that wrote, which `set` notifies itself.
  window.addEventListener("storage", listener);

  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

/**
 * A string kept in `localStorage` and synced across tabs, or null when none is. Passing null
 * forgets it. The server cannot know it, so the first paint renders null and the client corrects it.
 */
export function useStoredText(key: string) {
  const value = useSyncExternalStore(
    subscribe,
    // `window.`, because Node's own `localStorage` global shadows jsdom's in tests.
    () => window.localStorage.getItem(key),
    () => null,
  );

  function set(next: string | null) {
    if (next === null) {
      window.localStorage.removeItem(key);
    } else {
      window.localStorage.setItem(key, next);
    }

    for (const listener of listeners) {
      listener();
    }
  }

  return [value, set] as const;
}

/** A boolean kept in `localStorage`, false until set. */
export function useStoredFlag(key: string) {
  const [value, setValue] = useStoredText(key);

  return [value === "true", (next: boolean) => setValue(String(next))] as const;
}
