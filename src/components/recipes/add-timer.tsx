"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { FIELD } from "@/components/ui/field";
import { useTimers } from "@/hooks/use-timers";
import { unlockChime } from "@/lib/chime";

/** Opened by a tap on "Add timer", so the keyboard is what the tap asked for. */
function focusOnOpen(input: HTMLInputElement | null) {
  input?.focus();
}

/** A timer set by hand, for a wait the steps do not name. */
export function AddTimer() {
  const { start } = useTimers();
  const [open, setOpen] = useState(false);

  function submit(form: FormData) {
    unlockChime();
    start({
      id: `manual-${Date.now()}`,
      label: String(form.get("name")).trim() || "Timer",
      seconds: Number(form.get("minutes")) * 60,
    });
    setOpen(false);
  }

  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="focus-visible:ring-ring text-primary min-h-11 rounded-lg px-2 text-sm font-medium focus-visible:ring-3 focus-visible:outline-none"
      >
        Add timer
      </button>

      {open ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            submit(new FormData(event.currentTarget));
          }}
          className="flex w-full items-end gap-2 pb-2"
        >
          <label className="text-muted-foreground flex w-20 flex-col gap-1 text-sm">
            Minutes
            <input
              name="minutes"
              type="number"
              inputMode="numeric"
              min={1}
              max={1440}
              required
              ref={focusOnOpen}
              className={`${FIELD} text-foreground w-full`}
            />
          </label>

          <label className="text-muted-foreground flex min-w-0 flex-1 flex-col gap-1 text-sm">
            Name (optional)
            <input name="name" className={`${FIELD} text-foreground w-full`} />
          </label>

          <Button type="submit" className="h-11">
            Start
          </Button>
        </form>
      ) : null}
    </>
  );
}
