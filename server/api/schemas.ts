import { z } from "@hono/zod-openapi";

import { schema } from "@server/db";
import { malformedQuantity } from "@server/lib/step-quantities";
import { SCALING_KINDS } from "@server/lib/units";
import type { IngredientInput } from "@server/services/recipes";

export function jsonBody<T extends z.ZodType>(schema: T) {
  return { content: { "application/json": { schema } } };
}

/** The 200 entry of a route's `responses`. */
export function ok<T extends z.ZodType>(description: string, schema: T) {
  return { description, ...jsonBody(schema) };
}

export const DELETED = ok("Deleted", z.object({}));

/** A client-assigned resource id (AIP-133). */
export const SlugSchema = z
  .string()
  .min(1)
  .regex(/^[a-z0-9][a-z0-9-]*$/);

export const DateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const RecipeParam = z.object({
  recipe: z.string().min(1).openapi({ example: "fajitas" }),
});

export const PlanParam = z.object({
  plan: z.string().min(1).openapi({ example: "2026-W36" }),
});

export const CategorySchema = z.enum(schema.ingredientCategory.enumValues);

export const ScalingSchema = z.enum(SCALING_KINDS).openapi({
  description:
    "How the amount grows when the recipe is scaled up: `linear` by the factor, `seasoning` " +
    "(spices, salt, dried herbs, extracts) by the factor to the 0.6, `leavening` (yeast, baking " +
    "powder, baking soda) by the factor to the 0.8, and `whole` (eggs, cans, cloves) by the " +
    "factor rounded to a whole number of at least 1. Scaling down is linear for every kind.",
  example: "seasoning",
});

const GroupSchema = z
  .string()
  .trim()
  // Single-spaced before the limit, so it counts the label as stored.
  .overwrite((group) => group.replace(/\s+/g, " "))
  .max(40)
  .nullable()
  .openapi({
    description:
      "The component of the dish the ingredient belongs to, such as a sauce or a slaw, or null for " +
      "the main dish. Stored trimmed, lowercased and single-spaced, so `Sauce` and `sauce` are one " +
      "group; an empty string means none. A group's ingredients must be next to each other in the " +
      "list, and ingredients with no group must come before every group.",
    example: "sauce",
  });

export const IngredientSchema = z
  .object({
    name: z.string().openapi({ example: "recipes/chicken-fajitas/ingredients/fajitas_paprika" }),
    ingredientName: z.string().min(1).openapi({ example: "paprika" }),
    // Null rather than absent for "to taste" and garnishes: the field is answered, not unknown.
    quantity: z.number().nullable().openapi({ example: 1 }),
    unit: z.string().nullable().openapi({ example: "tbsp" }),
    category: CategorySchema,
    notes: z.string().nullable().openapi({ example: "to taste" }),
    scaling: ScalingSchema,
    group: GroupSchema,
  })
  .openapi("Ingredient");

export const IngredientInputSchema = z
  .object({
    ingredientName: z.string().min(1),
    quantity: z.number().nullish(),
    unit: z.string().nullish(),
    category: CategorySchema,
    notes: z.string().nullish(),
    // Required, so a full-list PATCH that leaves it out cannot reset every kind to `linear`.
    scaling: ScalingSchema,
    // Required for the same reason: a full-list PATCH that leaves it out would erase every group.
    group: GroupSchema,
  })
  .openapi("IngredientInput");

export function toIngredientInput({
  ingredientName,
  ...rest
}: z.infer<typeof IngredientInputSchema>): IngredientInput {
  return { name: ingredientName, ...rest };
}

export const RecipeSchema = z
  .object({
    name: z.string().openapi({ example: "recipes/chicken-fajitas" }),
    recipeId: z.string().openapi({ example: "chicken-fajitas" }),
    title: z.string().openapi({ example: "Chicken Fajitas" }),
    sourceUrl: z.string().nullable(),
    imageUrl: z.string().nullable(),
    // The servings the recipe is stored at — what gets cooked, not the source's original yield.
    baseServings: z.number().int().openapi({ example: 8 }),
    prepMin: z.number().int().nullable(),
    cookMin: z.number().int().nullable(),
    totalMin: z.number().int().nullable(),
    costEstimate: z.number().nullable().openapi({ example: 10.19 }),
    tags: z.array(z.string()),
    instructions: z.array(z.string()),
    rating: z.number().int().min(1).max(5).nullable(),
    notes: z.array(z.string()).openapi({ example: ["Use a rotisserie chicken"] }),
    prepAhead: z
      .array(z.string())
      .openapi({ example: ["Marinate the chicken in the fridge (8–24 hours)."] }),
    createTime: z.string().openapi({ example: "2026-09-07T03:00:00.000Z" }),
    updateTime: z.string(),
  })
  .openapi("Recipe");

