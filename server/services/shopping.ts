import "server-only";

import { db as defaultDb, schema, type Database, type Queryable } from "@server/db";
import { isoWeekFor, parseIsoWeek } from "@server/lib/iso-week";
import { slug } from "@server/lib/slug";
import { and, asc, eq, notInArray, sql } from "drizzle-orm";
import type { PgUpdateSetSource } from "drizzle-orm/pg-core";

import { currentOrLatestPlan, InvalidPlanIdError, PlanNotFoundError, type Plan } from "./plans";
import { routeToStore, storeRouting, type StoreRouting } from "./stores";
import { householdToday } from "./today";

/**
 * The shopping list for a week.
 *
 * `householdId` is the required first parameter on every exported function — see the note in
 * `server/services/recipes.ts`.
 */

export type ShoppingItem = typeof schema.shoppingListItems.$inferSelect;

export interface ShoppingItemInput {
  name: string;
  quantity?: number | null;
  unit?: string | null;
  category: ShoppingItem["category"];
  feedsRecipes?: string[];
  estCost?: number | null;
  haveAlready?: boolean;
  /** Which store to buy it at. `routeToStore` has the last word — see the note there. */
  storeId?: string | null;
}

export class ShoppingItemNotFoundError extends Error {
  constructor(readonly id: string) {
    super(`No item named ${id} on this list`);
  }
}

export class DuplicateItemError extends Error {
  constructor(readonly itemId: string) {
    super(
      `Two items resolve to ${itemId}; merge them before writing the list — same name, same unit`,
    );
  }
}

export class ManualItemOnlyError extends Error {
  constructor(readonly id: string) {
    super(
      `${id} comes from the plan, so deleting it would only bring it back on the next rebuild — ` +
        `set haveAlready instead`,
    );
  }
}

/** What identifies a row, and what a repeated write lands on. */
const ITEM_KEY = [
  schema.shoppingListItems.householdId,
  schema.shoppingListItems.planId,
  schema.shoppingListItems.id,
];

function weekScope(householdId: string, planId: string) {
  return and(
    eq(schema.shoppingListItems.householdId, householdId),
    eq(schema.shoppingListItems.planId, planId),
  );
}

function itemScope(householdId: string, planId: string, id: string) {
  return and(weekScope(householdId, planId), eq(schema.shoppingListItems.id, id));
}

function toRow(
  householdId: string,
  planId: string,
  input: ShoppingItemInput,
  position: number,
  routing: StoreRouting,
) {
  const unit = input.unit?.trim().toLowerCase() || null;

  return {
    householdId,
    planId,
    // The same product in the same unit is the same row, which carries a tick across a rebuild.
    id: unit ? `${slug(input.name)}_${slug(unit)}` : slug(input.name),
    name: input.name,
    quantity: input.quantity?.toString() ?? null,
    unit,
    category: input.category,
    feedsRecipes: input.feedsRecipes ?? [],
    estCost: input.estCost?.toString() ?? null,
    haveAlready: input.haveAlready ?? false,
    storeId: routeToStore(routing, input.name, input.storeId),
    position,
  };
}

/**
 * An amount a person sets on a hand-added row is theirs, not the last build's. Clearing the
 * recipes a build named on it is what tells the next build to leave that amount alone.
 */
const feedsRecipesOnceEdited = sql`case when ${schema.shoppingListItems.source} = 'manual' then '{}'::text[] else ${schema.shoppingListItems.feedsRecipes} end`;

export async function listItems(householdId: string, planId: string, db: Queryable = defaultDb) {
  return db
    .select()
    .from(schema.shoppingListItems)
    .where(weekScope(householdId, planId))
    .orderBy(
      asc(schema.shoppingListItems.category),
      asc(schema.shoppingListItems.position),
      asc(schema.shoppingListItems.name),
    );
}

/**
 * The week `/shop` opens on, and its plan when it has one.
 *
 * This week wins over the latest plan as soon as it has items, planned or not. Otherwise what was
 * added ahead of planning would sit behind last week's list until the week is planned.
 */
