import { apiError } from "@server/api/errors";
import type { ApiEnv } from "@server/api/middleware/bearer";
import {
  DELETED,
  IngredientInputSchema,
  IngredientSchema,
  jsonBody,
  ListRecipesResponseSchema,
  ok,
  RecipeInputSchema,
  RecipeParam,
  RecipePatchSchema,
  RecipeSchema,
  SlugSchema,
  toIngredientInput,
} from "@server/api/schemas";
import { maskFields } from "@server/api/update-mask";
import {
  createRecipe,
  deleteIngredient,
  deleteRecipe,
  getRecipe,
  listIngredients,
  listRecipes,
  updateRecipe,
  addIngredient,
  getIngredient,
  scaleDraft,
  scaleRecipe,
  StepLinkError,
  type Ingredient,
  type Recipe,
} from "@server/services/recipes";
import { parseRecipePage, scrapeRecipe } from "@server/services/scrape";
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";

/**
 * Wire shapes.
 *
 * `numeric` columns come back from the driver as strings, so the conversion happens once here
 * rather than in every caller. `name` is the AIP relative resource name, built rather than stored.
 */
function toRecipeResource(recipe: Recipe) {
  return {
    name: `recipes/${recipe.id}`,
    recipeId: recipe.id,
    title: recipe.title,
    sourceUrl: recipe.sourceUrl,
    imageUrl: recipe.imageUrl,
    baseServings: recipe.baseServings,
    prepMin: recipe.prepMin,
    cookMin: recipe.cookMin,
    totalMin: recipe.totalMin,
    costEstimate: recipe.costEstimate === null ? null : Number(recipe.costEstimate),
    tags: recipe.tags,
    instructions: recipe.instructions,
    rating: recipe.rating,
    notes: recipe.notes,
    prepAhead: recipe.prepAhead,
    createTime: recipe.createTime.toISOString(),
    updateTime: recipe.updateTime.toISOString(),
  };
}

export function toIngredientResource(ingredient: Ingredient) {
  return {
    name: `recipes/${ingredient.recipeId}/ingredients/${ingredient.id}`,
    ingredientName: ingredient.name,
    quantity: ingredient.quantity === null ? null : Number(ingredient.quantity),
    unit: ingredient.unit,
    category: ingredient.category,
    notes: ingredient.notes,
    scaling: ingredient.scaling,
    group: ingredient.ingredientGroup,
  };
}

const TargetServingsSchema = z.number().int().positive().max(500);

const ScaledSchema = z.object({
  baseServings: z.number().int(),
  targetServings: z.number().int(),
  factor: z.number(),
  ingredients: z.array(IngredientSchema.omit({ name: true })),
  instructions: z.array(z.string()).openapi({
    description:
      "The steps with each marked amount scaled and its link kept, in the form a recipe write takes.",
    example: ["Whisk {0.6667 cup|mayonnaise} mayonnaise with the honey."],
  }),
});

function toScaledResource(scaled: ReturnType<typeof scaleDraft>) {
  return {
    baseServings: scaled.baseServings,
    targetServings: scaled.targetServings,
    factor: scaled.factor,
    ingredients: scaled.ingredients.map(({ name, ...rest }) => ({ ingredientName: name, ...rest })),
    instructions: scaled.markedInstructions,
  };
}

const IngredientParam = RecipeParam.extend({
  ingredient: z.string().min(1).openapi({ example: "fajitas_paprika" }),
});

export const recipesRoutes = new OpenAPIHono<ApiEnv>();

recipesRoutes.openapi(
  createRoute({
    method: "get",
    path: "/recipes",
    summary: "List recipes",
    request: {
      query: z.object({
        pageSize: z.coerce.number().int().positive().max(200).optional(),
        pageToken: z.string().optional(),
        sourceUrl: z
          .string()
          .url()
          .optional()
          .openapi({
            description:
              "Only recipes saved from this page, ignoring the link's scheme, `www.`, query, " +
              "fragment and trailing slash. A site that tells its recipes apart by query returns several, so compare " +
              "each `sourceUrl`.",
          }),
      }),
    },
    responses: {
      200: ok("A page of recipes", ListRecipesResponseSchema),
      400: { description: "The pageToken is not one this API issued, or sourceUrl is not a URL" },
    },
  }),
  async (c) => {
    const { recipes, nextPageToken } = await listRecipes(
      c.get("householdId"),
      c.req.valid("query"),
    );

    return c.json({ recipes: recipes.map(toRecipeResource), nextPageToken }, 200);
  },
);

