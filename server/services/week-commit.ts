import "server-only";

import { db as defaultDb, schema, type Database, type Queryable } from "@server/db";
import { and, eq, inArray, ne } from "drizzle-orm";

import { historyId, recordMeal, scheduledBy } from "./history";
import {
  firstDuplicate,
  prepareDay,
  upsertPlan,
  writePlanDay,
  type MealSlot,
  type Plan,
  type PlanDayInput,
  type PlanDayWithRecipes,
  type PreparedDay,
} from "./plans";
import {
  assertConsistentScaling,
  assertContiguousGroups,
  assertStepLinks,
  insertRecipe,
  type IngredientInput,
  type RecipeInput,
} from "./recipes";

/**
 * Write an approved week in one transaction.
 *
 * `householdId` is the required first parameter on every exported function — see the note in
 * `server/services/recipes.ts`.
 *
 * The schema forces the write order: a day needs its plan and its recipes, and a history entry
 * needs its day.
 */

interface CommitRecipeInput extends RecipeInput {
  recipeId: string;
  ingredients?: IngredientInput[];
}

interface CommitDayInput extends PlanDayInput {
  date: string;
  mealSlot?: MealSlot;
}

export interface WeekCommitInput {
  budgetTarget?: number | null;
  recipes?: CommitRecipeInput[];
  days: CommitDayInput[];
  /** Permits overwriting days already in the plan. Absent means refuse. */
  replaceExistingDays?: boolean;
  /** Runs the whole commit, then rolls it back (AIP-163). */
  validateOnly?: boolean;
}

export interface WeekCommitResult {
  plan: Plan;
  createdRecipeIds: string[];
  days: PlanDayWithRecipes[];
  historyEntryIds: string[];
}

export class DuplicateCommitDayError extends Error {
  constructor(
    readonly date: string,
    readonly mealSlot: MealSlot,
  ) {
    super(`${date} appears more than once as a ${mealSlot}; a date holds one meal per slot`);
  }
}

export class DuplicateCommitRecipeError extends Error {
  constructor(readonly recipeId: string) {
    super(`${recipeId} appears more than once in recipes`);
  }
}

export class UnknownRecipeError extends Error {
  constructor(readonly recipeIds: string[]) {
    super(
      `No saved or committed recipe named ${recipeIds.join(", ")}; ` +
        "a day can only name a recipe that exists or that this commit creates",
    );
  }
}

export class DaysAlreadyPlannedError extends Error {
  constructor(readonly dates: string[]) {
    super(
      `Already planned: ${dates.join(", ")}. ` +
        "Pass replaceExistingDays to overwrite, which discards whatever is on those days.",
    );
  }
}

export class UnreferencedRecipeError extends Error {
  constructor(readonly recipeIds: string[]) {
    super(
      `${recipeIds.join(", ")} named in recipes but no day's main, side or extras references ` +
        "it; a commit only creates a recipe some day in the payload actually uses",
    );
  }
}

/** How many of the day's meals a side or extra may cover before it is a batch for a crowd. */
const SIDE_SERVINGS_LIMIT = 3;

export class OversizedSideError extends Error {
  constructor(
    readonly recipeId: string,
    readonly baseServings: number,
    readonly date: string,
    readonly servings: number,
  ) {
    super(
      `${recipeId} is stored at ${baseServings} servings, but ${date} serves ${servings}; ` +
        `a side or extra at ${SIDE_SERVINGS_LIMIT}x the day's servings or more is a batch for a ` +
        "crowd. Rescale it to one batch for this meal, or pick a different dish.",
    );
  }
}

/** Thrown inside the transaction to roll back a commit that succeeded. */
class ValidatedOnly extends Error {
  constructor(readonly result: WeekCommitResult) {
    super("Validated only; nothing was written");
  }
}

function slotKey(day: { date: string; mealSlot: MealSlot }) {
  return `${day.date}-${day.mealSlot}`;
}

function referencedRecipeIds(days: PreparedDay[]) {
  const ids = days.flatMap((day) => day.rows.map((row) => row.recipeId));

  return [...new Set(ids)].filter((id) => id !== "");
}

function assertRecipesReferenced(recipes: CommitRecipeInput[], days: PreparedDay[]) {
  const referenced = referencedRecipeIds(days);
  const orphaned = recipes
    .map((recipe) => recipe.recipeId)
    .filter((recipeId) => !referenced.includes(recipeId));

  if (orphaned.length > 0) {
    throw new UnreferencedRecipeError(orphaned);
  }
}

type Dish = Pick<RecipeInput, "title" | "baseServings">;

/** Every recipe the days name, from this commit or the library. */
async function resolveDishes(
  householdId: string,
  committed: CommitRecipeInput[],
  days: PreparedDay[],
  db: Queryable,
) {
  const dishes = new Map<string, Dish>(committed.map((recipe) => [recipe.recipeId, recipe]));
  const wanted = referencedRecipeIds(days).filter((id) => !dishes.has(id));

  if (wanted.length === 0) {
    return dishes;
  }

  const found = await db
    .select({
      id: schema.recipes.id,
      title: schema.recipes.title,
      baseServings: schema.recipes.baseServings,
    })
    .from(schema.recipes)
    .where(and(eq(schema.recipes.householdId, householdId), inArray(schema.recipes.id, wanted)));

  for (const row of found) {
    dishes.set(row.id, row);
  }

  const missing = wanted.filter((id) => !dishes.has(id));

  if (missing.length > 0) {
    throw new UnknownRecipeError(missing);
  }

  return dishes;
}

