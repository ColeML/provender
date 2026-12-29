import "server-only";

import { db as defaultDb, schema, type Database, type Queryable } from "@server/db";
import { slug } from "@server/lib/slug";
import { formatStep, ingredientKey, parseStep, unknownLink } from "@server/lib/step-quantities";
import { scaleFactor, scaleQuantity, type ScalingKind } from "@server/lib/units";
import { and, asc, eq, gt, inArray, sql, type AnyColumn } from "drizzle-orm";

/**
 * The recipe library.
 *
 * Every function that queries takes `householdId` first, so forgetting the household filter fails
 * to compile instead of returning every household's rows. See `coding-standards.md`.
 */

export type Recipe = typeof schema.recipes.$inferSelect;
export type Ingredient = typeof schema.ingredients.$inferSelect;

export interface IngredientInput {
  name: string;
  quantity?: number | null;
  unit?: string | null;
  category: (typeof schema.ingredientCategory.enumValues)[number];
  notes?: string | null;
  scaling: ScalingKind;
  group?: string | null;
}

export interface RecipeInput {
  title: string;
  sourceUrl?: string | null;
  imageUrl?: string | null;
  baseServings: number;
  prepMin?: number | null;
  cookMin?: number | null;
  totalMin?: number | null;
  costEstimate?: number | null;
  tags?: string[];
  instructions?: string[];
  prepAhead?: string[];
}

/** Raised when a caller tries to create a recipe whose id is taken (AIP-133 → ALREADY_EXISTS). */
export class RecipeExistsError extends Error {
  constructor(recipeId: string) {
    super(`A recipe named ${recipeId} already exists`);
  }
}

/** Raised when a page token is not one this API issued (→ INVALID_ARGUMENT). */
export class InvalidPageTokenError extends Error {
  constructor() {
    super("The pageToken is not valid");
  }
}

/** Raised when same-named ingredients of one recipe differ in scaling (→ INVALID_ARGUMENT). */
export class ScalingConflictError extends Error {
  constructor(ingredientName: string, kinds: readonly [ScalingKind, ScalingKind]) {
    super(
      `Every ${ingredientName} in a recipe must have the same scaling, not both ${kinds[0]} and ${kinds[1]}`,
    );
  }
}

/** Raised when a step's brace links to no ingredient of its recipe (→ INVALID_ARGUMENT). */
export class StepLinkError extends Error {
  constructor(brace: string) {
    super(
      `${brace} names no ingredient of this recipe. The name after the | must match an ` +
        "ingredient's name, ignoring case.",
    );
  }
}

/** Raised when a group's ingredients are split up, or an ungrouped one follows a group (→ INVALID_ARGUMENT). */
export class GroupSplitError extends Error {
  constructor(group: string, after: { name: string; group: string | null }) {
    super(
      after.group === null
        ? `Ingredients in no group must come before every group, but ${after.name.trim()} comes ` +
            `after the group ${group}`
        : `Every ingredient in the group ${group} must be listed together, but ` +
            `${after.name.trim()} (in ${after.group}) comes between them`,
    );
  }
}

/** Raised when an added ingredient is already on the recipe in the same group (→ ALREADY_EXISTS). */
export class IngredientExistsError extends Error {
  constructor(name: string, group: string | null) {
    super(
      `${name.trim()} is already ${group === null ? "on this recipe" : `in the group ${group}`}. ` +
        "Change its quantity with a full-list PATCH instead of adding it again.",
    );
  }
}

/** Raised when a recipe id does not resolve (→ NOT_FOUND). */
export class RecipeNotFoundError extends Error {
  constructor(recipeId: string) {
    super(`No recipe named ${recipeId}`);
  }
}

function isRecipe(householdId: string, recipeId: string) {
  return and(eq(schema.recipes.householdId, householdId), eq(schema.recipes.id, recipeId));
}

function isIngredientOf(householdId: string, recipeId: string) {
  return and(
    eq(schema.ingredients.householdId, householdId),
    eq(schema.ingredients.recipeId, recipeId),
  );
}

/** `<recipe_id>_<name-slug>`, suffixed when a recipe uses the same ingredient twice. */
function ingredientId(recipeId: string, name: string, taken: Set<string>) {
  const base = `${recipeId}_${slug(name)}`;
  let candidate = base;

  for (let suffix = 2; taken.has(candidate); suffix += 1) {
    candidate = `${base}-${suffix}`;
  }

  taken.add(candidate);

  return candidate;
}

