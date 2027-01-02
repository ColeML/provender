"use client";

import { addDays, dateIn, utc } from "@server/lib/dates";
import { isoWeekFor } from "@server/lib/iso-week";
import type { WeekOverview } from "@server/services/overview";
import type { DishPrep } from "@server/services/prep";
import Link from "next/link";
import { useState, useSyncExternalStore } from "react";

import { weekday } from "@/components/plan/meals";
import { cn } from "@/lib/utils";
import { weekRange } from "@/lib/week-range";

import type { HomeView } from "./home-view";
import { TonightCard } from "./tonight-card";
import { useHomeView } from "./use-home-view";
import { WeekDays } from "./week-days";

const DAY = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

const formatDay = (date: string) => DAY.format(utc(date));

const CONTROL =
  "focus-visible:ring-ring inline-flex min-h-11 min-w-11 items-center justify-center rounded-sm focus-visible:ring-3 focus-visible:outline-none";

/** An installed app reopened the next morning resumes the page it had, without loading it again. */
function subscribeToReopening(listener: () => void) {
  document.addEventListener("visibilitychange", listener);

  return () => document.removeEventListener("visibilitychange", listener);
}

/**
 * Today in the household's zone, read from the browser's clock. The browser rather than the
 * server, so a copy of the page saved for offline use still shows the right day tomorrow.
 * `serverToday` is for the first paint, which has to match the server's HTML.
 */
function useToday(timeZone: string, serverToday: string) {
  return useSyncExternalStore(
    subscribeToReopening,
    () => dateIn(timeZone, new Date()),
    () => serverToday,
  );
}

const VIEWS = [
  { value: "day", label: "Day" },
  { value: "week", label: "Week" },
] as const;

function ViewSwitch({ view, onChange }: { view: HomeView; onChange: (view: HomeView) => void }) {
  return (
    <fieldset aria-label="View" className="flex gap-1">
      {VIEWS.map(({ value, label }) => (
        <button
          key={value}
          type="button"
          aria-pressed={view === value}
          onClick={() => onChange(value)}
          className={cn(
            CONTROL,
            "px-3 text-sm",
            view === value
              ? "bg-muted font-semibold"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          {label}
        </button>
      ))}
    </fieldset>
  );
}

function DayStepper({
  dates,
  date,
  onChange,
}: {
  dates: string[];
  date: string;
  onChange: (date: string) => void;
}) {
  const steps = [
    { label: "Previous day", arrow: "←", to: addDays(date, -1) },
    { label: "Next day", arrow: "→", to: addDays(date, 1) },
  ];

  // `aria-disabled` rather than `disabled`, which would drop keyboard focus at either end.
  return (
    <div className="flex">
      {steps.map(({ label, arrow, to }) => (
        <button
          key={label}
          type="button"
          aria-label={label}
          aria-disabled={!dates.includes(to)}
          onClick={() => dates.includes(to) && onChange(to)}
          className={cn(CONTROL, "aria-disabled:opacity-40")}
        >
          <span aria-hidden>{arrow}</span>
        </button>
      ))}
    </div>
  );
}

function ItemsToBuy({ count }: { count: number }) {
  if (count === 0) {
    return " · nothing left to buy";
  }

  return (
    <>
      {" · "}
      <Link href="/shop" className="text-foreground underline">
        {count === 1 ? "1 item to buy" : `${count} items to buy`}
      </Link>
    </>
  );
}

interface Props {
  overview: WeekOverview;
  /** Prep by the date it is for, so the night before `2026-09-08` reads that key. */
  prep: Record<string, DishPrep[]>;
  serverToday: string;
  serverView: HomeView;
}

/** The week at a glance, or one day of it. Both read the same data, so switching works offline. */
export function HomeScreen({ overview, prep, serverToday, serverView }: Props) {
  const { planId, timeZone, dates, days, outstandingItems } = overview;
  const today = useToday(timeZone, serverToday);
  const [view, setView] = useHomeView(serverView);
  /** The day stepped to, or null to follow today. */
  const [picked, setPicked] = useState<string | null>(null);

  const isDay = planId !== null && view === "day";
  const shown = isDay && picked !== null ? picked : today;
  const nextDay = addDays(shown, 1);
  const nightBefore = prep[nextDay] ? (
    <TonightCard
      heading={
        shown === today
          ? "Tonight, for tomorrow"
          : `${weekday(shown)} night, for ${weekday(nextDay)}`
      }
      prep={prep[nextDay]}
    />
  ) : null;

  if (planId === null) {
    return (
      <>
        <h1 className="font-display text-2xl font-semibold">This week</h1>
        <p className="text-muted-foreground mt-2 text-sm">
          No week is planned yet.{" "}
          <Link href="/plan" className="text-foreground underline">
            Plan one
          </Link>
          .
        </p>

        {nightBefore}
      </>
    );
  }

  const inWeek = dates.includes(shown);

  function changeView(next: HomeView) {
    setPicked(null);
    setView(next);
  }

  return (
    <>
      <div className="flex items-center justify-between gap-3">
        <h1 className="font-display text-2xl font-semibold">
          {isDay ? weekday(shown) : "This week"}
        </h1>
        <ViewSwitch view={view} onChange={changeView} />
      </div>

      <div className="flex min-h-11 items-center justify-between gap-3">
        <p className="text-muted-foreground text-sm">
          {isDay ? (
            formatDay(shown)
          ) : (
            <>
              {formatDay(dates[0])} – {formatDay(dates[6])}
              {dates.includes(today) ? null : " — the most recent week planned"}
            </>
          )}
          <ItemsToBuy count={outstandingItems} />
        </p>
        {isDay && inWeek ? (
          <DayStepper
            dates={dates}
            date={shown}
            onChange={(date) => setPicked(date === today ? null : date)}
          />
        ) : null}
      </div>

      {nightBefore}

      {isDay && !inWeek ? (
        <p className="mt-6 text-base">
          Today isn’t in the planned week ({weekRange(dates, Number(today.slice(0, 4)))}).{" "}
          <Link href={`/plan?week=${isoWeekFor(today)}`} className="underline">
            Plan this week
          </Link>
          .
        </p>
      ) : (
        <WeekDays dates={isDay ? [shown] : dates} days={days} today={today} />
      )}
    </>
  );
}
