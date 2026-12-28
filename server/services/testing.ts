import { addDays } from "@server/lib/dates";

/** The UTC date `days` ago, so tests do not depend on the calendar. */
export function daysAgo(days: number) {
  return addDays(new Date().toISOString().slice(0, 10), -days);
}