export function assertConsistentScaling(
  ingredients: readonly { name: string; scaling: ScalingKind }[],
) {
  const kinds = new Map<string, ScalingKind>();

  for (const { name, scaling } of ingredients) {
    const key = ingredientKey(name);
    const seen = kinds.get(key) ?? scaling;

    if (seen !== scaling) {
      throw new ScalingConflictError(name.trim(), [seen, scaling]);
    }

    kinds.set(key, scaling);
  }
}

/** Lowercased, so `Sauce` and `sauce` are one group. */
function normalizeGroup(group: string | null | undefined) {
  return group?.trim().replace(/\s+/g, " ").toLowerCase() || null;
}

export function assertContiguousGroups(
  ingredients: readonly { name: string; group?: string | null }[],
) {
  // Each finished group, with the ingredient that came after it.
  const closedBy = new Map<string, { name: string; group: string }>();
  let open: string | null = null;

  for (const { name, group: raw } of ingredients) {
    const group = normalizeGroup(raw);

    if (group === open) {
      continue;
    }

    if (group === null) {
      throw new GroupSplitError(open!, { name, group });
    }

    const between = closedBy.get(group);

    if (between !== undefined) {
      throw new GroupSplitError(group, between);
    }

    if (open !== null) {
      closedBy.set(open, { name, group });
    }

    open = group;
  }
}

export function assertStepLinks(
  instructions: readonly string[],
  ingredients: readonly { name: string }[],
) {
  const keys = new Set(ingredients.map(({ name }) => ingredientKey(name)));

  for (const step of instructions) {
    const brace = unknownLink(step, keys);

    if (brace !== null) {
      throw new StepLinkError(brace);
    }
  }
}

/** An ingredient's columns as every write stores them. */
function ingredientColumns(input: IngredientInput) {
  return {
    name: input.name,
    quantity: input.quantity?.toString() ?? null,
    // The shopping list merges by (name, unit), so `Tbsp` and `tbsp` must be stored alike.
    unit: input.unit?.trim().toLowerCase() || null,
    category: input.category,
    notes: input.notes?.trim() || null,
    scaling: input.scaling,
    ingredientGroup: normalizeGroup(input.group),
  };
}

function ingredientRows(
  householdId: string,
  recipeId: string,
  inputs: IngredientInput[],
  taken = new Set<string>(),
  startPosition = 0,
) {
  return inputs.map((input, index) => ({
    householdId,
    id: ingredientId(recipeId, input.name, taken),
    recipeId,
    ...ingredientColumns(input),
    position: startPosition + index,
  }));
}

const DEFAULT_PAGE_SIZE = 50;
const MAX_PAGE_SIZE = 200;

/**
 * Keyset pagination over the id.
 *
 * The token is an opaque base64 of the last id returned, not an offset: a recipe created or
 * deleted between pages shifts every offset, which silently skips or repeats rows. Opaque because
 * callers must not build one themselves — that is what lets this change later.
 */
function encodeToken(id: string) {
  return Buffer.from(id, "utf8").toString("base64url");
}

function decodeToken(token: string | undefined) {
  if (!token) {
    return undefined;
  }

  // `Buffer.from` never throws on malformed base64 — it returns whatever it could decode. Without
  // this check a corrupted token becomes an arbitrary cursor and the caller gets a silently wrong
  // page rather than an error.
  const decoded = Buffer.from(token, "base64url").toString("utf8");

  if (!decoded || encodeToken(decoded) !== token) {
    throw new InvalidPageTokenError();
  }

  return decoded;
}

export interface RecipeSummary {
  recipeId: string;
  title: string;
  imageUrl: string | null;
  costEstimate: number | null;
  totalMin: number | null;
}

/** A link without the parts that vary between copies of it: case, scheme, `www.`, query, fragment, last slash. */
function pageOf(url: AnyColumn | string) {
  return sql`lower(rtrim(regexp_replace(${url}, '^https?://(www\\.)?|[?#].*$', '', 'gi'), '/'))`;
}

export async function listRecipes(
  householdId: string,
  options: { pageSize?: number; pageToken?: string; sourceUrl?: string } = {},
  db: Database = defaultDb,
) {
  const pageSize = Math.min(Math.max(options.pageSize ?? DEFAULT_PAGE_SIZE, 1), MAX_PAGE_SIZE);
  const after = decodeToken(options.pageToken);

  // One extra row tells us whether another page exists without a second count query.
  const rows = await db
    .select()
    .from(schema.recipes)
    .where(
      and(
        eq(schema.recipes.householdId, householdId),
        after ? gt(schema.recipes.id, after) : undefined,
        options.sourceUrl
          ? eq(pageOf(schema.recipes.sourceUrl), pageOf(options.sourceUrl))
          : undefined,
      ),
    )
    .orderBy(asc(schema.recipes.id))
    .limit(pageSize + 1);

  return {
    recipes: rows.slice(0, pageSize),
    nextPageToken: rows.length > pageSize ? encodeToken(rows[pageSize - 1].id) : undefined,
  };
}