recipesRoutes.openapi(
  createRoute({
    method: "get",
    path: "/recipes/{recipe}",
    summary: "Get a recipe",
    request: { params: RecipeParam },
    responses: { 200: ok("The recipe", RecipeSchema), 404: { description: "No such recipe" } },
  }),
  async (c) => {
    const { recipe } = c.req.valid("param");

    return c.json(toRecipeResource(await getRecipe(c.get("householdId"), recipe)), 200);
  },
);

recipesRoutes.openapi(
  createRoute({
    method: "post",
    path: "/recipes",
    summary: "Create a recipe",
    request: {
      // Client-assigned id (AIP-133): the caller picks the slug, so re-sending the same recipe
      // conflicts instead of silently creating a second copy.
      query: z.object({ recipeId: SlugSchema }),
      body: jsonBody(RecipeInputSchema),
    },
    responses: {
      200: ok("The created recipe", RecipeSchema),
      409: { description: "A recipe with that id already exists" },
    },
  }),
  async (c) => {
    const { recipeId } = c.req.valid("query");
    const { ingredients, ...recipe } = c.req.valid("json");

    const created = await createRecipe(
      c.get("householdId"),
      recipeId,
      recipe,
      (ingredients ?? []).map(toIngredientInput),
    );

    return c.json(toRecipeResource(created), 200);
  },
);

recipesRoutes.openapi(
  createRoute({
    method: "patch",
    path: "/recipes/{recipe}",
    summary: "Partially update a recipe",
    request: {
      params: RecipeParam,
      // AIP-134: only the named fields are touched. Without a mask, omitting a field is
      // indistinguishable from clearing it, and a client that fetched an older copy silently
      // reverts whatever changed in between.
      query: z.object({
        updateMask: z
          .string()
          .min(1)
          .openapi({ example: "title,tags", description: "Comma-separated field names" }),
      }),
      body: jsonBody(RecipePatchSchema),
    },
    responses: {
      200: ok("The updated recipe", RecipeSchema),
      400: { description: "The update mask names an unknown field" },
      404: { description: "No such recipe" },
    },
  }),
  async (c) => {
    const { recipe } = c.req.valid("param");
    const { updateMask } = c.req.valid("query");
    const { ingredients, ...patch } = c.req.valid("json");

    const updated = await updateRecipe(
      c.get("householdId"),
      recipe,
      maskFields(updateMask, RecipePatchSchema),
      patch,
      ingredients?.map(toIngredientInput),
    );

    return c.json(toRecipeResource(updated), 200);
  },
);

recipesRoutes.openapi(
  createRoute({
    method: "delete",
    path: "/recipes/{recipe}",
    summary: "Delete a recipe and its ingredients",
    request: { params: RecipeParam },
    responses: { 200: DELETED, 404: { description: "No such recipe" } },
  }),
  async (c) => {
    const { recipe } = c.req.valid("param");

    await deleteRecipe(c.get("householdId"), recipe);

    return c.json({}, 200);
  },
);

recipesRoutes.openapi(
  createRoute({
    method: "get",
    path: "/recipes/{recipe}/ingredients",
    summary: "List a recipe's ingredients, in recipe order",
    request: { params: RecipeParam },
    responses: {
      200: ok("The ingredients", z.object({ ingredients: z.array(IngredientSchema) })),
      404: { description: "No such recipe" },
    },
  }),
  async (c) => {
    const { recipe } = c.req.valid("param");

    // `getRecipe` is what refuses an unknown id. The empty list alone would read as "this recipe
    // has no ingredients" rather than "there is no such recipe".
    const [, ingredients] = await Promise.all([
      getRecipe(c.get("householdId"), recipe),
      listIngredients(c.get("householdId"), recipe),
    ]);

    return c.json({ ingredients: ingredients.map(toIngredientResource) }, 200);
  },
);

