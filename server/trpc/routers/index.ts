import "server-only";

import { schema } from "@server/db";
import { isCalendarDate } from "@server/lib/iso-week";
import {
  deleteConfigValue,
  getConfig,
  InvalidSettingError,
  setConfigValue,
  setConfigValues,
} from "@server/services/config";
import { createDayShare } from "@server/services/day-shares";
import {
  findLocations,
  KrogerNotConfiguredError,
  KrogerRejectedRequestError,
  KrogerUnavailableError,
} from "@server/services/kroger";
import { listHistory } from "@server/services/history";
import {
  deletePlanDay,
  getPlan,
  InvalidPlanIdError,
  movePlanDay,
  setPlanDay,
} from "@server/services/plans";
import { weekPlan } from "@server/services/week-plan";
import { listPrices } from "@server/services/prices";
import {
  PushNotConfiguredError,
  PushSubscriptionNotFoundError,
  sendTestPush,
  subscribeDevice,
  unsubscribeDevice,
  vapidPublicKey,
} from "@server/services/push";
import { getForecast } from "@server/services/weather";
import {
  addItem,
  deleteItem,
  estimatedTotal,
  listItems,
  needItem,
  shoppingWeek,
  updateItem,
} from "@server/services/shopping";
import {
  getRecipe,
  listIngredients,
  listRecipes,
  scaleRecipe,
  updateRecipe,
} from "@server/services/recipes";
import { createShare, deleteShare } from "@server/services/shares";
import {
  createStore,
  deleteIngredientStore,
  deleteStore,
  IngredientStoreNotFoundError,
  listIngredientStores,
  listStores,
  setIngredientStore,
  storeId,
  StoreExistsError,
  StoreNotFoundError,
  UnknownStoreError,
  updateStore,
} from "@server/services/stores";
import {
  addWeekNote,
  BlankNoteError,
  DateOutsideWeekError,
  deleteWeekNote,
  InvalidWeekIdError,
  listWeekNotes,
  updateWeekNote,
  WeekNoteNotFoundError,
} from "@server/services/week-notes";
import { TRPCError } from "@trpc/server";

import { z } from "zod";

import { protectedProcedure, router } from "../init";

/** The caller's mistake, so a 400 or 404 rather than the 500 tRPC gives any thrown error. */
function rejectBadNote(error: unknown): never {
  if (error instanceof WeekNoteNotFoundError) {
    throw new TRPCError({ code: "NOT_FOUND", message: error.message, cause: error });
  }

  if (
    error instanceof InvalidWeekIdError ||
    error instanceof DateOutsideWeekError ||
    error instanceof BlankNoteError
  ) {
    throw new TRPCError({ code: "BAD_REQUEST", message: error.message, cause: error });
  }

  throw error;
}

/** The same mapping for a shopping item: a week that is not one, or a bad store. */
function rejectBadItem(error: unknown): never {
  if (error instanceof InvalidPlanIdError) {
    throw new TRPCError({ code: "BAD_REQUEST", message: error.message, cause: error });
  }

  return rejectBadStore(error);
}

/** The same mapping for stores: a name taken, or a store that is not there. */
function rejectBadStore(error: unknown): never {
  if (error instanceof StoreExistsError) {
    throw new TRPCError({ code: "CONFLICT", message: error.message, cause: error });
  }

  if (error instanceof StoreNotFoundError || error instanceof IngredientStoreNotFoundError) {
    throw new TRPCError({ code: "NOT_FOUND", message: error.message, cause: error });
  }

  if (error instanceof UnknownStoreError) {
    throw new TRPCError({ code: "BAD_REQUEST", message: error.message, cause: error });
  }

  throw error;
}

function rejectBadSetting(error: unknown): never {
  if (error instanceof InvalidSettingError) {
    throw new TRPCError({ code: "BAD_REQUEST", message: error.message, cause: error });
  }

  throw error;
}

