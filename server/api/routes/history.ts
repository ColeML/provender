import type { ApiEnv } from "@server/api/middleware/bearer";
import { DateSchema, DELETED, jsonBody, MealSlotSchema, ok } from "@server/api/schemas";
import { maskFields } from "@server/api/update-mask";
import {
  deleteHistoryEntry,
  getHistoryEntry,
  listHistory,
  annotateMeal,
  recordMeal,
  type MealHistoryEntry,
} from "@server/services/history";
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";

function toResource(entry: MealHistoryEntry) {
  return {
    name: `mealHistory/${entry.id}`,
    entryId: entry.id,
    date: entry.date,
    recipeId: entry.recipeId,
    title: entry.title,
    mealSlot: entry.mealSlot,
    notes: entry.notes,
    planId: entry.planId,
    createTime: entry.createTime.toISOString(),
    updateTime: entry.updateTime.toISOString(),
  };
}

const EntrySchema = z
  .object({
    name: z.string().openapi({ example: "mealHistory/2026-08-31-fajitas" }),
    entryId: z.string(),
    date: z.string(),
    recipeId: z.string().nullable(),
    title: z.string(),
    mealSlot: MealSlotSchema,
    notes: z.string().nullable(),
    planId: z.string().nullable(),
    createTime: z.string(),
    updateTime: z.string(),
  })
  .openapi("MealHistoryEntry");

const EntryParam = z.object({
  entry: z.string().min(1).openapi({ example: "2026-08-31-fajitas" }),
});

const AnnotationSchema = z.object({ notes: z.string().nullish() });

export const historyRoutes = new OpenAPIHono<ApiEnv>();

historyRoutes.openapi(
  createRoute({
    method: "get",
    path: "/mealHistory",
    summary: "List meals planned recently",
    description:
      "Records what was *planned*, not what was eaten. A dish here may never have been cooked, " +
      "so treat repeat-avoidance as a suggestion the caller can override.",
    request: {
      query: z.object({
        withinDays: z.coerce.number().int().positive().max(3650).optional(),
      }),
    },
    responses: { 200: ok("Entries, newest first", z.object({ entries: z.array(EntrySchema) })) },
  }),
  async (c) => {
    const entries = await listHistory(c.get("householdId"), c.req.valid("query"));

    return c.json({ entries: entries.map(toResource) }, 200);
  },
);

historyRoutes.openapi(
  createRoute({
    method: "post",
    path: "/mealHistory",
    summary: "Record a planned meal",
    description:
      "Only mains are recorded — sides may repeat freely. That rule lives with the caller, so " +
      "that a meal cooked without a plan can still be recorded.",
    request: {
      body: jsonBody(
        z.object({
          date: DateSchema,
          recipeId: z.string().min(1),
          title: z.string().min(1),
          mealSlot: MealSlotSchema.optional(),
          notes: z.string().nullish(),
          planId: z.string().nullish(),
        }),
      ),
    },
    responses: {
      200: ok("The entry", EntrySchema),
      400: { description: "The date is not a calendar date" },
      404: { description: "The linked plan day does not exist" },
    },
  }),
  async (c) => c.json(toResource(await recordMeal(c.get("householdId"), c.req.valid("json"))), 200),
);

historyRoutes.openapi(
  createRoute({
    method: "get",
    path: "/mealHistory/{entry}",
    summary: "Get one entry",
    request: { params: EntryParam },
    responses: { 200: ok("The entry", EntrySchema), 404: { description: "No such entry" } },
  }),
  async (c) => {
    const { entry } = c.req.valid("param");

    return c.json(toResource(await getHistoryEntry(c.get("householdId"), entry)), 200);
  },
);

historyRoutes.openapi(
  createRoute({
    method: "patch",
    path: "/mealHistory/{entry}",
    summary: "Annotate a meal",
    request: {
      params: EntryParam,
      query: z.object({ updateMask: z.string().min(1).openapi({ example: "notes" }) }),
      body: jsonBody(AnnotationSchema),
    },
    responses: {
      200: ok("The entry", EntrySchema),
      400: { description: "The update mask names an unknown field" },
      404: { description: "No such entry" },
    },
  }),
  async (c) => {
    const { entry } = c.req.valid("param");
    const { updateMask } = c.req.valid("query");
    const fields = maskFields(updateMask, AnnotationSchema);
    const updated = await annotateMeal(c.get("householdId"), entry, c.req.valid("json"), fields);

    return c.json(toResource(updated), 200);
  },
);

historyRoutes.openapi(
  createRoute({
    method: "delete",
    path: "/mealHistory/{entry}",
    summary: "Forget a meal",
    description:
      "v1 had no equivalent, so a dinner that was planned and skipped blocked itself for the " +
      "whole no-repeat window with no way to take it back.",
    request: { params: EntryParam },
    responses: { 200: DELETED, 404: { description: "No such entry" } },
  }),
  async (c) => {
    const { entry } = c.req.valid("param");

    await deleteHistoryEntry(c.get("householdId"), entry);

    return c.json({}, 200);
  },
);
