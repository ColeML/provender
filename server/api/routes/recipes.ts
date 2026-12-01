import { apiError } from "@server/api/errors";
import type { ApiEnv } from "@server/api/middleware/bearer";
import {
  CategorySchema,
  IngredientInputSchema,
  ScalingSchema,
  IngredientSchema,
  ListRecipesResponseSchema,
  RecipeInputSchema,
  RecipeSchema,
  toIngredientInput,
} from "@server/api/schemas";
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
  GroupSplitError,
  IngredientExistsError,
  InvalidPageTokenError,
  scaleRecipe,
  RecipeExistsError,
  RecipeNotFoundError,
  ScalingConflictError,
  StepLinkError,
  type Ingredient,
  type Recipe,
} from "@server/services/recipes";
import {
  NoRecipeFoundError,
  PageUnavailableError,
  parseRecipePage,
  scrapeRecipe,
  UnsupportedUrlError,
} from "@server/services/scrape";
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

function toIngredientResource(ingredient: Ingredient) {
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

/** What `updateMask` may name. A mask naming anything else is rejected rather than ignored. */
const UPDATABLE_FIELDS = new Set([
  "title",
  "sourceUrl",
  "imageUrl",
  "baseServings",
  "prepMin",
  "cookMin",
  "totalMin",
  "costEstimate",
  "tags",
  "instructions",
  "rating",
  "notes",
  "prepAhead",
  "ingredients",
]);

const RecipeIdParam = z.object({
  recipe: z
    .string()
    .min(1)
    .openapi({ param: { name: "recipe", in: "path" }, example: "fajitas" }),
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
      }),
    },
    responses: {
      200: {
        description: "A page of recipes",
        content: { "application/json": { schema: ListRecipesResponseSchema } },
      },
      400: { description: "The pageToken is not one this API issued" },
    },
  }),
  async (c) => {
    const { pageSize, pageToken } = c.req.valid("query");

    try {
      const { recipes, nextPageToken } = await listRecipes(c.get("householdId"), {
        pageSize,
        pageToken,
      });

      return c.json(
        { recipes: recipes.map(toRecipeResource), ...(nextPageToken ? { nextPageToken } : {}) },
        200,
      );
    } catch (error) {
      if (error instanceof InvalidPageTokenError) {
        return apiError(c, "INVALID_ARGUMENT", error.message);
      }

      throw error;
    }
  },
);

recipesRoutes.openapi(
  createRoute({
    method: "get",
    path: "/recipes/{recipe}",
    summary: "Get a recipe",
    request: { params: RecipeIdParam },
    responses: {
      200: { description: "The recipe", content: { "application/json": { schema: RecipeSchema } } },
      404: { description: "No such recipe" },
    },
  }),
  async (c) => {
    const { recipe } = c.req.valid("param");

    try {
      return c.json(toRecipeResource(await getRecipe(c.get("householdId"), recipe)), 200);
    } catch (error) {
      if (error instanceof RecipeNotFoundError) {
        return apiError(c, "NOT_FOUND", error.message);
      }

      throw error;
    }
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
      query: z.object({
        recipeId: z
          .string()
          .min(1)
          .regex(/^[a-z0-9][a-z0-9-]*$/),
      }),
      body: { content: { "application/json": { schema: RecipeInputSchema } } },
    },
    responses: {
      200: {
        description: "The created recipe",
        content: { "application/json": { schema: RecipeSchema } },
      },
      409: { description: "A recipe with that id already exists" },
    },
  }),
  async (c) => {
    const { recipeId } = c.req.valid("query");
    const { ingredients, ...recipe } = c.req.valid("json");

    try {
      const created = await createRecipe(
        c.get("householdId"),
        recipeId,
        recipe,
        (ingredients ?? []).map(toIngredientInput),
      );

      return c.json(toRecipeResource(created), 200);
    } catch (error) {
      if (error instanceof RecipeExistsError) {
        return apiError(c, "ALREADY_EXISTS", error.message);
      }

      if (
        error instanceof ScalingConflictError ||
        error instanceof GroupSplitError ||
        error instanceof StepLinkError
      ) {
        return apiError(c, "INVALID_ARGUMENT", error.message);
      }

      throw error;
    }
  },
);

