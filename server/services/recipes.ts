import "server-only";

import { db as defaultDb, schema, type Database, type Queryable } from "@server/db";
import { ingredientKey, parseStep, unknownLink, type StepPart } from "@server/lib/step-quantities";
import { scaleFactor, scaleQuantity, type ScalingKind } from "@server/lib/units";
import { and, asc, eq, gt, inArray, sql } from "drizzle-orm";

/**
 * The recipe library.
 *
 * As with every service here, the tRPC procedures and the REST handlers are thin callers of these
 * functions — see `coding-standards.md`.
 *
 * `householdId` is the required first parameter on every exported function. The failure that
 * matters is not a wrong query but a forgotten one: a function that omits the household filter
 * returns every household's rows and looks entirely normal in review. Requiring it moves that
 * mistake to compile time.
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
  constructor(readonly recipeId: string) {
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
  constructor(
    readonly ingredientName: string,
    kinds: readonly [ScalingKind, ScalingKind],
  ) {
    super(
      `Every ${ingredientName} in a recipe must have the same scaling, not both ${kinds[0]} and ${kinds[1]}`,
    );
  }
}

/** Raised when a step's brace links to no ingredient of its recipe (→ INVALID_ARGUMENT). */
export class StepLinkError extends Error {
  constructor(readonly brace: string) {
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
  constructor(readonly recipeId: string) {
    super(`No recipe named ${recipeId}`);
  }
}

/**
 * Units are compared, not just displayed — the shopping list merges by (name, unit), so `Tbsp` and
 * `tbsp` would look like two different products. v1's data contains both.
 */
function normalizeUnit(unit: string | null | undefined) {
  const trimmed = unit?.trim();

  return trimmed ? trimmed.toLowerCase() : null;
}

/**
 * `<recipe_id>_<name-slug>`, suffixed when a recipe uses the same ingredient twice.
 *
 * Kept from v1 so ids survive the migration and stay readable in a resource name.
 */
function ingredientId(recipeId: string, name: string, taken: Set<string>) {
  const slug =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "item";

  let candidate = `${recipeId}_${slug}`;

  for (let suffix = 2; taken.has(candidate); suffix += 1) {
    candidate = `${recipeId}_${slug}-${suffix}`;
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
    const seen = kinds.get(key);

    if (seen !== undefined && seen !== scaling) {
      throw new ScalingConflictError(name.trim(), [seen, scaling]);
    }

    kinds.set(key, scaling);
  }
}

/** Lowercased, so `Sauce` and `sauce` are one group. */
export function normalizeGroup(group: string | null | undefined) {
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
    name: input.name,
    quantity:
      input.quantity === null || input.quantity === undefined ? null : String(input.quantity),
    unit: normalizeUnit(input.unit),
    category: input.category,
    notes: input.notes?.trim() || null,
    scaling: input.scaling,
    ingredientGroup: normalizeGroup(input.group),
    position: startPosition + index,
  }));
}

