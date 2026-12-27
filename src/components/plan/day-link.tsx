import Link from "next/link";

import { cn } from "@/lib/utils";

const WEEKDAY = new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone: "UTC" });
const SHORT_WEEKDAY = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "UTC" });
const DATE = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

function utc(date: string) {
  return new Date(`${date}T00:00:00Z`);
}

export function dayName(date: string) {
  return `${WEEKDAY.format(utc(date))}, ${DATE.format(utc(date))}`;
}

/** The date beside a day's meals, linking to that day. Today's is the one filled block. */
export function DayLink({ date, isToday }: { date: string; isToday: boolean }) {
  return (
    <h2 className="shrink-0">
      <Link
        href={`/plan/${date}`}
        aria-label={dayName(date)}
        className={cn(
          "focus-visible:ring-ring flex h-14 w-12 flex-col items-center justify-center rounded-sm focus-visible:ring-3 focus-visible:outline-none",
          isToday ? "bg-primary text-primary-foreground" : "hover:bg-muted",
        )}
      >
        <span className="text-xs">{SHORT_WEEKDAY.format(utc(date))}</span>
        <span className="text-xl leading-6 font-semibold tabular-nums">
          {utc(date).getUTCDate()}
        </span>
      </Link>
    </h2>
  );
}
