import { utc } from "@server/lib/dates";

const MONTH_DAY = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});

/**
 * `Oct 12–18`, or `Sep 28–Oct 4` when the week spans two months. A week outside `currentYear`
 * names its year, `Oct 18–24, 2027`, and one spanning two years names both.
 */
export function weekRange(dates: string[], currentYear: number) {
  const first = dates.at(0);
  const last = dates.at(-1);

  if (first === undefined || last === undefined) {
    return "";
  }

  const start = utc(first);
  const end = utc(last);
  const startYear = start.getUTCFullYear();
  const endYear = end.getUTCFullYear();
  const endLabel =
    start.getUTCMonth() === end.getUTCMonth() ? String(end.getUTCDate()) : MONTH_DAY.format(end);

  const startLabel =
    startYear === endYear ? MONTH_DAY.format(start) : `${MONTH_DAY.format(start)}, ${startYear}`;
  const endYearLabel = startYear === endYear && endYear === currentYear ? "" : `, ${endYear}`;

  return `${startLabel}–${endLabel}${endYearLabel}`;
}
