import "server-only";

import { db as defaultDb, schema, type Database, type Queryable } from "@server/db";
import { and, desc, eq, gte, sql } from "drizzle-orm";

import { isCalendarDate } from "@server/lib/iso-week";
import { DEFAULT_NO_REPEAT_DAYS } from "@server/lib/settings";

import { getConfig } from "./config";
import { dayKey, InvalidDateError, PlanDayNotFoundError, type MealSlot } from "./plans";

/**
 * What was planned, and how it turned out.
 *
 * `householdId` is the required first parameter on every exported function — see the note in
 * `server/services/recipes.ts`.
 */

export type MealHistoryEntry = typeof schema.mealHistory.$inferSelect;

export interface MealHistoryInput {
  date: string;
  recipeId: string;
  title: string;
  mealSlot?: MealSlot;
  notes?: string | null;
  /** Links the entry to the day that scheduled it, so clearing that day clears this too. */
  planId?: string | null;
}

export class MealHistoryNotFoundError extends Error {
  constructor(readonly id: string) {
    super(`No history entry named ${id}`);
  }
}

/** `<date>-<recipeId>`, so re-planning the same dish on the same day updates rather than duplicates. */
export function historyId(date: string, recipeId: string) {
  return `${date}-${recipeId}`;
}

function entryKey(householdId: string, id: string) {
  return and(eq(schema.mealHistory.householdId, householdId), eq(schema.mealHistory.id, id));
}

/** The entries one planned day scheduled. An entry detached from its day is not among them. */
export function scheduledBy(householdId: string, planId: string, date: string, mealSlot: MealSlot) {
  return and(
    eq(schema.mealHistory.householdId, householdId),
    eq(schema.mealHistory.planId, planId),
    eq(schema.mealHistory.planDate, date),
    eq(schema.mealHistory.planMealSlot, mealSlot),
  );
}

export async function recordMeal(
  householdId: string,
  input: MealHistoryInput,
  db: Queryable = defaultDb,
) {
  // Checked here rather than left to the date column, which fails inside the driver with a
  // Postgres range error the handlers cannot map to a 400.
  if (!isCalendarDate(input.date)) {
    throw new InvalidDateError(input.date);
  }

  const mealSlot = input.mealSlot ?? "dinner";
  const planId = input.planId ?? null;

  if (planId) {
    // The link is a foreign key to the day, so a day that is not there fails in the driver. Asking
    // first turns that into a 404 that names the missing day.
    const [day] = await db
      .select({ date: schema.planDays.date })
      .from(schema.planDays)
      .where(dayKey(schema.planDays, householdId, planId, input.date, mealSlot));

    if (!day) {
      throw new PlanDayNotFoundError(input.date, mealSlot);
    }
  }

  const fields = {
    title: input.title,
    mealSlot,
    // Left undefined when the caller sent none, so a re-plan keeps the notes already there.
    notes: input.notes,
    planId,
    planDate: planId ? input.date : null,
    planMealSlot: planId ? mealSlot : null,
  };

  const [entry] = await db
    .insert(schema.mealHistory)
    .values({
      householdId,
      id: historyId(input.date, input.recipeId),
      date: input.date,
      recipeId: input.recipeId,
      ...fields,
    })
    .onConflictDoUpdate({
      target: [schema.mealHistory.householdId, schema.mealHistory.id],
      set: { ...fields, updateTime: sql`now()` },
    })
    .returning();

  return entry;
}

export interface ListHistoryOptions {
  /** Only entries planned within this many days. Defaults to Config's `no_repeat_days`. */
  withinDays?: number;
}

export async function listHistory(
  householdId: string,
  options: ListHistoryOptions = {},
  db: Database = defaultDb,
) {
  const days = options.withinDays ?? (await resolveNoRepeatDays(householdId, db));
  const since = new Date();

  since.setUTCDate(since.getUTCDate() - days);

  return db
    .select()
    .from(schema.mealHistory)
    .where(
      and(
        eq(schema.mealHistory.householdId, householdId),
        gte(schema.mealHistory.date, since.toISOString().slice(0, 10)),
      ),
    )
    .orderBy(desc(schema.mealHistory.date));
}

export async function resolveNoRepeatDays(householdId: string, db: Database) {
  const configured = Number((await getConfig(householdId, db)).no_repeat_days);

  return Number.isFinite(configured) && configured > 0 ? configured : DEFAULT_NO_REPEAT_DAYS;
}

export async function getHistoryEntry(householdId: string, id: string, db: Database = defaultDb) {
  const [entry] = await db.select().from(schema.mealHistory).where(entryKey(householdId, id));

  if (!entry) {
    throw new MealHistoryNotFoundError(id);
  }

  return entry;
}

export async function annotateMeal(
  householdId: string,
  id: string,
  fields: { notes?: string | null },
  updateMask: string[],
  db: Database = defaultDb,
) {
  const [entry] = await db
    .update(schema.mealHistory)
    .set({
      notes: updateMask.includes("notes") ? (fields.notes ?? null) : undefined,
      updateTime: sql`now()`,
    })
    .where(entryKey(householdId, id))
    .returning();

  if (!entry) {
    throw new MealHistoryNotFoundError(id);
  }

  return entry;
}

/** Forget a meal, so a dinner that was planned and then skipped stops blocking itself. */
export async function deleteHistoryEntry(
  householdId: string,
  id: string,
  db: Database = defaultDb,
) {
  const deleted = await db
    .delete(schema.mealHistory)
    .where(entryKey(householdId, id))
    .returning({ id: schema.mealHistory.id });

  if (deleted.length === 0) {
    throw new MealHistoryNotFoundError(id);
  }
}

/** Detach every history entry a day scheduled, so clearing the day leaves them behind. */
export async function detachHistoryFromDay(
  householdId: string,
  planId: string,
  date: string,
  mealSlot: MealSlot,
  db: Queryable = defaultDb,
) {
  await db
    .update(schema.mealHistory)
    .set({ planId: null, planDate: null, planMealSlot: null })
    .where(scheduledBy(householdId, planId, date, mealSlot));
}
