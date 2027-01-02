import { useEffect, useSyncExternalStore } from "react";

export type HomeView = "day" | "week";

const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365;
const CHANGED = "home-view-changed";

function subscribe(listener: () => void) {
  window.addEventListener(CHANGED, listener);

  return () => window.removeEventListener(CHANGED, listener);
}

function read(): HomeView {
  return /(?:^|; )home-view=day/.test(document.cookie) ? "day" : "week";
}

function write(view: HomeView) {
  document.cookie = `home-view=${view}; path=/; max-age=${ONE_YEAR_SECONDS}; samesite=lax`;
  window.dispatchEvent(new Event(CHANGED));
}

/**
 * The view this device last chose. A cookie rather than `localStorage`, so the server's first paint
 * is already the right one; `serverView` is what it painted.
 */
export function useHomeView(serverView: HomeView) {
  const view = useSyncExternalStore(subscribe, read, () => serverView);

  // Safari drops a cookie written by a script after seven days, so each visit starts that again.
  useEffect(() => write(read()), []);

  return [view, write] as const;
}