recipesRoutes.openapi(
  createRoute({
    method: "patch",
    path: "/recipes/{recipe}",
    summary: "Partially update a recipe",
    request: {
      params: RecipeIdParam,
      // AIP-134: only the named fields are touched. Without a mask, omitting a field is
      // indistinguishable from clearing it, and a client that fetched an older copy silently
      // reverts whatever changed in between.
      query: z.object({
        updateMask: z
          .string()
          .min(1)
          .openapi({ example: "title,tags", description: "Comma-separated field names" }),
      }),
      body: {
        content: {
          "application/json": {
            schema: RecipeInputSchema.partial().extend({
              rating: z.number().int().min(1).max(5).nullish(),
              notes: z.array(z.string()).optional(),
            }),
          },
        },
      },
    },
    responses: {
      200: {
        description: "The updated recipe",
        content: { "application/json": { schema: RecipeSchema } },
      },
      400: { description: "The update mask names an unknown field" },
      404: { description: "No such recipe" },
    },
  }),
  async (c) => {
    const { recipe } = c.req.valid("param");
    const { updateMask } = c.req.valid("query");
    const { ingredients, ...patch } = c.req.valid("json");

    const fields = updateMask
      .split(",")
      .map((field) => field.trim())
      .filter(Boolean);
    const unknown = fields.filter((field) => !UPDATABLE_FIELDS.has(field));

    if (fields.length === 0) {
      // An empty mask would update nothing and answer 200, so a client that built the mask from an
      // empty array would read a lost write as a successful one.
      return apiError(c, "INVALID_ARGUMENT", "updateMask names no fields");
    }

    if (unknown.length > 0) {
      // Silently ignoring an unknown field means a typo'd mask reports success while changing
      // nothing — the caller has no way to tell that from a no-op update.
      return apiError(
        c,
        "INVALID_ARGUMENT",
        `Unknown field(s) in updateMask: ${unknown.join(", ")}`,
      );
    }

    try {
      const updated = await updateRecipe(
        c.get("householdId"),
        recipe,
        fields,
        patch,
        ingredients?.map(toIngredientInput),
      );

      return c.json(toRecipeResource(updated), 200);
    } catch (error) {
      if (error instanceof RecipeNotFoundError) {
        return apiError(c, "NOT_FOUND", error.message);
      }

      if (
        error instanceof ScalingConflictError ||
        error instanceof GroupSplitError ||
        error instanceof StepLinkError
      ) {
        return apiError(c, "INVALID_ARGUMENT", error.message);
      }

      throw error;
    }
  },
);

recipesRoutes.openapi(
  createRoute({
    method: "delete",
    path: "/recipes/{recipe}",
    summary: "Delete a recipe and its ingredients",
    request: { params: RecipeIdParam },
    responses: {
      200: { description: "Deleted", content: { "application/json": { schema: z.object({}) } } },
      404: { description: "No such recipe" },
    },
  }),
  async (c) => {
    const { recipe } = c.req.valid("param");

    try {
      await deleteRecipe(c.get("householdId"), recipe);

      return c.json({}, 200);
    } catch (error) {
      if (error instanceof RecipeNotFoundError) {
        return apiError(c, "NOT_FOUND", error.message);
      }

      throw error;
    }
  },
);

recipesRoutes.openapi(
  createRoute({
    method: "get",
    path: "/recipes/{recipe}/ingredients",
    summary: "List a recipe's ingredients, in recipe order",
    request: { params: RecipeIdParam },
    responses: {
      200: {
        description: "The ingredients",
        content: {
          "application/json": { schema: z.object({ ingredients: z.array(IngredientSchema) }) },
        },
      },
      404: { description: "No such recipe" },
    },
  }),
  async (c) => {
    const { recipe } = c.req.valid("param");

    try {
      // Resolve the recipe first: an unknown id would otherwise return an empty list, which reads
      // as "this recipe has no ingredients" rather than "there is no such recipe".
      await getRecipe(c.get("householdId"), recipe);

      return c.json(
        {
          ingredients: (await listIngredients(c.get("householdId"), recipe)).map(
            toIngredientResource,
          ),
        },
        200,
      );
    } catch (error) {
      if (error instanceof RecipeNotFoundError) {
        return apiError(c, "NOT_FOUND", error.message);
      }

      throw error;
    }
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
    request: {
      params: RecipeIdParam,
      body: { content: { "application/json": { schema: IngredientInputSchema } } },
    },
    responses: {
      200: {
        description: "The added ingredient",
        content: { "application/json": { schema: IngredientSchema } },
      },
      404: { description: "No such recipe" },
      409: { description: "The ingredient is already in that group of the recipe" },
    },
  }),
  async (c) => {
    const { recipe } = c.req.valid("param");
    const input = c.req.valid("json");

    try {
      const created = await addIngredient(c.get("householdId"), recipe, toIngredientInput(input));

      return c.json(toIngredientResource(created), 200);
    } catch (error) {
      if (error instanceof RecipeNotFoundError) {
        return apiError(c, "NOT_FOUND", error.message);
      }

      if (error instanceof IngredientExistsError) {
        return apiError(c, "ALREADY_EXISTS", error.message);
      }

      if (error instanceof ScalingConflictError || error instanceof GroupSplitError) {
        return apiError(c, "INVALID_ARGUMENT", error.message);
      }

      throw error;
    }
  },
);

