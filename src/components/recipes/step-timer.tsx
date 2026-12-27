"use client";

import { useTimers } from "@/hooks/use-timers";
import { unlockChime } from "@/lib/chime";
import { splitTimes } from "@/lib/step-times";
import { cn } from "@/lib/utils";

interface Props {
  text: string;
  /** Unique to this stretch of text, so each time in it keeps its own timer. */
  id: string;
  label: string;
}

/** Step text whose times start a timer when tapped. */
export function StepTimers({ text, id, label }: Props) {
  const { timers, start } = useTimers();

  return splitTimes(text).map((part, index) => {
    if (typeof part === "string") {
      return part;
    }

    const timerId = `${id}:${index}:${part.seconds}`;
    const running = timers.some((timer) => timer.id === timerId && timer.alertedAt === undefined);

    return (
      <button
        key={timerId}
        type="button"
        aria-label={`${running ? "Timer running" : "Start timer"}: ${part.text}`}
        onClick={() => {
          unlockChime();
          start({ id: timerId, label, seconds: part.seconds });
        }}
        className={cn(
          // The ::after grows the tap target to 44px without spreading the lines of the step.
          "focus-visible:ring-ring relative rounded-md px-1.5 font-medium after:absolute after:-inset-x-1 after:-inset-y-2.5 focus-visible:ring-3 focus-visible:outline-none",
          running ? "bg-primary text-primary-foreground" : "bg-muted text-primary",
        )}
      >
        {part.text}
      </button>
    );
  });
}