function rejectPushFailure(error: unknown): never {
  if (error instanceof PushNotConfiguredError) {
    throw new TRPCError({ code: "PRECONDITION_FAILED", message: error.message, cause: error });
  }

  if (error instanceof PushSubscriptionNotFoundError) {
    throw new TRPCError({ code: "NOT_FOUND", message: error.message, cause: error });
  }

  throw error;
}

/** The three cases the REST route tells apart: fix the deployment, fix the request, or retry. */
function rejectKrogerFailure(error: unknown): never {
  if (error instanceof KrogerNotConfiguredError) {
    throw new TRPCError({ code: "PRECONDITION_FAILED", message: error.message, cause: error });
  }

  if (error instanceof KrogerRejectedRequestError) {
    throw new TRPCError({ code: "BAD_REQUEST", message: error.message, cause: error });
  }

  if (error instanceof KrogerUnavailableError) {
    throw new TRPCError({ code: "SERVICE_UNAVAILABLE", message: error.message, cause: error });
  }

  throw error;
}

const AisleSchema = z.enum(schema.ingredientCategory.enumValues);

/**
 * The application router. Every procedure the client can call is reachable from here, and its
 * *type* is what gives the browser end-to-end type safety with no code generation step.
 *
 * Procedures delegate to `server/services/*` and decide nothing themselves — see the note in
 * `server/services/config.ts`.
 */