export async function getRecipe(householdId: string, recipeId: string, db: Database = defaultDb) {
  const [recipe] = await db.select().from(schema.recipes).where(isRecipe(householdId, recipeId));

  if (!recipe) {
    throw new RecipeNotFoundError(recipeId);
  }

  return recipe;
}

/** Every recipe in the library, for a screen that shows more than a page of it. */
export async function allRecipes(householdId: string, db: Database = defaultDb) {
  return db
    .select()
    .from(schema.recipes)
    .where(eq(schema.recipes.householdId, householdId))
    .orderBy(asc(schema.recipes.id));
}

export async function listIngredients(
  householdId: string,
  recipeId: string,
  db: Database = defaultDb,
) {
  return db
    .select()
    .from(schema.ingredients)
    .where(isIngredientOf(householdId, recipeId))
    .orderBy(asc(schema.ingredients.position));
}

/** The recipes behind a set of ids, keyed by id, for a screen that needs to show names. */
export async function recipesByIds(
  householdId: string,
  ids: readonly string[],
  db: Queryable = defaultDb,
) {
  if (ids.length === 0) {
    return new Map<string, RecipeSummary>();
  }

  const rows = await db
    .select({
      recipeId: schema.recipes.id,
      title: schema.recipes.title,
      imageUrl: schema.recipes.imageUrl,
      costEstimate: schema.recipes.costEstimate,
      totalMin: schema.recipes.totalMin,
    })
    .from(schema.recipes)
    .where(and(eq(schema.recipes.householdId, householdId), inArray(schema.recipes.id, ids)));

  return new Map(
    rows.map((row) => [
      row.recipeId,
      { ...row, costEstimate: row.costEstimate === null ? null : Number(row.costEstimate) },
    ]),
  );
}

/**
 * Create a recipe, optionally with its ingredients, in one transaction.
 *
 * Ingredients are accepted inline rather than requiring a POST per ingredient: saving a scraped
 * recipe is otherwise seventeen calls, and a failure halfway leaves a recipe with half its
 * ingredients. The sub-collection still exists for editing one later.
 */
export async function createRecipe(
  householdId: string,
  recipeId: string,
  input: RecipeInput,
  ingredients: IngredientInput[] = [],
  db: Database = defaultDb,
) {
  return db.transaction((tx) => insertRecipe(householdId, recipeId, input, ingredients, tx));
}

function optionalColumns(input: Partial<RecipeInput>) {
  return {
    sourceUrl: input.sourceUrl ?? null,
    imageUrl: input.imageUrl ?? null,
    prepMin: input.prepMin ?? null,
    cookMin: input.cookMin ?? null,
    totalMin: input.totalMin ?? null,
    costEstimate: input.costEstimate?.toString() ?? null,
    tags: input.tags ?? [],
    instructions: input.instructions ?? [],
    prepAhead: normalizeNotes(input.prepAhead ?? []),
  };
}

/** The write itself, so a caller committing a whole week can run it in its own transaction. */
export async function insertRecipe(
  householdId: string,
  recipeId: string,
  input: RecipeInput,
  ingredients: IngredientInput[] = [],
  db: Queryable = defaultDb,
) {
  assertConsistentScaling(ingredients);
  assertContiguousGroups(ingredients);
  assertStepLinks(input.instructions ?? [], ingredients);

  // Insert-then-check rather than check-then-insert: a SELECT followed by an INSERT lets two
  // concurrent callers both find nothing and both insert, so the loser fails on the primary key
  // with an error this function does not recognise and the caller sees 500 instead of 409.
  const [recipe] = await db
    .insert(schema.recipes)
    .values({
      householdId,
      id: recipeId,
      title: input.title,
      baseServings: input.baseServings,
      ...optionalColumns(input),
    })
    .onConflictDoNothing({ target: [schema.recipes.householdId, schema.recipes.id] })
    .returning();

  if (!recipe) {
    throw new RecipeExistsError(recipeId);
  }

  if (ingredients.length > 0) {
    await db.insert(schema.ingredients).values(ingredientRows(householdId, recipeId, ingredients));
  }

  return recipe;
}

