import { allRecipes } from "@server/services/recipes";

import { RecipeLibrary } from "@/components/recipes/recipe-library";

import { requireHousehold } from "../request";

export const dynamic = "force-dynamic";

export const metadata = { title: "Recipes — Provender" };

export default async function Recipes() {
  const recipes = await allRecipes(await requireHousehold());

  return (
    <RecipeLibrary
      recipes={recipes.map((recipe) => ({
        recipeId: recipe.id,
        title: recipe.title,
        imageUrl: recipe.imageUrl,
        baseServings: recipe.baseServings,
        totalMin: recipe.totalMin,
        tags: recipe.tags,
        rating: recipe.rating,
      }))}
    />
  );
}
