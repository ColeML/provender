import "server-only";

import { db as defaultDb, schema, type Queryable } from "@server/db";
import { MEAL_ORDER } from "@server/db/schema/plans";
import { dishRecipe, type MealSlot } from "@server/services/plans";
import { and, asc, eq } from "drizzle-orm";

/** One dish on a date that needs something started the night before. */
export interface DishPrep {
  slot: MealSlot;
  recipeId: string;
  title: string;
  /** The recipe's `prepAhead` list, as written: never empty here. */
  tasks: string[];
}

/**
 * What has to be started ahead for the dishes planned on `date`: every slot, and every main, side
 * and extra in it.
 *
 * Only dishes with prep are listed, so an empty list means there is nothing to do tonight, whether
 * the date is unplanned or nothing on it needs prep. Ordered as the day reads: by `MEAL_ORDER`,
 * then main, side and extras in their order.
 *
 * Read by date alone, not through the week's plan, so a date in a week nobody planned is simply
 * empty. The home page's Tonight card and the evening push both read it.
 */
export async function getPrepFor(
  householdId: string,
  date: string,
  db: Queryable = defaultDb,
): Promise<DishPrep[]> {
  const rows = await db
    .select({
      slot: schema.planDayRecipes.mealSlot,
      recipeId: schema.recipes.id,
      title: schema.recipes.title,
      tasks: schema.recipes.prepAhead,
    })
    .from(schema.planDayRecipes)
    .innerJoin(schema.recipes, dishRecipe)
    .where(
      and(eq(schema.planDayRecipes.householdId, householdId), eq(schema.planDayRecipes.date, date)),
    )
    // Postgres orders an enum by when each value was created. That is main, side, extra for `role`,
    // but not the order meals are eaten for `meal_slot`, so slots are sorted below.
    .orderBy(asc(schema.planDayRecipes.role), asc(schema.planDayRecipes.position));

  return rows
    .filter((row) => row.tasks.length > 0)
    .sort((a, b) => MEAL_ORDER.indexOf(a.slot) - MEAL_ORDER.indexOf(b.slot));
}
