import { type Database, db as defaultDb } from "@server/db";
import * as schema from "@server/db/schema";
import { MEAL_ORDER } from "@server/db/schema/plans";
import { isoWeekFor, parseIsoWeek, weekDates } from "@server/lib/iso-week";
import { currentOrLatestPlan, type MealSlot } from "@server/services/plans";
import { householdTimeZone, householdToday } from "@server/services/today";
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

function weekDatesFor(planId: string) {
  const week = parseIsoWeek(planId);

  return week === undefined ? [] : weekDates(week);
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
  const [timeZone, today] = await Promise.all([
    householdTimeZone(householdId, db),
    householdToday(householdId, db),
  ]);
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
  const [days, dishes, items] = await Promise.all([
    db
      .select({
        date: schema.planDays.date,
        mealSlot: schema.planDays.mealSlot,
        status: schema.planDays.status,
      })
      .from(schema.planDays)
      .where(and(eq(schema.planDays.householdId, householdId), eq(schema.planDays.planId, plan.id)))
      .orderBy(asc(schema.planDays.date)),
    db
      .select({
        date: schema.planDayRecipes.date,
        mealSlot: schema.planDayRecipes.mealSlot,
        recipeId: schema.planDayRecipes.recipeId,
        role: schema.planDayRecipes.role,
        position: schema.planDayRecipes.position,
        title: schema.recipes.title,
        imageUrl: schema.recipes.imageUrl,
        totalMin: schema.recipes.totalMin,
      })
      .from(schema.planDayRecipes)
      .innerJoin(
        schema.recipes,
        and(
          eq(schema.recipes.householdId, schema.planDayRecipes.householdId),
          eq(schema.recipes.id, schema.planDayRecipes.recipeId),
        ),
      )
      .where(
        and(
          eq(schema.planDayRecipes.householdId, householdId),
          eq(schema.recipes.householdId, householdId),
          eq(schema.planDayRecipes.planId, plan.id),
        ),
      ),
    db
      .select({
        purchased: schema.shoppingListItems.purchased,
        haveAlready: schema.shoppingListItems.haveAlready,
      })
      .from(schema.shoppingListItems)
      .where(
        and(
          eq(schema.shoppingListItems.householdId, householdId),
          eq(schema.shoppingListItems.planId, plan.id),
        ),
      ),
  ]);

  return {
    planId: plan.id,
    isCurrentWeek: plan.id === isoWeekFor(today),
    timeZone,
    dates: weekDatesFor(plan.id),
    days: [...days]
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
        const side = onDay.filter((dish) => dish.role === "side");
        const extras = onDay
          .filter((dish) => dish.role === "extra")
          .sort((a, b) => a.position - b.position);

        return {
          date: day.date,
          mealSlot: day.mealSlot,
          status: day.status,
          mainRecipeId: main?.recipeId ?? null,
          mainTitle: main?.title ?? null,
          mainImageUrl: main?.imageUrl ?? null,
          mainTotalMin: main?.totalMin ?? null,
          sides: [...side, ...extras].map(({ recipeId, title }) => ({ recipeId, title })),
        };
      }),
    recipeIds: [...new Set(dishes.map((row) => row.recipeId))],
    outstandingItems: items.filter((item) => !item.purchased && !item.haveAlready).length,
  };
}
