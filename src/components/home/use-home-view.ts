import { useEffect, useSyncExternalStore } from "react";

import { HOME_VIEW_COOKIE, type HomeView, parseHomeView } from "./home-view";

const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365;

const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
}

function read() {
  const entry = document.cookie
    .split("; ")
    .find((cookie) => cookie.startsWith(`${HOME_VIEW_COOKIE}=`));

  return parseHomeView(entry?.slice(HOME_VIEW_COOKIE.length + 1));
}

function write(view: HomeView) {
  document.cookie = `${HOME_VIEW_COOKIE}=${view}; path=/; max-age=${ONE_YEAR_SECONDS}; samesite=lax`;
}

/**
 * The view this device last chose. A cookie rather than `localStorage`, so the server's first paint
 * is already the right one; `serverView` is what it painted.
 */
export function useHomeView(serverView: HomeView) {
  const view = useSyncExternalStore(subscribe, read, () => serverView);

  // Safari drops a cookie written by a script after seven days, so each visit starts that again.
  useEffect(() => write(read()), []);

  function setView(next: HomeView) {
    write(next);

    for (const listener of listeners) {
      listener();
    }
  }

  return [view, setView] as const;
}
