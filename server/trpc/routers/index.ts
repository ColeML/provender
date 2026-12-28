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
import { deletePlanDay, InvalidPlanIdError, movePlanDay, setPlanDay } from "@server/services/plans";
import { listPrices } from "@server/services/prices";
import {
  PushNotConfiguredError,
  PushSubscriptionNotFoundError,
  sendTestPush,
  subscribeDevice,
  unsubscribeDevice,
  vapidPublicKey,
} from "@server/services/push";
import { addItem, deleteItem, needItem, updateItem } from "@server/services/shopping";
import { listRecipes, scaleRecipe, updateRecipe } from "@server/services/recipes";
import { createShare, deleteShare } from "@server/services/shares";
import {
  createStore,
  deleteIngredientStore,
  deleteStore,
  IngredientStoreNotFoundError,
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
  updateWeekNote,
  WeekNoteNotFoundError,
} from "@server/services/week-notes";
import { TRPCError } from "@trpc/server";
import { z } from "zod";

import { protectedProcedure, router } from "../init";

const ERROR_CODES = new Map<unknown, TRPCError["code"]>([
  [WeekNoteNotFoundError, "NOT_FOUND"],
  [InvalidWeekIdError, "BAD_REQUEST"],
  [DateOutsideWeekError, "BAD_REQUEST"],
  [BlankNoteError, "BAD_REQUEST"],
  [InvalidPlanIdError, "BAD_REQUEST"],
  [StoreExistsError, "CONFLICT"],
  [StoreNotFoundError, "NOT_FOUND"],
  [IngredientStoreNotFoundError, "NOT_FOUND"],
  [UnknownStoreError, "BAD_REQUEST"],
  [InvalidSettingError, "BAD_REQUEST"],
  [PushNotConfiguredError, "PRECONDITION_FAILED"],
  [PushSubscriptionNotFoundError, "NOT_FOUND"],
  // The page tells these three apart: fix the deployment, fix the request, or retry.
  [KrogerNotConfiguredError, "PRECONDITION_FAILED"],
  [KrogerRejectedRequestError, "BAD_REQUEST"],
  [KrogerUnavailableError, "SERVICE_UNAVAILABLE"],
]);

/**
 * Turn an expected service error into its tRPC code rather than the 500 tRPC gives any thrown error.
 *
 * Attached per procedure rather than as middleware, so a procedure without it still answers and logs
 * one of these as a 500.
 */
function rejectKnown(error: unknown): never {
  const code = error instanceof Error && ERROR_CODES.get(error.constructor);

  if (code) {
    throw new TRPCError({ code, message: error.message, cause: error });
  }

  throw error;
}

const AisleSchema = z.enum(schema.ingredientCategory.enumValues);