recipesRoutes.openapi(
  createRoute({
    method: "post",
    path: "/recipes/{recipe}/ingredients",
    summary: "Add one ingredient to a recipe",
    description:
      "Refuses, with ALREADY_EXISTS, an ingredient whose name (ignoring case) is already on the " +
      "recipe in the same group, since a second row would be counted twice on the shopping list. " +
      "The same name in a different group is allowed. To change an ingredient's quantity, " +
      "replace the list with `PATCH /recipes/{recipe}?updateMask=ingredients`.",
    request: { params: RecipeParam, body: jsonBody(IngredientInputSchema) },
    responses: {
      200: ok("The added ingredient", IngredientSchema),
      404: { description: "No such recipe" },
      409: { description: "The ingredient is already in that group of the recipe" },
    },
  }),
  async (c) => {
    const { recipe } = c.req.valid("param");
    const input = toIngredientInput(c.req.valid("json"));
    const created = await addIngredient(c.get("householdId"), recipe, input);

    return c.json(toIngredientResource(created), 200);
  },
);

recipesRoutes.openapi(
  createRoute({
    method: "get",
    path: "/recipes/{recipe}/ingredients/{ingredient}",
    summary: "Get one ingredient",
    request: { params: IngredientParam },
    responses: {
      200: ok("The ingredient", IngredientSchema),
      404: { description: "No such ingredient" },
    },
  }),
  async (c) => {
    const { recipe, ingredient } = c.req.valid("param");
    const found = await getIngredient(c.get("householdId"), recipe, ingredient);

    if (!found) {
      return apiError(c, "NOT_FOUND", `No ingredient named ${ingredient} on ${recipe}`);
    }

    return c.json(toIngredientResource(found), 200);
  },
);

recipesRoutes.openapi(
  createRoute({
    method: "delete",
    path: "/recipes/{recipe}/ingredients/{ingredient}",
    summary: "Delete one ingredient",
    request: { params: IngredientParam },
    responses: {
      200: DELETED,
      404: { description: "No such ingredient" },
      400: { description: "A step links to this ingredient and no other of its name remains" },
    },
  }),
  async (c) => {
    const { recipe, ingredient } = c.req.valid("param");

    try {
      if (!(await deleteIngredient(c.get("householdId"), recipe, ingredient))) {
        return apiError(c, "NOT_FOUND", `No ingredient named ${ingredient} on ${recipe}`);
      }
    } catch (error) {
      // Elsewhere a broken link is in the request (INVALID_ARGUMENT); here it is in the stored steps.
      if (error instanceof StepLinkError) {
        return apiError(c, "FAILED_PRECONDITION", error.message);
      }

      throw error;
    }

    return c.json({}, 200);
  },
);

recipesRoutes.openapi(
  createRoute({
    method: "post",
    // AIP-136: a custom method, because scaling neither creates nor changes a resource. POST
    // rather than GET because it is a computation over a body, and it deliberately writes nothing.
    // Only PatternRouter can route it — see the note in `app.ts`.
    path: "/recipes/{recipe}:scale",
    summary: "Scale a recipe without changing it",
    description:
      "Each ingredient, and each step amount linked to it, follows the curve its `scaling` names, " +
      "then volume quantities snap to something a kitchen can measure, which may change the unit " +
      "\u2014 4/9 cup becomes 7 tbsp. A step amount with no link scales linearly. Cook time and " +
      "pan size stay with the caller.",
    request: {
      params: RecipeParam,
      body: jsonBody(z.object({ targetServings: TargetServingsSchema })),
    },
    responses: {
      200: ok("The scaled recipe", ScaledSchema.extend({ recipeId: z.string() })),
      404: { description: "No such recipe" },
    },
  }),
  async (c) => {
    const { recipe } = c.req.valid("param");
    const { targetServings } = c.req.valid("json");

    const scaled = await scaleRecipe(c.get("householdId"), recipe, targetServings);

    return c.json({ recipeId: scaled.recipeId, ...toScaledResource(scaled) }, 200);
  },
);

