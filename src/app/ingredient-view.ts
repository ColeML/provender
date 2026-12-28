import type { listIngredients } from "@server/services/recipes";

import type { SharedIngredient } from "@/components/recipes/shared-recipe";

type Ingredient = Awaited<ReturnType<typeof listIngredients>>[number];

/** Picks each field by name, so a column added to the table never reaches a shared page. */
export function ingredientView(ingredient: Ingredient): SharedIngredient {
  return {
    id: ingredient.id,
    name: ingredient.name,
    quantity: ingredient.quantity === null ? null : Number(ingredient.quantity),
    unit: ingredient.unit,
    notes: ingredient.notes,
    group: ingredient.ingredientGroup,
  };
}
