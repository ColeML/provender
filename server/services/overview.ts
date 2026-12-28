import { type Database, db as defaultDb } from "@server/db";
import * as schema from "@server/db/schema";
import { MEAL_ORDER } from "@server/db/schema/plans";
import { dateIn } from "@server/lib/dates";
import { isoWeekFor, weekDates } from "@server/lib/iso-week";
import {
  currentOrLatestPlan,
  dishRecipe,
  requireIsoWeek,
  type MealSlot,
} from "@server/services/plans";
import { householdTimeZone } from "@server/services/today";
import { and, asc, eq } from "drizzle-orm";

export interface OverviewDay {
  date: string;
  mealSlot: MealSlot;
  status: string;
  mainRecipeId: string | null;
  mainTitle: string | null;
  mainImageUrl: string | null;
  mainTotalMin: number | null;
  /** The side, then the extras in their order. */
  sides: { recipeId: string; title: string }[];
}

export interface WeekOverview {
  planId: string | null;
  /** False when the plan shown is an earlier week, so the screen can say which week it is. */
  isCurrentWeek: boolean;
  /** The household's IANA zone, so the screen can tell which date is today wherever it runs. */
  timeZone: string;
  /** The plan week's seven dates, Monday first, so the screen can show the days nothing is planned. */
  dates: string[];
  days: OverviewDay[];
  /** Every recipe the week links to, sides and extras included, so the home page can save them offline. */
  recipeIds: string[];
  /** Items still to buy: not ticked, and not flagged as already owned. */
  outstandingItems: number;
}

/**
 * What the home screen shows: the week's days and how much shopping is left.
 *
 * One function rather than three calls from the page, because "this week" is a single question
 * whose answer spans plans, recipes and the shopping list.
 */
export async function weekOverview(
  householdId: string,
  db: Database = defaultDb,
): Promise<WeekOverview> {
  const timeZone = await householdTimeZone(householdId, db);
  const today = dateIn(timeZone, new Date());
  const plan = await currentOrLatestPlan(householdId, db, today);

  if (!plan) {
    return {
      planId: null,
      isCurrentWeek: false,
      timeZone,
      dates: [],
      days: [],
      recipeIds: [],
      outstandingItems: 0,
    };
  }

  // Days come from `plan_days`, not from the recipe rows: a main is optional, so a potluck day
  // has a day row and no main, and sourcing from the recipes would drop it from a planned week.
  const [days, dishes, outstandingItems] = await Promise.all([
    db
      .select({
        date: schema.planDays.date,
        mealSlot: schema.planDays.mealSlot,
        status: schema.planDays.status,
      })
      .from(schema.planDays)
      .where(
        and(eq(schema.planDays.householdId, householdId), eq(schema.planDays.planId, plan.id)),
      ),
    db
      .select({
        date: schema.planDayRecipes.date,
        mealSlot: schema.planDayRecipes.mealSlot,
        recipeId: schema.planDayRecipes.recipeId,
        role: schema.planDayRecipes.role,
        title: schema.recipes.title,
        imageUrl: schema.recipes.imageUrl,
        totalMin: schema.recipes.totalMin,
      })
      .from(schema.planDayRecipes)
      .innerJoin(schema.recipes, dishRecipe)
      .where(
        and(
          eq(schema.planDayRecipes.householdId, householdId),
          eq(schema.planDayRecipes.planId, plan.id),
        ),
      )
      // Postgres orders `role` as its enum was created: main, side, extra.
      .orderBy(asc(schema.planDayRecipes.role), asc(schema.planDayRecipes.position)),
    db.$count(
      schema.shoppingListItems,
      and(
        eq(schema.shoppingListItems.householdId, householdId),
        eq(schema.shoppingListItems.planId, plan.id),
        eq(schema.shoppingListItems.purchased, false),
        eq(schema.shoppingListItems.haveAlready, false),
      ),
    ),
  ]);

  return {
    planId: plan.id,
    isCurrentWeek: plan.id === isoWeekFor(today),
    timeZone,
    dates: weekDates(requireIsoWeek(plan.id)),
    days: days
      .sort(
        (a, b) =>
          a.date.localeCompare(b.date) ||
          MEAL_ORDER.indexOf(a.mealSlot) - MEAL_ORDER.indexOf(b.mealSlot),
      )
      .map((day) => {
        // Matched on both, because the slot is half the day key: a date can carry a dinner and a
        // lunch.
        const onDay = dishes.filter(
          (dish) => dish.date === day.date && dish.mealSlot === day.mealSlot,
        );
        const main = onDay.find((dish) => dish.role === "main");

        return {
          ...day,
          mainRecipeId: main?.recipeId ?? null,
          mainTitle: main?.title ?? null,
          mainImageUrl: main?.imageUrl ?? null,
          mainTotalMin: main?.totalMin ?? null,
          sides: onDay
            .filter((dish) => dish.role !== "main")
            .map(({ recipeId, title }) => ({ recipeId, title })),
        };
      }),
    recipeIds: [...new Set(dishes.map((row) => row.recipeId))],
    outstandingItems,
  };
}