recipesRoutes.openapi(
  createRoute({
    method: "get",
    path: "/recipes/{recipe}/ingredients/{ingredient}",
    summary: "Get one ingredient",
    request: {
      params: RecipeIdParam.extend({
        ingredient: z
          .string()
          .min(1)
          .openapi({ param: { name: "ingredient", in: "path" }, example: "fajitas_paprika" }),
      }),
    },
    responses: {
      200: {
        description: "The ingredient",
        content: { "application/json": { schema: IngredientSchema } },
      },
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
    request: {
      params: RecipeIdParam.extend({
        ingredient: z
          .string()
          .min(1)
          .openapi({ param: { name: "ingredient", in: "path" }, example: "fajitas_paprika" }),
      }),
    },
    responses: {
      200: { description: "Deleted", content: { "application/json": { schema: z.object({}) } } },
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
    // AIP-136 on the resource, which PatternRouter can route — see the note in `app.ts`.
    path: "/recipes/{recipe}:scale",
    summary: "Scale a recipe's ingredients without changing it",
    description:
      "Each ingredient follows the curve its `scaling` names, then volume quantities snap to " +
      "something a kitchen can measure, which may change the unit \u2014 4/9 cup becomes 7 1/8 " +
      "tbsp. Cook time and pan size stay with the caller.",
    request: {
      params: RecipeIdParam,
      body: {
        content: {
          "application/json": {
            schema: z.object({ targetServings: z.number().int().positive().max(500) }),
          },
        },
      },
    },
    responses: {
      200: {
        description: "The scaled ingredients",
        content: {
          "application/json": {
            schema: z.object({
              recipeId: z.string(),
              baseServings: z.number().int(),
              targetServings: z.number().int(),
              factor: z.number(),
              ingredients: z.array(
                z.object({
                  ingredientName: z.string(),
                  quantity: z.number().nullable(),
                  unit: z.string().nullable(),
                  category: CategorySchema,
                  notes: z.string().nullable(),
                  scaling: ScalingSchema,
                  group: z.string().nullable(),
                }),
              ),
            }),
          },
        },
      },
      404: { description: "No such recipe" },
    },
  }),
  async (c) => {
    const { recipe } = c.req.valid("param");
    const { targetServings } = c.req.valid("json");

    try {
      const scaled = await scaleRecipe(c.get("householdId"), recipe, targetServings);

      // Listed rather than spread: the cook view's scaled steps are not part of this contract.
      return c.json(
        {
          recipeId: scaled.recipeId,
          baseServings: scaled.baseServings,
          targetServings: scaled.targetServings,
          factor: scaled.factor,
          ingredients: scaled.ingredients.map((ingredient) => ({
            ingredientName: ingredient.name,
            quantity: ingredient.quantity,
            unit: ingredient.unit,
            category: ingredient.category,
            notes: ingredient.notes,
            scaling: ingredient.scaling,
            group: ingredient.group,
          })),
        },
        200,
      );
    } catch (error) {
      if (error instanceof RecipeNotFoundError) {
        return apiError(c, "NOT_FOUND", error.message);
      }

      throw error;
    }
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
    request: {
      body: {
        content: {
          "application/json": { schema: z.object({ url: z.string().url() }) },
        },
      },
    },
    responses: {
      200: {
        description: "The draft recipe",
        content: {
          "application/json": {
            schema: ScrapedRecipeSchema,
          },
        },
      },
      400: { description: "The page carries no recipe, or the URL is not a public web address" },
      503: { description: "The page could not be fetched" },
    },
  }),
  async (c) => {
    const { url } = c.req.valid("json");

    try {
      return c.json(await scrapeRecipe(url), 200);
    } catch (error) {
      if (error instanceof NoRecipeFoundError || error instanceof UnsupportedUrlError) {
        // The request was wrong, not the world: this URL will never have a recipe on it.
        return apiError(c, "INVALID_ARGUMENT", error.message);
      }

      if (error instanceof PageUnavailableError) {
        // Includes the bot blocks a few sites answer with, where `/recipes:parse` is the fallback.
        return apiError(c, "UNAVAILABLE", error.message);
      }

      throw error;
    }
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
    request: {
      body: {
        content: {
          "application/json": {
            schema: z.object({ url: z.string().url(), html: z.string().min(1) }),
          },
        },
      },
    },
    responses: {
      200: {
        description: "The draft recipe",
        content: { "application/json": { schema: ScrapedRecipeSchema } },
      },
      400: { description: "The page carries no recipe, or the URL is not a public web address" },
    },
  }),
  async (c) => {
    const { url, html } = c.req.valid("json");

    try {
      return c.json(parseRecipePage(url, html), 200);
    } catch (error) {
      if (error instanceof NoRecipeFoundError || error instanceof UnsupportedUrlError) {
        return apiError(c, "INVALID_ARGUMENT", error.message);
      }

      throw error;
    }
  },
);
