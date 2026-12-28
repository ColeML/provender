import { apiError } from "@server/api/errors";
import type { ApiEnv } from "@server/api/middleware/bearer";
import { ListSharesResponseSchema, ok, RecipeParam, ShareSchema } from "@server/api/schemas";
import { getRecipe } from "@server/services/recipes";
import { createShare, deleteShare, getShare, type RecipeShare } from "@server/services/shares";
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";

function toShareResource(share: RecipeShare) {
  return {
    name: `recipes/${share.recipeId}/shares/${share.token}`,
    token: share.token,
    recipeId: share.recipeId,
    createTime: share.createTime.toISOString(),
  };
}

export const sharesRoutes = new OpenAPIHono<ApiEnv>();

sharesRoutes.openapi(
  createRoute({
    method: "post",
    path: "/recipes/{recipe}/shares",
    summary: "Mint a public link to a recipe",
    description:
      "The token is the whole key: `/r/{token}` renders the recipe to anyone holding the link, " +
      "with no session and nothing household-specific on the page. A recipe holds one share at a " +
      "time, so minting a second answers ALREADY_EXISTS — read the live one with GET, or " +
      "revoke it first to rotate the link.",
    request: { params: RecipeParam },
    responses: {
      200: ok("The share", ShareSchema),
      404: { description: "No such recipe" },
      409: { description: "The recipe is already shared" },
    },
  }),
  async (c) => {
    const { recipe } = c.req.valid("param");

    return c.json(toShareResource(await createShare(c.get("householdId"), recipe)), 200);
  },
);

sharesRoutes.openapi(
  createRoute({
    method: "get",
    path: "/recipes/{recipe}/shares",
    summary: "List a recipe's live share, if it has one",
    request: { params: RecipeParam },
    responses: {
      200: ok("The live share, or an empty list", ListSharesResponseSchema),
      404: { description: "No such recipe" },
    },
  }),
  async (c) => {
    const { recipe } = c.req.valid("param");
    const householdId = c.get("householdId");

    // `getRecipe` is what refuses an unknown id. The empty list alone would read as "not shared"
    // rather than "there is no such recipe".
    const [, share] = await Promise.all([
      getRecipe(householdId, recipe),
      getShare(householdId, recipe),
    ]);

    return c.json({ shares: share === null ? [] : [toShareResource(share)] }, 200);
  },
);

sharesRoutes.openapi(
  createRoute({
    method: "delete",
    path: "/recipes/{recipe}/shares/{share}",
    summary: "Revoke a share, so the link stops resolving",
    request: {
      params: RecipeParam.extend({
        share: z.string().min(1).openapi({ example: "9xK2...q7" }),
      }),
    },
    responses: { 200: ok("Revoked", z.object({})), 404: { description: "No such share" } },
  }),
  async (c) => {
    const { recipe, share } = c.req.valid("param");

    if (!(await deleteShare(c.get("householdId"), recipe, share))) {
      return apiError(c, "NOT_FOUND", `No share ${share} on ${recipe}`);
    }

    return c.json({}, 200);
  },
);