export interface ListOptions {
  pageSize?: number;
  pageToken?: string;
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

export async function listRecipes(
  householdId: string,
  options: ListOptions = {},
  db: Database = defaultDb,
) {
  const pageSize = Math.min(Math.max(options.pageSize ?? DEFAULT_PAGE_SIZE, 1), MAX_PAGE_SIZE);
  const after = decodeToken(options.pageToken);

  // One extra row tells us whether another page exists without a second count query.
  const rows = await db
    .select()
    .from(schema.recipes)
    .where(
      after
        ? and(eq(schema.recipes.householdId, householdId), gt(schema.recipes.id, after))
        : eq(schema.recipes.householdId, householdId),
    )
    .orderBy(asc(schema.recipes.id))
    .limit(pageSize + 1);

  const page = rows.slice(0, pageSize);
  const last = page.at(-1);

  return {
    recipes: page,
    nextPageToken: rows.length > pageSize && last ? encodeToken(last.id) : undefined,
  };
}

export async function getRecipe(householdId: string, recipeId: string, db: Database = defaultDb) {
  const [recipe] = await db
    .select()
    .from(schema.recipes)
    .where(and(eq(schema.recipes.householdId, householdId), eq(schema.recipes.id, recipeId)));

  if (!recipe) {
    throw new RecipeNotFoundError(recipeId);
  }

  return recipe;
}

/**
 * Every recipe in the library, following the page token to exhaustion.
 *
 * For the screens that show the whole library rather than a page of it. `listRecipes` caps a page
 * at `MAX_PAGE_SIZE`, so a caller that asks for one big page and ignores the token silently loses
 * everything past it — and a search over that page reports a real recipe as missing.
 */
export async function allRecipes(householdId: string, db: Database = defaultDb) {
  const recipes: Recipe[] = [];
  let pageToken: string | undefined;

  do {
    const page = await listRecipes(householdId, { pageSize: MAX_PAGE_SIZE, pageToken }, db);

    recipes.push(...page.recipes);
    pageToken = page.nextPageToken;
  } while (pageToken !== undefined);

  return recipes;
}

export async function listIngredients(
  householdId: string,
  recipeId: string,
  db: Database = defaultDb,
) {
  return db
    .select()
    .from(schema.ingredients)
    .where(
      and(
        eq(schema.ingredients.householdId, householdId),
        eq(schema.ingredients.recipeId, recipeId),
      ),
    )
    .orderBy(asc(schema.ingredients.position));
}

/**
 * The recipes behind a set of ids, for a screen that holds ids and needs to show names.
 *
 * Returns a map rather than an array because every caller is doing a lookup, and an empty set of
 * ids skips the query — `inArray` with an empty list is not valid SQL in every dialect.
 */
export async function recipesByIds(
  householdId: string,
  ids: readonly string[],
  db: Queryable = defaultDb,
) {
  const wanted = [...new Set(ids)];

  if (wanted.length === 0) {
    return new Map<string, RecipeSummary>();
  }

  const rows = await db
    .select({
      id: schema.recipes.id,
      title: schema.recipes.title,
      imageUrl: schema.recipes.imageUrl,
      costEstimate: schema.recipes.costEstimate,
      totalMin: schema.recipes.totalMin,
    })
    .from(schema.recipes)
    .where(and(eq(schema.recipes.householdId, householdId), inArray(schema.recipes.id, wanted)));

  return new Map(
    rows.map((row) => [
      row.id,
      {
        recipeId: row.id,
        title: row.title,
        imageUrl: row.imageUrl,
        costEstimate: row.costEstimate === null ? null : Number(row.costEstimate),
        totalMin: row.totalMin,
      },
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
      sourceUrl: input.sourceUrl ?? null,
      imageUrl: input.imageUrl ?? null,
      baseServings: input.baseServings,
      prepMin: input.prepMin ?? null,
      cookMin: input.cookMin ?? null,
      totalMin: input.totalMin ?? null,
      costEstimate:
        input.costEstimate === null || input.costEstimate === undefined
          ? null
          : String(input.costEstimate),
      tags: input.tags ?? [],
      instructions: input.instructions ?? [],
      prepAhead: normalizeNotes(input.prepAhead ?? []),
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

  if (fields.has("ingredients")) {
    assertConsistentScaling(ingredients ?? []);
    assertContiguousGroups(ingredients ?? []);
  }

  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(schema.recipes)
      .where(and(eq(schema.recipes.householdId, householdId), eq(schema.recipes.id, recipeId)));

    if (!existing) {
      throw new RecipeNotFoundError(recipeId);
    }

    // Either side of a link can change, so check the pair the recipe will hold after this write.
    if (fields.has("instructions") || fields.has("ingredients")) {
      assertStepLinks(
        fields.has("instructions") ? (input.instructions ?? []) : existing.instructions,
        fields.has("ingredients")
          ? (ingredients ?? [])
          : await tx
              .select({ name: schema.ingredients.name })
              .from(schema.ingredients)
              .where(
                and(
                  eq(schema.ingredients.householdId, householdId),
                  eq(schema.ingredients.recipeId, recipeId),
                ),
              ),
      );
    }

    // The database's clock, matching the column defaults. Mixing in the Node process's clock
    // lets skew produce an updateTime earlier than the row's own createTime.
    const patch: Record<string, unknown> = { updateTime: sql`now()` };

    if (fields.has("title") && input.title !== undefined) patch.title = input.title;
    if (fields.has("sourceUrl")) patch.sourceUrl = input.sourceUrl ?? null;
    if (fields.has("imageUrl")) patch.imageUrl = input.imageUrl ?? null;
    if (fields.has("baseServings") && input.baseServings !== undefined)
      patch.baseServings = input.baseServings;
    if (fields.has("prepMin")) patch.prepMin = input.prepMin ?? null;
    if (fields.has("cookMin")) patch.cookMin = input.cookMin ?? null;
    if (fields.has("totalMin")) patch.totalMin = input.totalMin ?? null;
    if (fields.has("costEstimate"))
      patch.costEstimate =
        input.costEstimate === null || input.costEstimate === undefined
          ? null
          : String(input.costEstimate);
    if (fields.has("tags")) patch.tags = input.tags ?? [];
    if (fields.has("instructions")) patch.instructions = input.instructions ?? [];
    if (fields.has("rating")) patch.rating = input.rating ?? null;
    if (fields.has("notes")) patch.notes = normalizeNotes(input.notes ?? []);
    if (fields.has("prepAhead")) patch.prepAhead = normalizeNotes(input.prepAhead ?? []);

    const [recipe] = await tx
      .update(schema.recipes)
      .set(patch)
      .where(and(eq(schema.recipes.householdId, householdId), eq(schema.recipes.id, recipeId)))
      .returning();

    if (fields.has("ingredients")) {
      // An omitted body field under a mask that names it means "clear it", the same as every
      // other field here. Skipping the delete when `ingredients` is absent would make this the one
      // field where naming it in the mask does nothing.
      const replacement = ingredients ?? [];

      await tx
        .delete(schema.ingredients)
        .where(
          and(
            eq(schema.ingredients.householdId, householdId),
            eq(schema.ingredients.recipeId, recipeId),
          ),
        );

      if (replacement.length > 0) {
        await tx
          .insert(schema.ingredients)
          .values(ingredientRows(householdId, recipeId, replacement));
      }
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
    .where(and(eq(schema.recipes.householdId, householdId), eq(schema.recipes.id, recipeId)))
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
    .where(
      and(
        eq(schema.ingredients.householdId, householdId),
        eq(schema.ingredients.recipeId, recipeId),
        eq(schema.ingredients.id, id),
      ),
    );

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
      .where(and(eq(schema.recipes.householdId, householdId), eq(schema.recipes.id, recipeId)))
      .for("update");

    if (!recipe) {
      throw new RecipeNotFoundError(recipeId);
    }

    const existing = await tx
      .select()
      .from(schema.ingredients)
      .where(
        and(
          eq(schema.ingredients.householdId, householdId),
          eq(schema.ingredients.recipeId, recipeId),
        ),
      )
      .orderBy(asc(schema.ingredients.position));

    const group = normalizeGroup(input.group);
    const key = ingredientKey(input.name);

    if (existing.some((row) => row.ingredientGroup === group && ingredientKey(row.name) === key)) {
      throw new IngredientExistsError(input.name, group);
    }

    assertConsistentScaling([...existing, input]);
    assertContiguousGroups([
      ...existing.map((row) => ({ name: row.name, group: row.ingredientGroup })),
      input,
    ]);

    const taken = new Set(existing.map((row) => row.id));
    const [row] = ingredientRows(householdId, recipeId, [input], taken, existing.length);

    const [created] = await tx.insert(schema.ingredients).values(row).returning();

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
    const ofRecipe = and(
      eq(schema.ingredients.householdId, householdId),
      eq(schema.ingredients.recipeId, recipeId),
    );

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
      .where(and(eq(schema.recipes.householdId, householdId), eq(schema.recipes.id, recipeId)));

    assertStepLinks(
      recipe.instructions,
      await tx.select({ name: schema.ingredients.name }).from(schema.ingredients).where(ofRecipe),
    );

    return true;
  });
}

export interface ScaledIngredient {
  name: string;
  quantity: number | null;
  unit: string | null;
  category: Ingredient["category"];
  notes: string | null;
  scaling: ScalingKind;
  group: string | null;
}

export interface ScaledRecipe {
  recipeId: string;
  baseServings: number;
  targetServings: number;
  factor: number;
  ingredients: ScaledIngredient[];
  /** Each step split into text and marked amounts, the amounts scaled as an ingredient is. */
  instructions: StepPart[][];
}

/**
 * A recipe's ingredients and marked step amounts at a different serving count, writing nothing.
 *
 * Each ingredient follows its scaling kind's curve, chosen when the recipe was saved. Cook time and
 * pan size stay with the caller. A marked step amount follows the curve of the ingredient it links
 * to, and scales linearly when it links to none.
 *
 * Volume quantities are snapped to something a kitchen can measure, which may change the unit
 * (`4/9 cup` becomes `7⅛ tbsp`). An ingredient with no quantity — "salt, to taste" — passes
 * through untouched.
 */
export async function scaleRecipe(
  householdId: string,
  recipeId: string,
  targetServings: number,
  db: Database = defaultDb,
): Promise<ScaledRecipe> {
  const recipe = await getRecipe(householdId, recipeId, db);
  const ingredients = await listIngredients(householdId, recipeId, db);
  const factor = scaleFactor(recipe.baseServings, targetServings);
  const kinds = new Map(ingredients.map(({ name, scaling }) => [ingredientKey(name), scaling]));

  return {
    recipeId,
    baseServings: recipe.baseServings,
    targetServings,
    factor,
    ingredients: ingredients.map((ingredient) => {
      if (ingredient.quantity === null) {
        return {
          name: ingredient.name,
          quantity: null,
          unit: ingredient.unit,
          category: ingredient.category,
          notes: ingredient.notes,
          scaling: ingredient.scaling,
          group: ingredient.ingredientGroup,
        };
      }

      const scaled = scaleQuantity(
        Number(ingredient.quantity),
        ingredient.unit,
        factor,
        ingredient.scaling,
      );

      return {
        name: ingredient.name,
        quantity: scaled.quantity,
        unit: scaled.unit,
        category: ingredient.category,
        notes: ingredient.notes,
        scaling: ingredient.scaling,
        group: ingredient.ingredientGroup,
      };
    }),
    instructions: recipe.instructions.map((step) =>
      parseStep(step).map((part) =>
        typeof part === "string"
          ? part
          : scaleQuantity(
              part.quantity,
              part.unit,
              factor,
              (part.ingredient === undefined
                ? undefined
                : kinds.get(ingredientKey(part.ingredient))) ?? "linear",
            ),
      ),
    ),
  };
}