/**
 * What every write of a text list stores — notes and prep-ahead tasks alike: trimmed, no blanks,
 * and no entry twice when only the case differs.
 */
export function normalizeNotes(notes: string[]) {
  const seen = new Set<string>();

  return notes
    .map((note) => note.trim())
    .filter((note) => {
      const folded = note.toLowerCase();

      if (note === "" || seen.has(folded)) {
        return false;
      }

      seen.add(folded);

      return true;
    });
}

/**
 * Partial update (AIP-134). Only the fields named in `updateMask` are touched.
 *
 * `ingredients` in the mask replaces the whole set, because an ingredient list is edited as a list
 * — reconciling individual rows against a client's copy is how duplicates appear.
 */
export async function updateRecipe(
  householdId: string,
  recipeId: string,
  updateMask: string[],
  input: Partial<RecipeInput> & { rating?: number | null; notes?: string[] },
  ingredients: IngredientInput[] | undefined,
  db: Database = defaultDb,
) {
  const fields = new Set(updateMask);
  // An omitted body field under a mask that names it means "clear it", `ingredients` included.
  const replacement = fields.has("ingredients") ? (ingredients ?? []) : undefined;

  if (replacement) {
    assertConsistentScaling(replacement);
    assertContiguousGroups(replacement);
  }

  const columns = {
    title: input.title,
    baseServings: input.baseServings,
    ...optionalColumns(input),
    rating: input.rating ?? null,
    notes: normalizeNotes(input.notes ?? []),
  };

  return db.transaction(async (tx) => {
    const [recipe] = await tx
      .update(schema.recipes)
      .set({
        ...Object.fromEntries(Object.entries(columns).filter(([field]) => fields.has(field))),
        // The database's clock, matching the column defaults. Mixing in the Node process's clock
        // lets skew produce an updateTime earlier than the row's own createTime.
        updateTime: sql`now()`,
      })
      .where(isRecipe(householdId, recipeId))
      .returning();

    if (!recipe) {
      throw new RecipeNotFoundError(recipeId);
    }

    if (replacement) {
      await tx.delete(schema.ingredients).where(isIngredientOf(householdId, recipeId));

      if (replacement.length > 0) {
        await tx
          .insert(schema.ingredients)
          .values(ingredientRows(householdId, recipeId, replacement));
      }
    }

    // Either side of a link can change, so check the pair the recipe holds after this write.
    if (replacement || fields.has("instructions")) {
      assertStepLinks(
        recipe.instructions,
        replacement ??
          (await tx
            .select({ name: schema.ingredients.name })
            .from(schema.ingredients)
            .where(isIngredientOf(householdId, recipeId))),
      );
    }

    return recipe;
  });
}

export async function deleteRecipe(
  householdId: string,
  recipeId: string,
  db: Database = defaultDb,
) {
  const deleted = await db
    .delete(schema.recipes)
    .where(isRecipe(householdId, recipeId))
    .returning({ id: schema.recipes.id });

  if (deleted.length === 0) {
    throw new RecipeNotFoundError(recipeId);
  }
}

export async function getIngredient(
  householdId: string,
  recipeId: string,
  id: string,
  db: Database = defaultDb,
) {
  const [ingredient] = await db
    .select()
    .from(schema.ingredients)
    .where(and(isIngredientOf(householdId, recipeId), eq(schema.ingredients.id, id)));

  return ingredient;
}

/**
 * Append one ingredient to an existing recipe.
 *
 * Exists so adding an ingredient is not a read-modify-write of the whole list, which would drop
 * anything added concurrently in between. The position continues from the current last one.
 * The same name may repeat in another group (butter for the cake and for the streusel), but not in
 * its own: a second row there would be counted twice on the shopping list.
 */
