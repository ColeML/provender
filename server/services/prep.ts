import "server-only";

import { db as defaultDb, schema, type Queryable } from "@server/db";
import { MEAL_ORDER } from "@server/db/schema/plans";
import type { MealSlot, PlanRecipeRole } from "@server/services/plans";
import { and, eq } from "drizzle-orm";

/** One dish on a date that needs something started the night before. */
export interface DishPrep {
  slot: MealSlot;
  recipeId: string;
  title: string;
  /** The recipe's `prepAhead` list, as written: never empty here. */
  tasks: string[];
}

const ROLE_ORDER: readonly PlanRecipeRole[] = ["main", "side", "extra"];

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
      role: schema.planDayRecipes.role,
      position: schema.planDayRecipes.position,
      recipeId: schema.recipes.id,
      title: schema.recipes.title,
      tasks: schema.recipes.prepAhead,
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
        eq(schema.planDayRecipes.date, date),
      ),
    );

  // Sorted here rather than in SQL: Postgres orders `meal_slot` by when each value was created,
  // which is not the order meals are eaten.
  return rows
    .filter((row) => row.tasks.length > 0)
    .sort(
      (a, b) =>
        MEAL_ORDER.indexOf(a.slot) - MEAL_ORDER.indexOf(b.slot) ||
        ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role) ||
        a.position - b.position,
    )
    .map(({ slot, recipeId, title, tasks }) => ({ slot, recipeId, title, tasks }));
}
