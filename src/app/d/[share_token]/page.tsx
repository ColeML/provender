import { getSharedDay } from "@server/services/day-shares";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { dishesOf } from "@/components/plan/meals";
import { SharedDay } from "@/components/plan/shared-day";

import { ingredientView } from "../../ingredient-view";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

/**
 * A shared day, readable without a session.
 *
 * The token in the path is the whole key, and this page must never accept a date instead, or any
 * household's days could be read by guessing. `getSharedDay` is where that rule is enforced.
 */
export default async function Shared({ params }: { params: Promise<{ share_token: string }> }) {
  const { share_token } = await params;
  const shared = await getSharedDay(share_token);

  // Expired and never minted are deliberately the same answer, so a guesser learns nothing.
  if (shared === null) {
    notFound();
  }

  return (
    <SharedDay
      day={{
        date: shared.date,
        meals: shared.slots.map((slot) => ({
          mealSlot: slot.mealSlot,
          notes: slot.notes,
          dishes: dishesOf(slot).flatMap(({ role, recipe: { recipeId } }) => {
            const recipe = shared.recipes[recipeId];

            return recipe === undefined
              ? []
              : {
                  role,
                  title: recipe.title,
                  baseServings: recipe.baseServings,
                  totalMin: recipe.totalMin,
                  instructions: recipe.instructions,
                  ingredients: recipe.ingredients.map(ingredientView),
                };
          }),
        })),
      }}
    />
  );
}