/**
 * A recipe has one stored yield, so a side saved for a potluck carries its crowd-sized batch into
 * every later week that links it.
 */
function assertSidesFitDays(days: PreparedDay[], dishes: Map<string, Dish>) {
  for (const { date, input, rows } of days) {
    for (const { recipeId, role } of rows) {
      const baseServings = dishes.get(recipeId)?.baseServings ?? 0;

      if (role !== "main" && baseServings >= SIDE_SERVINGS_LIMIT * input.servings) {
        throw new OversizedSideError(recipeId, baseServings, date, input.servings);
      }
    }
  }
}

/**
 * Delete the history this day's write is superseding, keyed on the plan-day link rather than the
 * date alone — an entry `keepHistory` detached has a null `planId` and must survive, and a link
 * keyed this way cannot reach another week that happens to reuse the date.
 *
 * Excludes the id the incoming main would itself use, so re-committing the same main does not
 * delete and immediately reinsert the row whose notes this is trying to preserve.
 */
async function clearSupersededHistory(
  householdId: string,
  planId: string,
  day: PreparedDay,
  db: Queryable,
) {
  const keep = day.input.main ? historyId(day.date, day.input.main) : null;

  await db
    .delete(schema.mealHistory)
    .where(
      and(
        scheduledBy(householdId, planId, day.date, day.mealSlot),
        keep ? ne(schema.mealHistory.id, keep) : undefined,
      ),
    );
}

async function assertDaysUnplanned(
  householdId: string,
  planId: string,
  days: PreparedDay[],
  db: Queryable,
) {
  const existing = await db
    .select({ date: schema.planDays.date, mealSlot: schema.planDays.mealSlot })
    .from(schema.planDays)
    .where(and(eq(schema.planDays.householdId, householdId), eq(schema.planDays.planId, planId)));

  const taken = existing.map(slotKey);
  const clashes = days.filter((day) => taken.includes(slotKey(day))).map((day) => day.date);

  if (clashes.length > 0) {
    throw new DaysAlreadyPlannedError(clashes);
  }
}

export async function commitWeek(
  householdId: string,
  planId: string,
  input: WeekCommitInput,
  db: Database = defaultDb,
): Promise<WeekCommitResult> {
  const recipes = input.recipes ?? [];

  // Shape checks first. They need no database, and a rejected request should not have taken a
  // write lock — the same reason `setPlanDay` prepares its rows before opening its transaction.
  const repeatedRecipe = firstDuplicate(recipes, (recipe) => recipe.recipeId);

  if (repeatedRecipe) {
    throw new DuplicateCommitRecipeError(repeatedRecipe.recipeId);
  }

  for (const recipe of recipes) {
    assertConsistentScaling(recipe.ingredients ?? []);
    assertContiguousGroups(recipe.ingredients ?? []);
    assertStepLinks(recipe.instructions ?? [], recipe.ingredients ?? []);
  }

  const prepared = input.days.map((day) =>
    prepareDay(householdId, planId, day.date, day.mealSlot ?? "dinner", day),
  );

  const repeatedDay = firstDuplicate(prepared, slotKey);

  if (repeatedDay) {
    throw new DuplicateCommitDayError(repeatedDay.date, repeatedDay.mealSlot);
  }

  assertRecipesReferenced(recipes, prepared);

  const commit = db.transaction(async (tx) => {
    // The two checks that read stored state are the transaction's first reads rather than queries
    // ahead of it: both decide whether to write based on what is already there.
    const dishes = await resolveDishes(householdId, recipes, prepared, tx);

    assertSidesFitDays(prepared, dishes);

    if (!input.replaceExistingDays) {
      await assertDaysUnplanned(householdId, planId, prepared, tx);
    }

    const plan = await upsertPlan(householdId, planId, input.budgetTarget, tx);

    for (const { recipeId, ingredients, ...fields } of recipes) {
      await insertRecipe(householdId, recipeId, fields, ingredients, tx);
    }

    const days: PlanDayWithRecipes[] = [];

    for (const day of prepared) {
      days.push(await writePlanDay(householdId, planId, day, tx));
    }

    const historyEntryIds: string[] = [];

    for (const day of prepared) {
      await clearSupersededHistory(householdId, planId, day, tx);

      const main = day.input.main;

      if (!main) continue;

      const entry = await recordMeal(
        householdId,
        {
          date: day.date,
          recipeId: main,
          title: dishes.get(main)?.title ?? main,
          mealSlot: day.mealSlot,
          planId,
        },
        tx,
      );

      historyEntryIds.push(entry.id);
    }

    const result = {
      plan,
      createdRecipeIds: recipes.map((recipe) => recipe.recipeId),
      days,
      historyEntryIds,
    };

    if (input.validateOnly) {
      throw new ValidatedOnly(result);
    }

    return result;
  });

  try {
    return await commit;
  } catch (error) {
    if (error instanceof ValidatedOnly) {
      return error.result;
    }

    throw error;
  }
}
