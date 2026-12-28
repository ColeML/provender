import "server-only";

import { type Database, db as defaultDb } from "@server/db";
import { isoWeekFor, weekDates } from "@server/lib/iso-week";
import { MEAL_ORDER } from "@server/db/schema/plans";
import {
  getPlan,
  requireIsoWeek,
  type MealSlot,
  type PlanDayWithRecipes,
} from "@server/services/plans";
import { recipesByIds, type RecipeSummary } from "@server/services/recipes";

export interface WeekPlanDay {
  date: string;
  mealSlot: MealSlot;
  /** False for a day with no row at all, which is how an unplanned day is stored. */
  planned: boolean;
  servings: number | null;
  status: string;
  notes: string | null;
  main: RecipeSummary | null;
  side: RecipeSummary | null;
  extras: RecipeSummary[];
}

export interface WeekPlan {
  planId: string;
  budgetTarget: number | null;
  /** Every date in the ISO week, planned or not, so the page always has seven rows. */
  days: WeekPlanDay[];
  /** Summed from the recipes on the week, so it moves as days are swapped. */
  estimatedCost: number;
}

/** Resolve each day's recipe ids to summaries. */
async function withRecipes(householdId: string, days: PlanDayWithRecipes[], db: Database) {
  const recipes = await recipesByIds(
    householdId,
    days.flatMap((day) => [day.main, day.side, ...day.extras]).filter((id) => id !== null),
    db,
  );
  const find = (id: string | null) => (id === null ? null : (recipes.get(id) ?? null));

  return days.map((day): WeekPlanDay => ({
    date: day.date,
    mealSlot: day.mealSlot,
    planned: true,
    servings: day.servings,
    status: day.status,
    notes: day.notes,
    main: find(day.main),
    side: find(day.side),
    extras: day.extras.map(find).filter((recipe) => recipe !== null),
  }));
}

/**
 * Every meal planned on one date, in the order they are eaten.
 *
 * Separate from `weekPlan`, which is dinners only because its page has one row per date. A day
 * screen has room for all of them, and dropping a planned lunch there would lose it silently.
 */
export async function daySlots(householdId: string, date: string, db: Database = defaultDb) {
  const { days } = await getPlan(householdId, isoWeekFor(date), db);
  const slots = await withRecipes(
    householdId,
    days.filter((day) => day.date === date),
    db,
  );

  return slots.sort((a, b) => MEAL_ORDER.indexOf(a.mealSlot) - MEAL_ORDER.indexOf(b.mealSlot));
}

/**
 * The week as the planning page needs it: seven dates, each with its recipes named and priced.
 *
 * Built on `getPlan` rather than querying alongside it, so there is one definition of what a plan
 * day contains.
 */
export async function weekPlan(
  householdId: string,
  planId: string,
  db: Database = defaultDb,
): Promise<WeekPlan> {
  const dates = weekDates(requireIsoWeek(planId));
  const { plan, days } = await getPlan(householdId, planId, db);

  // Dinners only. The page has one row per date, and lunches are leftovers here — a lunch
  // would silently claim a row that belongs to that day's dinner.
  const dinners = await withRecipes(
    householdId,
    days.filter((day) => day.mealSlot === "dinner"),
    db,
  );

  const planDays = dates.map(
    (date): WeekPlanDay =>
      dinners.find((day) => day.date === date) ?? {
        date,
        mealSlot: "dinner",
        planned: false,
        servings: null,
        status: "unplanned",
        notes: null,
        main: null,
        side: null,
        extras: [],
      },
  );

  return {
    planId,
    budgetTarget: plan.budgetTarget === null ? null : Number(plan.budgetTarget),
    days: planDays,
    estimatedCost: planDays
      .flatMap((day) => [day.main, day.side, ...day.extras])
      .reduce((total, recipe) => total + (recipe?.costEstimate ?? 0), 0),
  };
}
