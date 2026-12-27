"use client";

import { useStoredText } from "./use-stored-flag";

export interface Timer {
  id: string;
  label: string;
  /** Epoch milliseconds, not a count of ticks: phones suspend a page in the background. */
  endsAt: number;
  /** When a page first noticed the end. Absent while the timer runs. */
  alertedAt?: number;
}

const MINUTE = 60_000;

/** The kitchen timers on this device, kept in `localStorage` so a reload does not lose one. */
export function useTimers() {
  const [stored, setStored] = useStoredText("timers");
  const timers: Timer[] = JSON.parse(stored ?? "[]");

  function save(next: Timer[]) {
    setStored(next.length === 0 ? null : JSON.stringify(next));
  }

  return {
    timers,

    /** Does nothing while the same timer runs. One that has finished starts over. */
    start({ id, label, seconds }: { id: string; label: string; seconds: number }) {
      if (timers.some((timer) => timer.id === id && timer.alertedAt === undefined)) {
        return;
      }

      save([
        ...timers.filter((timer) => timer.id !== id),
        { id, label, endsAt: Date.now() + seconds * 1000 },
      ]);
    },

    addMinute(id: string) {
      save(
        timers.map((timer) =>
          timer.id === id
            ? { id, label: timer.label, endsAt: Math.max(timer.endsAt, Date.now()) + MINUTE }
            : timer,
        ),
      );
    },

    remove(id: string) {
      save(timers.filter((timer) => timer.id !== id));
    },

    markAlerted(at: number) {
      save(
        timers.map((timer) =>
          timer.alertedAt === undefined && timer.endsAt <= at ? { ...timer, alertedAt: at } : timer,
        ),
      );
    },
  };
}
