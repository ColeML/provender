import "server-only";

import { randomBytes } from "node:crypto";

import { db as defaultDb, schema, type Database } from "@server/db";
import { getRecipe, listIngredients } from "@server/services/recipes";
import { and, eq } from "drizzle-orm";

/**
 * Public share links.
 *
 * Every function here takes `householdId` first, as the rest of the services do — except
 * `getSharedRecipe`, which, like `getSharedDay`, deliberately has no household to scope to. See the
 * note on it.
 */

export type RecipeShare = typeof schema.recipeShares.$inferSelect;

/** Raised when a recipe already has a live share (AIP-133 → ALREADY_EXISTS). */
export class ShareExistsError extends Error {
  constructor(recipeId: string) {
    super(`${recipeId} is already shared`);
  }
}

export async function createShare(householdId: string, recipeId: string, db: Database = defaultDb) {
  // Insert-then-check, as in `createRecipe`: a SELECT followed by an INSERT lets two callers both
  // find nothing and both insert, and the loser fails on the unique index instead of ALREADY_EXISTS.
  let share;

  try {
    [share] = await db
      .insert(schema.recipeShares)
      // 256 bits, so the token is not worth guessing at.
      .values({ token: randomBytes(32).toString("base64url"), householdId, recipeId })
      .onConflictDoNothing({
        target: [schema.recipeShares.householdId, schema.recipeShares.recipeId],
      })
      .returning();
  } catch (error) {
    // The foreign key refuses an unknown recipe. Resolving it here turns that into the NOT_FOUND the
    // caller expects rather than a 500, and anything else is rethrown untouched.
    await getRecipe(householdId, recipeId, db);

    throw error;
  }

  if (!share) {
    throw new ShareExistsError(recipeId);
  }

  return share;
}

export async function getShare(householdId: string, recipeId: string, db: Database = defaultDb) {
  const [share] = await db
    .select()
    .from(schema.recipeShares)
    .where(
      and(
        eq(schema.recipeShares.householdId, householdId),
        eq(schema.recipeShares.recipeId, recipeId),
      ),
    );

  return share ?? null;
}

export async function deleteShare(
  householdId: string,
  recipeId: string,
  token: string,
  db: Database = defaultDb,
) {
  const revoked = await db
    .delete(schema.recipeShares)
    .where(
      and(
        eq(schema.recipeShares.householdId, householdId),
        eq(schema.recipeShares.recipeId, recipeId),
        eq(schema.recipeShares.token, token),
      ),
    )
    .returning({ token: schema.recipeShares.token });

  return revoked.length > 0;
}

/**
 * The recipe behind a share token.
 *
 * With `getSharedDay`, one of the two service functions with no `householdId`; both are token
 * lookups. `/r/{token}` answers before anyone has a session, so there is no caller to resolve a
 * household from. The token is the whole key — this must never accept a recipe id, or the page
 * becomes a way to read any household's library by guessing slugs, which are words like `ziti`.
 * The household on the row is read *out* of the token, never matched against one supplied.
 */
export async function getSharedRecipe(token: string, db: Database = defaultDb) {
  const [shared] = await db
    .select({ recipe: schema.recipes })
    .from(schema.recipeShares)
    .innerJoin(
      schema.recipes,
      and(
        eq(schema.recipes.householdId, schema.recipeShares.householdId),
        eq(schema.recipes.id, schema.recipeShares.recipeId),
      ),
    )
    .where(eq(schema.recipeShares.token, token));

  if (!shared) {
    return null;
  }

  const { recipe } = shared;
  const ingredients = await listIngredients(recipe.householdId, recipe.id, db);

  return { recipe, ingredients };
}