export async function shoppingWeek(
  householdId: string,
  db: Database = defaultDb,
): Promise<{ planId: string; plan: Plan | undefined }> {
  const today = await householdToday(householdId, db);
  const thisWeek = isoWeekFor(today);
  const plan = await currentOrLatestPlan(householdId, db, today);

  if (plan === undefined || plan.id === thisWeek) {
    return { planId: thisWeek, plan };
  }

  const items = await listItems(householdId, thisWeek, db);

  return items.length > 0 ? { planId: thisWeek, plan: undefined } : { planId: plan.id, plan };
}

/**
 * Replace the plan's items, keeping what the shopper has done and what they added.
 *
 * Two things survive: `purchased` and `haveAlready` on any item still called for — because the row
 * is keyed on name and unit, so it is the same row rather than a re-matched one — and every
 * `manual` item, because a rebuild is about which recipes are scheduled and has no opinion on the
 * brown sugar you added yourself.
 */
export async function replaceItems(
  householdId: string,
  planId: string,
  inputs: ShoppingItemInput[],
  db: Database = defaultDb,
) {
  const routing = await storeRouting(householdId, db);
  const rows = inputs.map((input, index) => toRow(householdId, planId, input, index, routing));

  // Postgres refuses an ON CONFLICT DO UPDATE that would touch one row twice, so two inputs with
  // the same name and unit fail the whole write with an error that names nothing. Deciding how to
  // combine them is the caller's judgment, so this reports the collision rather than guessing at
  // a sum.
  const seen = new Set<string>();

  for (const row of rows) {
    if (seen.has(row.id)) {
      throw new DuplicateItemError(row.id);
    }

    seen.add(row.id);
  }

  return db.transaction(async (tx) => {
    // Locks the plan row, so the plan cannot be deleted while its items are being written.
    const [plan] = await tx
      .select({ id: schema.plans.id })
      .from(schema.plans)
      .where(and(eq(schema.plans.householdId, householdId), eq(schema.plans.id, planId)))
      .for("share");

    if (!plan) {
      throw new PlanNotFoundError(planId);
    }

    await tx.delete(schema.shoppingListItems).where(
      and(
        weekScope(householdId, planId),
        eq(schema.shoppingListItems.source, "plan"),
        notInArray(
          schema.shoppingListItems.id,
          rows.map((row) => row.id),
        ),
      ),
    );

    if (rows.length > 0) {
      await tx
        .insert(schema.shoppingListItems)
        .values(rows.map((row) => ({ ...row, source: "plan" as const })))
        .onConflictDoUpdate({
          target: ITEM_KEY,
          // `purchased` and `haveAlready` are absent on purpose: the shopper owns those, and a
          // rebuild must not send them back around the store or re-add something they have.
          set: {
            name: sql`excluded.name`,
            quantity: sql`excluded.quantity`,
            unit: sql`excluded.unit`,
            category: sql`excluded.category`,
            feedsRecipes: sql`excluded.feeds_recipes`,
            estCost: sql`excluded.est_cost`,
            storeId: sql`excluded.store_id`,
            position: sql`excluded.position`,
            updateTime: sql`now()`,
          },
        });
    }

    return listItems(householdId, planId, tx);
  });
}

/**
 * Add one item by hand. It survives every rebuild — that is what `manual` means.
 *
 * The week does not have to be planned yet.
 */