export const RecipeInputSchema = z
  .object({
    title: z.string().min(1),
    sourceUrl: z.string().url().nullish(),
    imageUrl: z.string().url().nullish(),
    baseServings: z.number().int().positive(),
    prepMin: z.number().int().nonnegative().nullish(),
    cookMin: z.number().int().nonnegative().nullish(),
    totalMin: z.number().int().nonnegative().nullish(),
    costEstimate: z.number().nonnegative().nullish(),
    tags: z.array(z.string()).optional(),
    instructions: z
      .array(
        z
          .string()
          .refine((step) => malformedQuantity(step) === null, {
            error: (issue) =>
              `${malformedQuantity(String(issue.input))} is not an amount. Braces mark an amount ` +
              "that scales with the servings, such as {1/3 cup}, {1 1/2 tsp} or {8}, and may " +
              "name the ingredient it measures after a |, as in {1 tsp|cumin}.",
          })
          .openapi({ example: "Whisk {1/3 cup|mayonnaise} mayonnaise with the honey." }),
      )
      .optional(),
    // Plain text for the night before, with no braces: a task does not scale with the servings.
    prepAhead: z
      .array(z.string())
      .optional()
      .openapi({ example: ["Marinate the chicken in the fridge (8–24 hours)."] }),
    ingredients: z.array(IngredientInputSchema).optional(),
  })
  .openapi("RecipeInput");

/** What a recipe `PATCH` may set, and so what its `updateMask` may name. */
export const RecipePatchSchema = RecipeInputSchema.partial().extend({
  rating: z.number().int().min(1).max(5).nullish(),
  notes: z.array(z.string()).optional(),
});

export const ListRecipesResponseSchema = z
  .object({
    recipes: z.array(RecipeSchema),
    nextPageToken: z.string().optional(),
  })
  .openapi("ListRecipesResponse");

export const ShareSchema = z
  .object({
    name: z.string().openapi({ example: "recipes/chicken-fajitas/shares/9xK2...q7" }),
    // The token is the id in the resource name, and the whole key `/r/{token}` resolves by.
    token: z.string().openapi({ example: "9xK2...q7" }),
    recipeId: z.string().openapi({ example: "chicken-fajitas" }),
    createTime: z.string().openapi({ example: "2026-09-21T14:00:00.000Z" }),
  })
  // No `updateTime`: a share is minted and revoked, never changed.
  .openapi("Share");

// No `nextPageToken`, and the route takes no `pageSize`/`pageToken` — the deliberate exception to
// the List convention in `coding-standards.md`. The unique index on (household_id, recipe_id) caps
// this collection at one row, so there is never a second page to ask for.
export const ListSharesResponseSchema = z
  .object({ shares: z.array(ShareSchema) })
  .openapi("ListSharesResponse");

export const MealSlotSchema = z.enum(schema.MEAL_ORDER);

export const PlanDaySchema = z
  .object({
    name: z.string().openapi({ example: "plans/2026-W36/days/2026-08-31" }),
    date: z.string().openapi({ example: "2026-08-31" }),
    mealSlot: MealSlotSchema,
    servings: z.number().int().openapi({ example: 8 }),
    // Free text on purpose: v1 grew `potluck` alongside `planned` without a schema change.
    status: z.string().openapi({ example: "planned" }),
    notes: z.string().nullable(),
    main: z.string().nullable().openapi({ example: "chicken-fajitas" }),
    side: z.string().nullable(),
    extras: z.array(z.string()),
  })
  .openapi("PlanDay");

export const PlanDayInputSchema = z
  .object({
    servings: z.number().int().positive(),
    status: z.string().optional(),
    notes: z.string().nullish(),
    main: z.string().nullish(),
    side: z.string().nullish(),
    extras: z.array(z.string()).optional(),
  })
  .openapi("PlanDayInput");

const CommitDayInputSchema = PlanDayInputSchema.extend({
  date: DateSchema,
  mealSlot: MealSlotSchema.default("dinner"),
}).openapi("CommitDayInput");

const CommitRecipeInputSchema = RecipeInputSchema.extend({
  recipeId: SlugSchema,
}).openapi("CommitRecipeInput");

export const PlanSchema = z
  .object({
    name: z.string().openapi({ example: "plans/2026-W36" }),
    planId: z.string().openapi({ example: "2026-W36" }),
    budgetTarget: z.number().nullable().openapi({ example: 120 }),
    days: z.array(PlanDaySchema),
    createTime: z.string(),
    updateTime: z.string(),
  })
  .openapi("Plan");

export const WeekCommitRequestSchema = z
  .strictObject({
    budgetTarget: z.number().nonnegative().nullish(),
    recipes: z.array(CommitRecipeInputSchema).optional(),
    // At least one day: a commit that writes nothing is a caller mistake, not an empty success.
    days: z.array(CommitDayInputSchema).min(1),
    replaceExistingDays: z.boolean().optional(),
  })
  .openapi("WeekCommitRequest");

export const WeekCommitResponseSchema = z
  .object({
    plan: PlanSchema,
    createdRecipeIds: z.array(z.string()),
    historyEntryIds: z.array(z.string()),
  })
  .openapi("WeekCommitResponse");
