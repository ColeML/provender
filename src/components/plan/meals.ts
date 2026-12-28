import type { MealSlot } from "@server/services/plans";
import type { RecipeSummary } from "@server/services/recipes";
import type { WeekPlanDay } from "@server/services/week-plan";

export const SLOT_LABELS: Record<MealSlot, string> = {
  breakfast: "Breakfast",
  lunch: "Lunch",
  dinner: "Dinner",
};

const WEEKDAY = new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone: "UTC" });
const FULL_DATE = new Intl.DateTimeFormat("en-US", {
  month: "long",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

export function utc(date: string) {
  return new Date(`${date}T00:00:00Z`);
}

export function weekday(date: string) {
  return WEEKDAY.format(utc(date));
}

export function fullDate(date: string) {
  return FULL_DATE.format(utc(date));
}

export interface Dish {
  role: "Main" | "Side" | "Extra";
  recipe: RecipeSummary;
}

export function dishesOf({ main, side, extras }: WeekPlanDay) {
  return [
    { role: "Main", recipe: main },
    { role: "Side", recipe: side },
    ...extras.map((recipe) => ({ role: "Extra", recipe })),
  ].filter((dish): dish is Dish => dish.recipe !== null);
}
