"use client";

import { useEffect } from "react";

/**
 * Holds a screen wake lock while `active`, so a phone propped up mid-recipe does not sleep. The
 * browser drops the lock whenever the tab is hidden, so it is taken again on return.
 */
export function useWakeLock(active: boolean) {
  useEffect(() => {
    // Safari only shipped this in 16.4.
    if (!active || !("wakeLock" in navigator)) {
      return;
    }

    let lock: WakeLockSentinel | null = null;
    // A lock that arrives after teardown would otherwise keep the screen awake for the next view.
    let released = false;

    async function acquire() {
      try {
        const sentinel = await navigator.wakeLock.request("screen");

        if (released) {
          await sentinel.release();

          return;
        }

        lock = sentinel;
      } catch {
        // A denied or interrupted request is not worth surfacing: the page still works.
      }
    }

    function onVisibilityChange() {
      if (document.visibilityState === "visible") {
        void acquire();
      }
    }

    void acquire();
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      released = true;
      document.removeEventListener("visibilitychange", onVisibilityChange);
      void lock?.release();
    };
  }, [active]);
}
