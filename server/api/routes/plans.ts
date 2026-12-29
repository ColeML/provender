import type { ApiEnv } from "@server/api/middleware/bearer";
import {
  DateSchema,
  DELETED,
  IngredientSchema,
  jsonBody,
  MealSlotSchema,
  ok,
  PlanDayInputSchema,
  PlanDaySchema,
  PlanParam,
  PlanSchema,
  toIngredientInput,
  WeekCommitRequestSchema,
  WeekCommitResponseSchema,
} from "@server/api/schemas";
import {
  createPlan,
  deletePlan,
  deletePlanDay,
  getPlan,
  getPlanDay,
  listPlanIngredients,
  setPlanDay,
  updatePlan,
  type Plan,
  type PlanDayWithRecipes,
} from "@server/services/plans";
import { commitWeek } from "@server/services/week-commit";
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";

import { toIngredientResource } from "./recipes";

function toDayResource(planId: string, day: PlanDayWithRecipes) {
  return {
    name: `plans/${planId}/days/${day.date}`,
    date: day.date,
    mealSlot: day.mealSlot,
    servings: day.servings,
    status: day.status,
    notes: day.notes,
    main: day.main,
    side: day.side,
    extras: day.extras,
  };
}

function toPlanResource(plan: Plan, days: PlanDayWithRecipes[]) {
  return {
    name: `plans/${plan.id}`,
    planId: plan.id,
    budgetTarget: plan.budgetTarget === null ? null : Number(plan.budgetTarget),
    days: days.map((day) => toDayResource(plan.id, day)),
    createTime: plan.createTime.toISOString(),
    updateTime: plan.updateTime.toISOString(),
  };
}

const DayParam = PlanParam.extend({
  day: DateSchema.openapi({ example: "2026-08-31" }),
});

const MealSlotQuery = z.object({ mealSlot: MealSlotSchema.default("dinner") });

const ERRORS = {
  400: { description: "Invalid plan id, or a date outside the plan's week" },
  404: { description: "No such plan or day" },
} as const;

const PlanIngredientSchema = IngredientSchema.extend({
  recipeId: z.string().openapi({ example: "chicken-fajitas" }),
  dayCount: z
    .number()
    .int()
    .openapi({
      description:
        "How many of the week's meals use the recipe. `quantity` is for one cooking, so a recipe " +
        "cooked on two days takes twice as much.",
      example: 1,
    }),
}).openapi("PlanIngredient");

export const plansRoutes = new OpenAPIHono<ApiEnv>();

plansRoutes.openapi(
  createRoute({
    method: "get",
    path: "/plans/{plan}",
    summary: "Get a week's plan with its days",
    request: { params: PlanParam },
    responses: { 200: ok("The plan", PlanSchema), ...ERRORS },
  }),
  async (c) => {
    const { plan, days } = await getPlan(c.get("householdId"), c.req.valid("param").plan);

    return c.json(toPlanResource(plan, days), 200);
  },
);

plansRoutes.openapi(
  createRoute({
    method: "get",
    path: "/plans/{plan}/ingredients",
    summary: "List every ingredient the week's recipes call for",
    description:
      "One entry per ingredient of each main, side and extra, not merged across recipes. A " +
      "planned recipe with no ingredients stored has no entry.",
    request: { params: PlanParam },
    responses: {
      200: ok("The ingredients", z.object({ ingredients: z.array(PlanIngredientSchema) })),
      ...ERRORS,
    },
  }),
  async (c) => {
    const lines = await listPlanIngredients(c.get("householdId"), c.req.valid("param").plan);

    return c.json(
      {
        ingredients: lines.map((line) => ({
          ...toIngredientResource(line),
          recipeId: line.recipeId,
          dayCount: line.dayCount,
        })),
      },
      200,
    );
  },
);

plansRoutes.openapi(
  createRoute({
    method: "post",
    path: "/plans",
    summary: "Create a week's plan",
    request: {
      query: z.object({ planId: z.string().min(1) }),
      body: jsonBody(z.object({ budgetTarget: z.number().nonnegative().nullish() })),
    },
    responses: {
      200: ok("The plan", PlanSchema),
      409: { description: "That week is already planned" },
      ...ERRORS,
    },
  }),
  async (c) => {
    const { planId } = c.req.valid("query");
    const { budgetTarget } = c.req.valid("json");

    const plan = await createPlan(c.get("householdId"), planId, budgetTarget);

    return c.json(toPlanResource(plan, []), 200);
  },
);

plansRoutes.openapi(
  createRoute({
    method: "patch",
    path: "/plans/{plan}",
    summary: "Update a plan's budget target",
    request: {
      params: PlanParam,
      query: z.object({ updateMask: z.literal("budgetTarget") }),
      body: jsonBody(z.object({ budgetTarget: z.number().nonnegative().nullable() })),
    },
    responses: { 200: ok("The plan", PlanSchema), ...ERRORS },
  }),
  async (c) => {
    const { plan } = c.req.valid("param");
    const { budgetTarget } = c.req.valid("json");

    const updated = await updatePlan(c.get("householdId"), plan, budgetTarget);
    const { days } = await getPlan(c.get("householdId"), plan);

    return c.json(toPlanResource(updated, days), 200);
  },
);