recipesRoutes.openapi(
  createRoute({
    method: "post",
    path: "/recipes:scale",
    summary: "Scale an unsaved recipe",
    description:
      "The same scaling as `/recipes/{recipe}:scale` for a recipe that is not in the library. " +
      "Takes the fields of a recipe write plus `targetServings`, ignores the ones it does not " +
      "scale, and saves nothing. Refuses what a recipe write would refuse, such as a step link " +
      "that names no ingredient.",
    request: {
      body: jsonBody(
        RecipeInputSchema.pick({
          baseServings: true,
          ingredients: true,
          instructions: true,
        }).extend({ targetServings: TargetServingsSchema }),
      ),
    },
    responses: {
      200: ok("The scaled recipe", ScaledSchema),
      400: { description: "The draft is not one a recipe write would accept" },
    },
  }),
  (c) => {
    const { ingredients, instructions, baseServings, targetServings } = c.req.valid("json");
    const draft = {
      baseServings,
      ingredients: (ingredients ?? []).map(toIngredientInput),
      instructions: instructions ?? [],
    };

    return c.json(toScaledResource(scaleDraft(draft, targetServings)), 200);
  },
);

const ScrapedRecipeSchema = z.object({
  title: z.string(),
  sourceUrl: z.string(),
  imageUrl: z.string().nullable(),
  baseServings: z.number().int().nullable(),
  yieldText: z.string().nullable(),
  prepMin: z.number().int().nullable(),
  cookMin: z.number().int().nullable(),
  totalMin: z.number().int().nullable(),
  ingredients: z.array(z.object({ text: z.string() })),
  instructions: z.array(z.string()),
});

recipesRoutes.openapi(
  createRoute({
    method: "post",
    path: "/recipes:scrape",
    summary: "Read a recipe off a web page without saving it",
    description:
      "Returns a draft from the page's schema.org JSON-LD, which 19 of the 20 sites in the " +
      "existing library publish. Nothing is written: ingredient lines come back raw, because " +
      "turning '2 cloves garlic, minced' into fields is judgment, and the caller creates the " +
      "recipe once it is happy.\n\n" +
      "`baseServings` is the first number in the page's yield, so check `yieldText` before " +
      "trusting it \u2014 '1 loaf' parses to 1, and scaling from that would multiply a whole " +
      "recipe.",
    request: { body: jsonBody(z.object({ url: z.string().url() })) },
    responses: {
      200: ok("The draft recipe", ScrapedRecipeSchema),
      400: { description: "The page carries no recipe, or the URL is not a public web address" },
      503: { description: "The page could not be fetched" },
    },
  }),
  async (c) => {
    return c.json(await scrapeRecipe(c.req.valid("json").url), 200);
  },
);

recipesRoutes.openapi(
  createRoute({
    method: "post",
    path: "/recipes:parse",
    summary: "Read a recipe out of a page the caller fetched, without saving it",
    description:
      "The fallback when `/recipes:scrape` answers UNAVAILABLE: bot protection blocks the " +
      "server's address, so the caller fetches the page from its own connection and sends the " +
      "HTML here. `url` is the page's address, returned as `sourceUrl`; nothing is fetched. The " +
      "response and errors match `/recipes:scrape`.\n\n" +
      "The deployment caps a request body at 4.5 MB, and a larger page is refused before it " +
      "arrives. `scripts/parse-page` checks the size first.",
    request: { body: jsonBody(z.object({ url: z.string().url(), html: z.string().min(1) })) },
    responses: {
      200: ok("The draft recipe", ScrapedRecipeSchema),
      400: { description: "The page carries no recipe, or the URL is not a public web address" },
    },
  }),
  async (c) => {
    const { url, html } = c.req.valid("json");

    return c.json(parseRecipePage(url, html), 200);
  },
);