export async function addItem(
  householdId: string,
  planId: string,
  input: ShoppingItemInput,
  db: Database = defaultDb,
) {
  if (!parseIsoWeek(planId)) {
    throw new InvalidPlanIdError(planId);
  }

  const [position, routing] = await Promise.all([
    db.$count(schema.shoppingListItems, weekScope(householdId, planId)),
    storeRouting(householdId, db),
  ]);
  const row = toRow(householdId, planId, input, position, routing);

  const [item] = await db
    .insert(schema.shoppingListItems)
    .values({ ...row, source: "manual" })
    .onConflictDoUpdate({
      target: ITEM_KEY,
      // Adding something already on the list adjusts it rather than failing — a shopper asking
      // twice means "make sure this is on there", not "error".
      //
      // `source` is absent on purpose. Flipping a plan row to manual would orphan it: a rebuild
      // only deletes `plan` rows, so the item would outlive the recipe that called for it and
      // could never be removed again. A plan item stays the plan's, which is also what makes
      // "set haveAlready rather than deleting" still true of it.
      //
      // `estCost` is only overwritten by a caller who priced the item. A hand-added row carries
      // no cost, and letting that null land on a plan item would quietly drop it from the budget.
      //
      // `storeId` is absent too: the row is already on the list somewhere, and adding it again is
      // about how much rather than where.
      set: {
        name: row.name,
        quantity: row.quantity,
        unit: row.unit,
        category: row.category,
        feedsRecipes: feedsRecipesOnceEdited,
        estCost: sql`coalesce(excluded.est_cost, ${schema.shoppingListItems.estCost})`,
        updateTime: sql`now()`,
      },
    })
    .returning();

  return item;
}

export async function getItem(
  householdId: string,
  planId: string,
  id: string,
  db: Database = defaultDb,
) {
  const [item] = await db
    .select()
    .from(schema.shoppingListItems)
    .where(itemScope(householdId, planId, id));

  if (!item) {
    throw new ShoppingItemNotFoundError(id);
  }

  return item;
}

type ItemPatch = PgUpdateSetSource<typeof schema.shoppingListItems>;

async function patchItem(
  householdId: string,
  planId: string,
  id: string,
  patch: ItemPatch,
  db: Database,
) {
  const [item] = await db
    .update(schema.shoppingListItems)
    .set({ ...patch, updateTime: sql`now()` })
    .where(itemScope(householdId, planId, id))
    .returning();

  if (!item) {
    throw new ShoppingItemNotFoundError(id);
  }

  return item;
}

/**
 * Tick an item, or mark it as already owned.
 *
 * The most frequent write in the app, and it happens on a phone in a shop — so it updates one
 * row by id without reading first, and the caller can fire it optimistically.
 */
export async function updateItem(
  householdId: string,
  planId: string,
  id: string,
  fields: { purchased?: boolean; haveAlready?: boolean; quantity?: number | null },
  updateMask: string[],
  db: Database = defaultDb,
) {
  const patch: ItemPatch = {};

  if (updateMask.includes("purchased")) {
    patch.purchased = fields.purchased ?? false;
  }

  if (updateMask.includes("haveAlready")) {
    patch.haveAlready = fields.haveAlready ?? false;
  }

  if (updateMask.includes("quantity")) {
    patch.quantity = fields.quantity?.toString() ?? null;
    patch.feedsRecipes = feedsRecipesOnceEdited;
  }

  return patchItem(householdId, planId, id, patch, db);
}

/**
 * Put something the household thought it had back among the items to buy.
 *
 * Unticked only while the row is still marked as owned: a phone showing an old list must not untick
 * what the other shopper has since moved and bought.
 */
export async function needItem(
  householdId: string,
  planId: string,
  id: string,
  db: Database = defaultDb,
) {
  return patchItem(
    householdId,
    planId,
    id,
    {
      haveAlready: false,
      purchased: sql`${schema.shoppingListItems.purchased} and not ${schema.shoppingListItems.haveAlready}`,
    },
    db,
  );
}

/**
 * Remove an item you added yourself.
 *
 * A plan item cannot be deleted: a rebuild would re-add anything a recipe still calls for, so the
 * delete would look like it silently failed. `haveAlready` is how you drop one of those.
 */
export async function deleteItem(
  householdId: string,
  planId: string,
  id: string,
  db: Database = defaultDb,
) {
  const item = await getItem(householdId, planId, id, db);

  if (item.source !== "manual") {
    throw new ManualItemOnlyError(id);
  }

  await db.delete(schema.shoppingListItems).where(itemScope(householdId, planId, id));
}

/** What the list costs, ignoring what the shopper already has. */
export function estimatedTotal(items: ShoppingItem[]) {
  return items
    .filter((item) => !item.haveAlready)
    .reduce((total, item) => total + Number(item.estCost ?? 0), 0);
}
