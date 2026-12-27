const MONTH_DAY = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});

function utcDate(date: string) {
  return new Date(`${date}T00:00:00Z`);
}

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

  const start = utcDate(first);
  const end = utcDate(last);
  const startYear = start.getUTCFullYear();
  const endYear = end.getUTCFullYear();
  const endLabel =
    start.getUTCMonth() === end.getUTCMonth() ? String(end.getUTCDate()) : MONTH_DAY.format(end);

  if (startYear !== endYear) {
    return `${MONTH_DAY.format(start)}, ${startYear}–${endLabel}, ${endYear}`;
  }

  if (startYear !== currentYear) {
    return `${MONTH_DAY.format(start)}–${endLabel}, ${endYear}`;
  }

  return `${MONTH_DAY.format(start)}–${endLabel}`;
}
