"use client";

import { X } from "lucide-react";
import { useEffect, useEffectEvent, useState } from "react";

import { useTimers } from "@/hooks/use-timers";
import { useWakeLock } from "@/hooks/use-wake-lock";
import { playChime, unlockChime } from "@/lib/chime";
import { cn } from "@/lib/utils";

const TICK_MS = 250;
const CHIME_EVERY_MS = 2000;
const CHIME_FOR_MS = 60_000;

function formatRemaining(ms: number) {
  const total = Math.max(0, Math.round(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = String(total % 60).padStart(2, "0");

  return hours === 0
    ? `${minutes}:${seconds}`
    : `${hours}:${String(minutes).padStart(2, "0")}:${seconds}`;
}

/** The running timers, at the bottom of every signed-in page. */
export function TimerBar() {
  const { timers } = useTimers();

  return timers.length === 0 ? null : <Timers />;
}

/** Mounted only while there is a timer, so a page without one never ticks. */
function Timers() {
  const { timers, addMinute, remove, markAlerted } = useTimers();
  const [now, setNow] = useState(() => Date.now());

  const running = timers.some((timer) => timer.endsAt > now);
  const chiming = timers.some(
    (timer) => timer.endsAt <= now && now < (timer.alertedAt ?? now) + CHIME_FOR_MS,
  );

  useWakeLock(running || chiming);

  const tick = useEffectEvent(() => {
    const at = Date.now();

    setNow(at);

    if (timers.some((timer) => timer.alertedAt === undefined && timer.endsAt <= at)) {
      markAlerted(at);
    }
  });

  useEffect(() => {
    const interval = setInterval(() => tick(), TICK_MS);

    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    if (!chiming) {
      return;
    }

    playChime();

    const interval = setInterval(playChime, CHIME_EVERY_MS);

    return () => clearInterval(interval);
  }, [chiming]);

  // The tap that started a timer unlocked sound, but a reload locks it again.
  useEffect(() => {
    document.addEventListener("pointerup", unlockChime);
    document.addEventListener("keydown", unlockChime);

    return () => {
      document.removeEventListener("pointerup", unlockChime);
      document.removeEventListener("keydown", unlockChime);
    };
  }, []);

  return (
    <section
      aria-label="Timers"
      // The shopping list fixes its total to the bottom of the screen, so the bar sits above it.
      className="border-border bg-background sticky bottom-0 z-10 max-h-[40dvh] overflow-y-auto border-y group-has-[main>footer]/app:bottom-14"
    >
      <ul className="divide-border mx-auto max-w-2xl divide-y">
        {timers
          .toSorted((a, b) => a.endsAt - b.endsAt)
          .map((timer) => {
            const done = timer.endsAt <= now;

            return (
              <li
                key={timer.id}
                className={cn(
                  "flex items-center gap-1 py-1.5 pr-1 pl-4",
                  done && "bg-accent text-accent-foreground",
                )}
              >
                <span className="min-w-0 flex-1 truncate">{timer.label}</span>

                {done ? (
                  <span role="alert" className="px-2 text-lg font-semibold">
                    <span className="sr-only">{timer.label} </span>
                    Done
                  </span>
                ) : (
                  <span className="px-2 font-mono text-lg font-semibold">
                    {formatRemaining(timer.endsAt - now)}
                  </span>
                )}

                <button
                  type="button"
                  aria-label={`Add 1 minute to ${timer.label}`}
                  onClick={() => addMinute(timer.id)}
                  className="focus-visible:ring-ring min-h-11 shrink-0 rounded-md px-2 text-sm font-medium focus-visible:ring-3 focus-visible:outline-none"
                >
                  +1 min
                </button>

                <button
                  type="button"
                  aria-label={`${done ? "Dismiss" : "Cancel"} ${timer.label}`}
                  onClick={() => remove(timer.id)}
                  className="focus-visible:ring-ring flex size-11 shrink-0 items-center justify-center rounded-md focus-visible:ring-3 focus-visible:outline-none"
                >
                  <X aria-hidden className="size-5" />
                </button>
              </li>
            );
          })}
      </ul>
    </section>
  );
}
