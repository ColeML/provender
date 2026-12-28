import { getRecipe, listIngredients, RecipeNotFoundError } from "@server/services/recipes";
import { getShare } from "@server/services/shares";
import { notFound } from "next/navigation";

import { CookView } from "@/components/recipes/cook-view";
import { ShareRecipe } from "@/components/recipes/share-recipe";

import { ingredientView } from "../../../ingredient-view";
import { requestOrigin, requireHousehold } from "../../request";

export const dynamic = "force-dynamic";

export default async function Recipe({ params }: { params: Promise<{ slug: string }> }) {
  const householdId = await requireHousehold();
  const { slug } = await params;

  const [recipe, ingredients, share, origin] = await Promise.all([
    getRecipe(householdId, slug).catch((error: unknown) => {
      if (error instanceof RecipeNotFoundError) {
        return null;
      }

      throw error;
    }),
    listIngredients(householdId, slug),
    getShare(householdId, slug),
    requestOrigin(),
  ]);

  if (recipe === null) {
    notFound();
  }

  return (
    <CookView
      actions={<ShareRecipe recipeId={slug} token={share?.token ?? null} origin={origin} />}
      recipe={{
        recipeId: recipe.id,
        title: recipe.title,
        baseServings: recipe.baseServings,
        totalMin: recipe.totalMin,
        sourceUrl: recipe.sourceUrl,
        imageUrl: recipe.imageUrl,
        rating: recipe.rating,
        notes: recipe.notes,
        prepAhead: recipe.prepAhead,
        instructions: recipe.instructions,
        ingredients: ingredients.map((ingredient) => ({
          ...ingredientView(ingredient),
          scaling: ingredient.scaling,
        })),
      }}
    />
  );
}