const ItemKey = z.object({ planId: z.string().min(1), itemId: z.string().min(1) });
const RecipeKey = z.object({ recipeId: z.string().min(1) });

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
        setConfigValue(ctx.householdId, input.key, input.value, ctx.db).catch(rejectKnown),
      ),
    setValues: protectedProcedure
      .input(z.object({ values: z.record(z.string().min(1), z.string()) }))
      .mutation(({ ctx, input }) =>
        setConfigValues(ctx.householdId, input.values, ctx.db).catch(rejectKnown),
      ),
    delete: protectedProcedure
      .input(z.object({ key: z.string().min(1) }))
      .mutation(({ ctx, input }) => deleteConfigValue(ctx.householdId, input.key, ctx.db)),
  }),
  kroger: router({
    findLocations: protectedProcedure
      .input(z.object({ zipCode: z.string().regex(/^\d{5}$/, "Enter a 5-digit ZIP code.") }))
      .query(({ ctx, input }) => findLocations(ctx.householdId, input).catch(rejectKnown)),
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
        sendTestPush(ctx.householdId, input.endpoint, ctx.db).catch(rejectKnown),
      ),
  }),
  prices: router({
    list: protectedProcedure.query(({ ctx }) => listPrices(ctx.householdId, ctx.db)),
  }),
  shoppingList: router({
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
      .mutation(({ ctx, input: { planId, itemName: name, ...item } }) =>
        addItem(ctx.householdId, planId, { name, ...item }, ctx.db).catch(rejectKnown),
      ),
    /** Only a manual item — the service refuses a plan item, which a rebuild would re-add. */
    deleteItem: protectedProcedure
      .input(ItemKey)
      .mutation(({ ctx, input }) =>
        deleteItem(ctx.householdId, input.planId, input.itemId, ctx.db),
      ),
    /** Buy more of a manual item. A plan item gets an extra row instead, which a rebuild keeps. */
    setQuantity: protectedProcedure
      .input(ItemKey.extend({ quantity: z.number().positive().max(9999) }))
      .mutation(({ ctx, input }) =>
        updateItem(ctx.householdId, input.planId, input.itemId, input, ["quantity"], ctx.db),
      ),
    // The optimistic toggle the /shop screen fires on every tap.
    setPurchased: protectedProcedure
      .input(ItemKey.extend({ purchased: z.boolean() }))
      .mutation(({ ctx, input }) =>
        updateItem(ctx.householdId, input.planId, input.itemId, input, ["purchased"], ctx.db),
      ),
    needItem: protectedProcedure
      .input(ItemKey)
      .mutation(({ ctx, input }) => needItem(ctx.householdId, input.planId, input.itemId, ctx.db)),
  }),
  stores: router({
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
        createStore(ctx.householdId, storeId(input.name), input, ctx.db).catch(rejectKnown),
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

        return updateStore(ctx.householdId, id, fields, mask, ctx.db).catch(rejectKnown);
      }),
    remove: protectedProcedure
      .input(z.object({ storeId: z.string().min(1) }))
      .mutation(({ ctx, input }) =>
        deleteStore(ctx.householdId, input.storeId, ctx.db).catch(rejectKnown),
      ),
  }),
  ingredientStores: router({
    set: protectedProcedure
      .input(
        z.object({
          name: z.string().trim().min(1).max(120),
          storeId: z.string().min(1),
          only: z.boolean(),
        }),
      )
      .mutation(({ ctx, input }) =>
        setIngredientStore(ctx.householdId, input, ctx.db).catch(rejectKnown),
      ),
    remove: protectedProcedure
      .input(z.object({ ingredientId: z.string().min(1) }))
      .mutation(({ ctx, input }) =>
        deleteIngredientStore(ctx.householdId, input.ingredientId, ctx.db).catch(rejectKnown),
      ),
  }),
  plans: router({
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
      .mutation(({ ctx, input: { planId, date, ...day } }) =>
        setPlanDay(ctx.householdId, planId, date, "dinner", day, ctx.db),
      ),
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
    add: protectedProcedure
      .input(
        z.object({
          weekId: z.string().min(1),
          date: z.string().nullable().optional(),
          body: z.string(),
        }),
      )
      .mutation(({ ctx, input: { weekId, ...note } }) =>
        addWeekNote(ctx.householdId, weekId, note, ctx.db).catch(rejectKnown),
      ),
    update: protectedProcedure
      .input(
        z.object({
          weekId: z.string().min(1),
          noteId: z.string().min(1),
          date: z.string().nullable().optional(),
          body: z.string().optional(),
        }),
      )
      .mutation(({ ctx, input: { weekId, noteId, ...update } }) =>
        updateWeekNote(ctx.householdId, weekId, noteId, update, ctx.db).catch(rejectKnown),
      ),
    remove: protectedProcedure
      .input(z.object({ weekId: z.string().min(1), noteId: z.string().min(1) }))
      .mutation(({ ctx, input }) =>
        deleteWeekNote(ctx.householdId, input.weekId, input.noteId, ctx.db).catch(rejectKnown),
      ),
  }),
  recipes: router({
    list: protectedProcedure
      .input(z.object({ pageSize: z.number().int().positive().max(200).optional() }).optional())
      .query(({ ctx, input }) => listRecipes(ctx.householdId, input, ctx.db)),
    /** The cook view's scale control. Writes nothing — the stored recipe keeps its servings. */
    scale: protectedProcedure
      .input(
        RecipeKey.extend({
          // Halves, not whole servings only: the cook view offers ½×, so a 5-serving recipe halves
          // to 2.5.
          targetServings: z.number().multipleOf(0.5).positive().max(500),
        }),
      )
      .query(({ ctx, input }) =>
        scaleRecipe(ctx.householdId, input.recipeId, input.targetServings, ctx.db),
      ),
    setRating: protectedProcedure
      .input(RecipeKey.extend({ rating: z.number().int().min(1).max(5).nullable() }))
      .mutation(({ ctx, input }) =>
        updateRecipe(ctx.householdId, input.recipeId, ["rating"], input, undefined, ctx.db),
      ),
    setNotes: protectedProcedure
      .input(RecipeKey.extend({ notes: z.array(z.string()) }))
      .mutation(({ ctx, input }) =>
        updateRecipe(ctx.householdId, input.recipeId, ["notes"], input, undefined, ctx.db),
      ),
    setPrepAhead: protectedProcedure
      .input(RecipeKey.extend({ prepAhead: z.array(z.string()) }))
      .mutation(({ ctx, input }) =>
        updateRecipe(ctx.householdId, input.recipeId, ["prepAhead"], input, undefined, ctx.db),
      ),
    share: protectedProcedure
      .input(RecipeKey)
      .mutation(({ ctx, input }) => createShare(ctx.householdId, input.recipeId, ctx.db)),
    revokeShare: protectedProcedure
      .input(RecipeKey.extend({ token: z.string().min(1) }))
      .mutation(({ ctx, input }) =>
        deleteShare(ctx.householdId, input.recipeId, input.token, ctx.db),
      ),
  }),
});

export type AppRouter = typeof appRouter;