plansRoutes.openapi(
  createRoute({
    method: "delete",
    path: "/plans/{plan}",
    summary: "Delete a plan, its days, and the shopping items it called for",
    description: "Shopping items added by hand stay on the week's list.",
    request: { params: PlanParam },
    responses: { 200: DELETED, ...ERRORS },
  }),
  async (c) => {
    const { plan } = c.req.valid("param");

    await deletePlan(c.get("householdId"), plan);

    return c.json({}, 200);
  },
);

plansRoutes.openapi(
  createRoute({
    method: "get",
    path: "/plans/{plan}/days/{day}",
    summary: "Get one day",
    request: { params: DayParam, query: MealSlotQuery },
    responses: { 200: ok("The day", PlanDaySchema), ...ERRORS },
  }),
  async (c) => {
    const { plan, day } = c.req.valid("param");
    const { mealSlot } = c.req.valid("query");

    const row = await getPlanDay(c.get("householdId"), plan, day, mealSlot);

    return c.json(toDayResource(plan, row), 200);
  },
);

plansRoutes.openapi(
  createRoute({
    method: "put",
    path: "/plans/{plan}/days/{day}",
    summary: "Write one day, replacing whatever was there",
    description:
      "A day is edited as a whole — its main, side and extras change together — so this replaces " +
      "rather than merges. PUT rather than PATCH for that reason: it is not a partial update.",
    request: { params: DayParam, query: MealSlotQuery, body: jsonBody(PlanDayInputSchema) },
    responses: { 200: ok("The day", PlanDaySchema), ...ERRORS },
  }),
  async (c) => {
    const { plan, day } = c.req.valid("param");
    const { mealSlot } = c.req.valid("query");
    const input = c.req.valid("json");

    const row = await setPlanDay(c.get("householdId"), plan, day, mealSlot, input);

    return c.json(toDayResource(plan, row), 200);
  },
);

plansRoutes.openapi(
  createRoute({
    method: "delete",
    path: "/plans/{plan}/days/{day}",
    summary: "Clear one day",
    description:
      "Replaces v1's `plan-clear`. The row is removed rather than blanked, so an unplanned day is " +
      "the absence of a row and readers never skip a phantom entry.",
    request: {
      params: DayParam,
      query: MealSlotQuery.extend({
        // The day's history entry goes with it by default: History records what was planned, and
        // a meal that never happened should not block itself from being planned again.
        keepHistory: z.stringbool().optional(),
      }),
    },
    responses: { 200: ok("Cleared", z.object({})), ...ERRORS },
  }),
  async (c) => {
    const { plan, day } = c.req.valid("param");
    const { mealSlot, keepHistory } = c.req.valid("query");

    await deletePlanDay(c.get("householdId"), plan, day, mealSlot, { keepHistory });

    return c.json({}, 200);
  },
);

plansRoutes.openapi(
  createRoute({
    method: "post",
    // A custom verb, matching `/recipes/{recipe}:scale` and `/recipes:scrape`. The week is not a
    // resource being replaced: the body carries recipes to create as well as days to write.
    path: "/plans/{plan}:commit",
    summary: "Write an approved week in one transaction",
    description:
      "Creates the recipes, upserts the plan, writes the days and records one history entry per " +
      "day's main, all or nothing. Recipes are create-only: an id that already exists fails the " +
      "commit rather than updating it. A day already in the plan is refused unless " +
      "`replaceExistingDays` is set, because it may carry edits made after the week was planned. " +
      "A side or extra stored at 3x the day's servings or more is refused with FAILED_PRECONDITION. " +
      "With `validateOnly=true` the same checks run and the same response or error comes back, but " +
      "nothing is written.",
    request: {
      params: PlanParam,
      // Strict, as is the body: a misspelled or misplaced `validateOnly` would otherwise be dropped
      // and the week written.
      query: z.strictObject({ validateOnly: z.stringbool().optional() }),
      body: jsonBody(WeekCommitRequestSchema),
    },
    responses: {
      200: ok("What was written", WeekCommitResponseSchema),
      409: { description: "A recipe id is taken, or a day is already planned" },
      ...ERRORS,
    },
  }),
  async (c) => {
    const { plan } = c.req.valid("param");
    const { validateOnly } = c.req.valid("query");
    const { recipes = [], ...week } = c.req.valid("json");

    const result = await commitWeek(c.get("householdId"), plan, {
      ...week,
      validateOnly,
      recipes: recipes.map(({ ingredients, ...recipe }) => ({
        ...recipe,
        ingredients: (ingredients ?? []).map(toIngredientInput),
      })),
    });

    return c.json(
      {
        plan: toPlanResource(result.plan, result.days),
        createdRecipeIds: result.createdRecipeIds,
        historyEntryIds: result.historyEntryIds,
      },
      200,
    );
  },
);