export async function addIngredient(
  householdId: string,
  recipeId: string,
  input: IngredientInput,
  db: Database = defaultDb,
) {
  return db.transaction(async (tx) => {
    // Locked so two concurrent adds of the same ingredient cannot both pass the duplicate check.
    const [recipe] = await tx
      .select({ id: schema.recipes.id })
      .from(schema.recipes)
      .where(isRecipe(householdId, recipeId))
      .for("update");

    if (!recipe) {
      throw new RecipeNotFoundError(recipeId);
    }

    const existing = await tx
      .select({
        id: schema.ingredients.id,
        name: schema.ingredients.name,
        scaling: schema.ingredients.scaling,
        group: schema.ingredients.ingredientGroup,
      })
      .from(schema.ingredients)
      .where(isIngredientOf(householdId, recipeId))
      .orderBy(asc(schema.ingredients.position));

    const group = normalizeGroup(input.group);
    const key = ingredientKey(input.name);

    if (existing.some((row) => row.group === group && ingredientKey(row.name) === key)) {
      throw new IngredientExistsError(input.name, group);
    }

    assertConsistentScaling([...existing, input]);
    assertContiguousGroups([...existing, input]);

    const taken = new Set(existing.map((row) => row.id));
    const [created] = await tx
      .insert(schema.ingredients)
      .values(ingredientRows(householdId, recipeId, [input], taken, existing.length))
      .returning();

    return created;
  });
}

export async function deleteIngredient(
  householdId: string,
  recipeId: string,
  ingredientId: string,
  db: Database = defaultDb,
) {
  return db.transaction(async (tx) => {
    const ofRecipe = isIngredientOf(householdId, recipeId);

    const deleted = await tx
      .delete(schema.ingredients)
      .where(and(ofRecipe, eq(schema.ingredients.id, ingredientId)))
      .returning({ id: schema.ingredients.id });

    if (deleted.length === 0) {
      return false;
    }

    const [recipe] = await tx
      .select({ instructions: schema.recipes.instructions })
      .from(schema.recipes)
      .where(isRecipe(householdId, recipeId));

    assertStepLinks(
      recipe.instructions,
      await tx.select({ name: schema.ingredients.name }).from(schema.ingredients).where(ofRecipe),
    );

    return true;
  });
}

/**
 * Ingredients and marked step amounts at a different serving count.
 *
 * Each ingredient follows its scaling kind's curve. Cook time and pan size stay with the caller. A
 * marked step amount follows the curve of the ingredient it links to, and scales linearly when it
 * links to none.
 *
 * Volume quantities are snapped to something a kitchen can measure, which may change the unit
 * (`4/9 cup` becomes `7 tbsp`). An ingredient with no quantity — "salt, to taste" — passes
 * through untouched.
 */
function scaleContents(
  baseServings: number,
  targetServings: number,
  ingredients: readonly ReturnType<typeof ingredientColumns>[],
  instructions: readonly string[],
) {
  const factor = scaleFactor(baseServings, targetServings);
  const kinds = new Map(ingredients.map(({ name, scaling }) => [ingredientKey(name), scaling]));

  const steps = instructions.map((step) =>
    parseStep(step).map((part) =>
      typeof part === "string"
        ? part
        : {
            ...part,
            ...scaleQuantity(
              part.quantity,
              part.unit,
              factor,
              (part.ingredient && kinds.get(ingredientKey(part.ingredient))) || "linear",
            ),
          },
    ),
  );

  return {
    baseServings,
    targetServings,
    factor,
    ingredients: ingredients.map(
      ({ name, quantity, unit, category, notes, scaling, ingredientGroup }) => ({
        name,
        ...(quantity === null
          ? { quantity, unit }
          : scaleQuantity(Number(quantity), unit, factor, scaling)),
        category,
        notes,
        scaling,
        group: ingredientGroup,
      }),
    ),
    instructions: steps.map((parts) =>
      parts.map((part) =>
        typeof part === "string" ? part : { quantity: part.quantity, unit: part.unit },
      ),
    ),
    /** The same steps as text, amounts in braces and links kept, ready for a recipe write. */
    markedInstructions: steps.map(formatStep),
  };
}

/** A saved recipe at a different serving count, writing nothing. */
export async function scaleRecipe(
  householdId: string,
  recipeId: string,
  targetServings: number,
  db: Database = defaultDb,
) {
  const [recipe, ingredients] = await Promise.all([
    getRecipe(householdId, recipeId, db),
    listIngredients(householdId, recipeId, db),
  ]);

  return {
    recipeId,
    ...scaleContents(recipe.baseServings, targetServings, ingredients, recipe.instructions),
  };
}

/** An unsaved recipe at a different serving count, refusing one that a save would refuse. */
export function scaleDraft(
  draft: { baseServings: number; ingredients: IngredientInput[]; instructions: string[] },
  targetServings: number,
) {
  assertConsistentScaling(draft.ingredients);
  assertContiguousGroups(draft.ingredients);
  assertStepLinks(draft.instructions, draft.ingredients);

  return scaleContents(
    draft.baseServings,
    targetServings,
    draft.ingredients.map(ingredientColumns),
    draft.instructions,
  );
}
