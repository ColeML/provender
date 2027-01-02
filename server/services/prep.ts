import "server-only";

import { db as defaultDb, schema, type Queryable } from "@server/db";
import { MEAL_ORDER } from "@server/db/schema/plans";
import { dishRecipe, type MealSlot } from "@server/services/plans";
import { and, asc, eq, inArray } from "drizzle-orm";

/** One dish on a date that needs something started the night before. */
export interface DishPrep {
  slot: MealSlot;
  recipeId: string;
  title: string;
  /** The recipe's `prepAhead` list, as written: never empty here. */
  tasks: string[];
}

/**
 * What has to be started ahead for the dishes planned on each of `dates`: every slot, and every
 * main, side and extra in it.
 *
 * Only dishes with prep are listed, and a date with none is left out, whether it is unplanned or
 * nothing on it needs prep. Each date is ordered as the day reads: by `MEAL_ORDER`, then main, side
 * and extras in their order.
 *
 * Read by date alone, not through the week's plan, so a date in a week nobody planned is simply
 * missing.
 */
export async function getPrepByDate(
  householdId: string,
  dates: string[],
  db: Queryable = defaultDb,
): Promise<Record<string, DishPrep[]>> {
  const rows = await db
    .select({
      date: schema.planDayRecipes.date,
      slot: schema.planDayRecipes.mealSlot,
      recipeId: schema.recipes.id,
      title: schema.recipes.title,
      tasks: schema.recipes.prepAhead,
    })
    .from(schema.planDayRecipes)
    .innerJoin(schema.recipes, dishRecipe)
    .where(
      and(
        eq(schema.planDayRecipes.householdId, householdId),
        inArray(schema.planDayRecipes.date, dates),
      ),
    )
    // Postgres orders an enum by when each value was created. That is main, side, extra for `role`,
    // but not the order meals are eaten for `meal_slot`, so slots are sorted below.
    .orderBy(asc(schema.planDayRecipes.role), asc(schema.planDayRecipes.position));

  const prep: Record<string, DishPrep[]> = {};

  for (const { date, ...dish } of rows
    .filter((row) => row.tasks.length > 0)
    .sort((a, b) => MEAL_ORDER.indexOf(a.slot) - MEAL_ORDER.indexOf(b.slot))) {
    (prep[date] ??= []).push(dish);
  }

  return prep;
}

/** `getPrepByDate` for one date: empty when there is nothing to do the night before. */
export async function getPrepFor(
  householdId: string,
  date: string,
  db: Queryable = defaultDb,
): Promise<DishPrep[]> {
  return (await getPrepByDate(householdId, [date], db))[date] ?? [];
}