export const appRouter = router({
  config: router({
    get: protectedProcedure.query(({ ctx }) => getConfig(ctx.householdId, ctx.db)),
    set: protectedProcedure
      .input(z.object({ key: z.string().min(1), value: z.string() }))
      .mutation(({ ctx, input }) =>
        setConfigValue(ctx.householdId, input.key, input.value, ctx.db).catch(rejectBadSetting),
      ),
    setValues: protectedProcedure
      .input(z.object({ values: z.record(z.string().min(1), z.string()) }))
      .mutation(({ ctx, input }) =>
        setConfigValues(ctx.householdId, input.values, ctx.db).catch(rejectBadSetting),
      ),
    delete: protectedProcedure
      .input(z.object({ key: z.string().min(1) }))
      .mutation(({ ctx, input }) => deleteConfigValue(ctx.householdId, input.key, ctx.db)),
  }),
  kroger: router({
    findLocations: protectedProcedure
      .input(z.object({ zipCode: z.string().regex(/^\d{5}$/, "Enter a 5-digit ZIP code.") }))
      .query(({ ctx, input }) =>
        findLocations(ctx.householdId, { zipCode: input.zipCode }).catch(rejectKrogerFailure),
      ),
  }),
  /**
   * This device's Web Push subscription. A device is named by its endpoint, and the household is
   * always the session's, never the request's.
   */
  push: router({
    vapidPublicKey: protectedProcedure.query(() => vapidPublicKey()),
    subscribe: protectedProcedure
      .input(
        z.object({
          endpoint: z.url({ protocol: /^https$/ }).max(2048),
          keys: z.object({
            p256dh: z.string().min(1).max(256),
            auth: z.string().min(1).max(256),
          }),
        }),
      )
      .mutation(({ ctx, input }) => subscribeDevice(ctx.householdId, input, ctx.db)),
    unsubscribe: protectedProcedure
      .input(z.object({ endpoint: z.string().min(1) }))
      .mutation(({ ctx, input }) => unsubscribeDevice(ctx.householdId, input.endpoint, ctx.db)),
    sendTest: protectedProcedure
      .input(z.object({ endpoint: z.string().min(1) }))
      .mutation(({ ctx, input }) =>
        sendTestPush(ctx.householdId, input.endpoint, ctx.db).catch(rejectPushFailure),
      ),
  }),
  mealHistory: router({
    list: protectedProcedure
      .input(z.object({ withinDays: z.number().int().positive().optional() }).optional())
      .query(({ ctx, input }) =>
        listHistory(ctx.householdId, { withinDays: input?.withinDays }, ctx.db),
      ),
  }),
  prices: router({
    list: protectedProcedure.query(({ ctx }) => listPrices(ctx.householdId, ctx.db)),
  }),
  weather: router({
    get: protectedProcedure
      .input(
        z.object({ location: z.string().optional(), days: z.number().int().optional() }).optional(),
      )
      .query(({ ctx, input }) => getForecast(ctx.householdId, input ?? {}, ctx.db)),
  }),
  shoppingList: router({
    get: protectedProcedure
      .input(z.object({ planId: z.string().min(1) }))
      .query(async ({ ctx, input }) => {
        const items = await listItems(ctx.householdId, input.planId, ctx.db);

        return { items, estimatedTotal: estimatedTotal(items) };
      }),
    /** What the /shop screen loads: the week to shop for, and its list. */
    current: protectedProcedure.query(async ({ ctx }) => {
      const { planId, plan } = await shoppingWeek(ctx.householdId, ctx.db);
      const items = await listItems(ctx.householdId, planId, ctx.db);

      return {
        planId,
        budgetTarget: plan?.budgetTarget ? Number(plan.budgetTarget) : null,
        items,
        estimatedTotal: estimatedTotal(items),
      };
    }),
    /** Something the shopper is out of, which no recipe called for. */
    addItem: protectedProcedure
      .input(
        z.object({
          planId: z.string().min(1),
          itemName: z.string().min(1).max(120),
          quantity: z.number().positive().max(9999).nullable(),
          unit: z.string().min(1).max(120).nullable().optional(),
          estCost: z.number().nonnegative().max(99999).nullable().optional(),
          category: AisleSchema,
          storeId: z.string().min(1).nullable().optional(),
        }),
      )
      .mutation(({ ctx, input }) =>
        addItem(
          ctx.householdId,
          input.planId,
          {
            name: input.itemName,
            quantity: input.quantity,
            unit: input.unit,
            category: input.category,
            estCost: input.estCost,
            storeId: input.storeId,
          },
          ctx.db,
        ).catch(rejectBadItem),
      ),
    /** Only a manual item — the service refuses a plan item, which a rebuild would re-add. */
    deleteItem: protectedProcedure
      .input(z.object({ planId: z.string().min(1), itemId: z.string().min(1) }))
      .mutation(({ ctx, input }) =>
        deleteItem(ctx.householdId, input.planId, input.itemId, ctx.db),
      ),
    /** Buy more of a manual item. A plan item gets an extra row instead, which a rebuild keeps. */
    setQuantity: protectedProcedure
      .input(
        z.object({
          planId: z.string().min(1),
          itemId: z.string().min(1),
          quantity: z.number().positive().max(9999),
        }),
      )
      .mutation(({ ctx, input }) =>
        updateItem(
          ctx.householdId,
          input.planId,
          input.itemId,
          { quantity: input.quantity },
          ["quantity"],
          ctx.db,
        ),
      ),
    // The optimistic toggle the /shop screen fires on every tap.
    setPurchased: protectedProcedure
      .input(
        z.object({
          planId: z.string().min(1),
          itemId: z.string().min(1),
          purchased: z.boolean(),
        }),
      )
      .mutation(({ ctx, input }) =>
        updateItem(
          ctx.householdId,
          input.planId,
          input.itemId,
          { purchased: input.purchased },
          ["purchased"],
          ctx.db,
        ),
      ),
    needItem: protectedProcedure
      .input(z.object({ planId: z.string().min(1), itemId: z.string().min(1) }))
      .mutation(({ ctx, input }) => needItem(ctx.householdId, input.planId, input.itemId, ctx.db)),
  }),
  stores: router({
    list: protectedProcedure.query(({ ctx }) => listStores(ctx.householdId, ctx.db)),
    /** The id is the name's slug, so the settings screen never asks for one. */
    create: protectedProcedure
      .input(
        z.object({
          name: z.string().trim().min(1).max(80),
          notes: z.string().max(1000).nullable().optional(),
          primary: z.boolean().optional(),
        }),
      )
      .mutation(({ ctx, input }) =>
        createStore(ctx.householdId, storeId(input.name), input, ctx.db).catch(rejectBadStore),
      ),
    update: protectedProcedure
      .input(
        z.object({
          storeId: z.string().min(1),
          name: z.string().trim().min(1).max(80).optional(),
          notes: z.string().max(1000).nullable().optional(),
          primary: z.boolean().optional(),
        }),
      )
      .mutation(({ ctx, input }) => {
        const { storeId: id, ...fields } = input;
        // The mask is the fields the caller sent, so the form can save notes without a name.
        const mask = Object.entries(fields)
          .filter(([, value]) => value !== undefined)
          .map(([field]) => field);

        return updateStore(ctx.householdId, id, fields, mask, ctx.db).catch(rejectBadStore);
      }),
    remove: protectedProcedure
      .input(z.object({ storeId: z.string().min(1) }))
      .mutation(({ ctx, input }) =>
        deleteStore(ctx.householdId, input.storeId, ctx.db).catch(rejectBadStore),
      ),
  }),
  ingredientStores: router({
    list: protectedProcedure.query(({ ctx }) => listIngredientStores(ctx.householdId, ctx.db)),
    set: protectedProcedure
      .input(
        z.object({
          name: z.string().trim().min(1).max(120),
          storeId: z.string().min(1),
          only: z.boolean(),
        }),
      )
      .mutation(({ ctx, input }) =>
        setIngredientStore(ctx.householdId, input, ctx.db).catch(rejectBadStore),
      ),
    remove: protectedProcedure
      .input(z.object({ ingredientId: z.string().min(1) }))
      .mutation(({ ctx, input }) =>
        deleteIngredientStore(ctx.householdId, input.ingredientId, ctx.db).catch(rejectBadStore),
      ),
  }),
  plans: router({
    get: protectedProcedure
      .input(z.object({ planId: z.string().min(1) }))
      .query(({ ctx, input }) => getPlan(ctx.householdId, input.planId, ctx.db)),
    /** What the /plan page loads: seven dates with their recipes named and priced. */
    week: protectedProcedure
      .input(z.object({ planId: z.string().min(1) }))
      .query(({ ctx, input }) => weekPlan(ctx.householdId, input.planId, ctx.db)),
    setDay: protectedProcedure
      .input(
        z.object({
          planId: z.string().min(1),
          date: z.string().min(1),
          servings: z.number().int().positive().max(500),
          status: z.string().min(1).optional(),
          notes: z.string().nullable().optional(),
          main: z.string().nullable().optional(),
          side: z.string().nullable().optional(),
          extras: z.array(z.string().min(1)).optional(),
        }),
      )
      .mutation(({ ctx, input }) => {
        const { planId, date, ...day } = input;

        return setPlanDay(ctx.householdId, planId, date, "dinner", day, ctx.db);
      }),
    clearDay: protectedProcedure
      .input(z.object({ planId: z.string().min(1), date: z.string().min(1) }))
      .mutation(({ ctx, input }) =>
        deletePlanDay(ctx.householdId, input.planId, input.date, "dinner", {}, ctx.db),
      ),
    moveDay: protectedProcedure
      .input(
        z.object({
          planId: z.string().min(1),
          from: z.string().min(1),
          to: z.string().min(1),
        }),
      )
      .mutation(({ ctx, input }) =>
        movePlanDay(ctx.householdId, input.planId, input.from, input.to, "dinner", ctx.db),
      ),
    shareDay: protectedProcedure
      .input(z.object({ date: z.string().refine(isCalendarDate, "not a calendar date") }))
      .mutation(({ ctx, input }) => createDayShare(ctx.householdId, input.date, ctx.db)),
  }),
  weekNotes: router({
    list: protectedProcedure
      .input(z.object({ weekId: z.string().min(1) }))
      .query(({ ctx, input }) =>
        listWeekNotes(ctx.householdId, input.weekId, ctx.db).catch(rejectBadNote),
      ),
    add: protectedProcedure
      .input(
        z.object({
          weekId: z.string().min(1),
          date: z.string().nullable().optional(),
          body: z.string(),
        }),
      )
      .mutation(({ ctx, input }) => {
        const { weekId, ...note } = input;

        return addWeekNote(ctx.householdId, weekId, note, ctx.db).catch(rejectBadNote);
      }),
    update: protectedProcedure
      .input(
        z.object({
          weekId: z.string().min(1),
          noteId: z.string().min(1),
          date: z.string().nullable().optional(),
          body: z.string().optional(),
        }),
      )
      .mutation(({ ctx, input }) => {
        const { weekId, noteId, ...update } = input;

        return updateWeekNote(ctx.householdId, weekId, noteId, update, ctx.db).catch(rejectBadNote);
      }),
    remove: protectedProcedure
      .input(z.object({ weekId: z.string().min(1), noteId: z.string().min(1) }))
      .mutation(({ ctx, input }) =>
        deleteWeekNote(ctx.householdId, input.weekId, input.noteId, ctx.db).catch(rejectBadNote),
      ),
  }),
  recipes: router({
    list: protectedProcedure
      .input(z.object({ pageSize: z.number().int().positive().max(200).optional() }).optional())
      .query(({ ctx, input }) =>
        listRecipes(ctx.householdId, { pageSize: input?.pageSize }, ctx.db),
      ),
    get: protectedProcedure
      .input(z.object({ recipeId: z.string().min(1) }))
      .query(({ ctx, input }) => getRecipe(ctx.householdId, input.recipeId, ctx.db)),
    ingredients: protectedProcedure
      .input(z.object({ recipeId: z.string().min(1) }))
      .query(({ ctx, input }) => listIngredients(ctx.householdId, input.recipeId, ctx.db)),
    /** The cook view's scale control. Writes nothing — the stored recipe keeps its servings. */
    scale: protectedProcedure
      .input(
        z.object({
          recipeId: z.string().min(1),
          // Halves, not whole servings only: the cook view offers ½×, so a 5-serving recipe halves
          // to 2.5.
          targetServings: z.number().multipleOf(0.5).positive().max(500),
        }),
      )
      .query(({ ctx, input }) =>
        scaleRecipe(ctx.householdId, input.recipeId, input.targetServings, ctx.db),
      ),
    setRating: protectedProcedure
      .input(
        z.object({
          recipeId: z.string().min(1),
          rating: z.number().int().min(1).max(5).nullable(),
        }),
      )
      .mutation(({ ctx, input }) =>
        updateRecipe(
          ctx.householdId,
          input.recipeId,
          ["rating"],
          { rating: input.rating },
          undefined,
          ctx.db,
        ),
      ),
    setNotes: protectedProcedure
      .input(z.object({ recipeId: z.string().min(1), notes: z.array(z.string()) }))
      .mutation(({ ctx, input }) =>
        updateRecipe(
          ctx.householdId,
          input.recipeId,
          ["notes"],
          { notes: input.notes },
          undefined,
          ctx.db,
        ),
      ),
    setPrepAhead: protectedProcedure
      .input(z.object({ recipeId: z.string().min(1), prepAhead: z.array(z.string()) }))
      .mutation(({ ctx, input }) =>
        updateRecipe(
          ctx.householdId,
          input.recipeId,
          ["prepAhead"],
          { prepAhead: input.prepAhead },
          undefined,
          ctx.db,
        ),
      ),
    share: protectedProcedure
      .input(z.object({ recipeId: z.string().min(1) }))
      .mutation(({ ctx, input }) => createShare(ctx.householdId, input.recipeId, ctx.db)),
    revokeShare: protectedProcedure
      .input(z.object({ recipeId: z.string().min(1), token: z.string().min(1) }))
      .mutation(({ ctx, input }) =>
        deleteShare(ctx.householdId, input.recipeId, input.token, ctx.db),
      ),
  }),
});

export type AppRouter = typeof appRouter;
