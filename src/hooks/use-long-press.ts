"use client";

import { type MouseEvent, type PointerEvent, useEffect, useRef } from "react";

interface Options {
  delay?: number;
  tolerance?: number;
}

/**
 * A press held for `delay` ms calls `onLongPress`. A tap does nothing, but a click with `detail`
 * 0 (Enter, Space, or a screen reader's activate) does, so the action is never touch-only.
 */
export function useLongPress(
  onLongPress: () => void,
  { delay = 500, tolerance = 10 }: Options = {},
) {
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const origin = useRef({ x: 0, y: 0 });
  const touched = useRef(false);
  const latest = useRef(onLongPress);

  useEffect(() => {
    latest.current = onLongPress;
  });

  function cancel() {
    clearTimeout(timer.current);
  }

  useEffect(() => cancel, []);

  return {
    // iOS would otherwise select the text and raise its callout under a resting finger.
    className: "select-none [-webkit-touch-callout:none]",
    onPointerDown(event: PointerEvent) {
      if (event.button !== 0) {
        return;
      }

      cancel();
      touched.current = event.pointerType === "touch";
      origin.current = { x: event.clientX, y: event.clientY };
      timer.current = setTimeout(() => {
        // Chrome blocks vibrate and logs an error until the page has had a tap, and a touch
        // still held down does not count as one yet.
        if ("vibrate" in navigator && navigator.userActivation?.hasBeenActive) {
          navigator.vibrate(10);
        }

        latest.current();
      }, delay);
    },
    onPointerMove(event: PointerEvent) {
      const { x, y } = origin.current;

      if (Math.hypot(event.clientX - x, event.clientY - y) > tolerance) {
        cancel();
      }
    },
    onPointerUp: cancel,
    onPointerCancel: cancel,
    onPointerLeave: cancel,
    onClick(event: MouseEvent) {
      if (event.detail === 0) {
        onLongPress();
      }
    },
    onContextMenu(event: MouseEvent) {
      if (touched.current) {
        event.preventDefault();
      }
    },
  };
}
