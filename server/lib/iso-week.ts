import { addDays } from "./dates";

/**
 * ISO week ids, e.g. `2026-W36`.
 *
 * A plan is a week and is named for one, which matches the Monday-to-Sunday shape v1's plans
 * already use. ISO weeks are the only week numbering that agrees with that: weeks start on Monday
 * and week 1 is the one containing the first Thursday, so a year has 52 or 53 of them and January
 * 1st is often in the previous year's last week.
 */
const PATTERN = /^(\d{4})-W(\d{2})$/;

export interface IsoWeek {
  year: number;
  week: number;
}

/** Days in a UTC-safe form. Dates here are calendar days, never instants, so UTC avoids DST. */
function utc(year: number, month: number, day: number) {
  return new Date(Date.UTC(year, month - 1, day));
}

function isoWeekday(date: Date) {
  // getUTCDay is 0 for Sunday; ISO counts Monday as 1 and Sunday as 7.
  return date.getUTCDay() || 7;
}

/** How many ISO weeks a year has: 53 when it starts or ends on a Thursday. */
export function weeksInYear(year: number) {
  return [utc(year, 1, 1), utc(year, 12, 31)].some((day) => isoWeekday(day) === 4) ? 53 : 52;
}

export function parseIsoWeek(id: string): IsoWeek | undefined {
  const match = PATTERN.exec(id);

  if (!match) {
    return undefined;
  }

  const year = Number(match[1]);
  const week = Number(match[2]);

  // Rejected here rather than left to produce a silently wrong date range: `2026-W99` would
  // otherwise resolve to some week in 2027.
  if (week < 1 || week > weeksInYear(year)) {
    return undefined;
  }

  return { year, week };
}

/** The Monday of an ISO week. */
function weekStart({ year, week }: IsoWeek) {
  // Jan 4th is always in week 1, so the Monday of week 1 is found by stepping back from it.
  return utc(year, 1, 5 - isoWeekday(utc(year, 1, 4)) + (week - 1) * 7);
}

/** The seven dates of a week, as `YYYY-MM-DD`. */
export function weekDates(isoWeek: IsoWeek): string[] {
  const monday = weekStart(isoWeek).toISOString().slice(0, 10);

  return Array.from({ length: 7 }, (_, offset) => addDays(monday, offset));
}

/**
 * Whether a `YYYY-MM-DD` string is a real calendar date.
 *
 * `new Date("2026-02-30")` does not fail — it rolls over to March 2nd — so a caller's typo would
 * otherwise be reported against a week they never mentioned. Round-tripping catches that.
 */
export function isCalendarDate(date: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return false;
  }

  const parsed = new Date(`${date}T00:00:00Z`);

  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
}

/** The ISO week a date falls in — the inverse of `weekDates`. */
export function isoWeekFor(date: string): string {
  const thursday = new Date(`${date}T00:00:00Z`);

  // Step to the Thursday of this week: the year that Thursday falls in is the ISO week-year, which
  // is why late December can belong to week 1 of the next year.
  thursday.setUTCDate(thursday.getUTCDate() + 4 - isoWeekday(thursday));

  const year = thursday.getUTCFullYear();
  const elapsed = thursday.getTime() - weekStart({ year, week: 1 }).getTime();
  const week = Math.floor(elapsed / (7 * 24 * 60 * 60 * 1000)) + 1;

  return `${year}-W${String(week).padStart(2, "0")}`;
}

/** The ISO week `delta` weeks away, or `undefined` when `id` is not one. */
export function shiftIsoWeek(id: string, delta: number): string | undefined {
  const parsed = parseIsoWeek(id);

  return parsed && isoWeekFor(addDays(weekDates(parsed)[0], delta * 7));
}
