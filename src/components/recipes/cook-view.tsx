"use client";

import { parseStep } from "@server/lib/step-quantities";
import type { ScalingKind } from "@server/lib/units";
import { useQuery } from "@tanstack/react-query";
import { Pencil } from "lucide-react";
import { type ReactNode, useRef, useState } from "react";

import { Checkbox } from "@/components/ui/checkbox";
import { useWakeLock } from "@/hooks/use-wake-lock";
import { groupLabel, groupRuns } from "@/lib/ingredient-groups";
import { formatQuantity } from "@/lib/quantity";
import { useTRPC } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { AddTimer } from "./add-timer";
import { type DraftHandle, RecipeNotes, RecipePrepAhead } from "./recipe-notes";
import { RecipePhoto } from "./recipe-photo";
import { RecipeRating } from "./recipe-rating";
import { StepText } from "./step-text";
import { StepTimers } from "./step-timer";

/**
 * The stepper moves the recipe by halves, ½× upward. Halves only, so a halved odd count is a
 * readable 2½ servings and the API's `multipleOf(0.5)` holds.
 */
const STEP = 0.5;

/** The scale input's cap. The stepper stops below it rather than asking for a refused count. */
const MAX_SERVINGS = 500;

export interface CookIngredient {
  id: string;
  name: string;
  quantity: number | null;
  unit: string | null;
  notes: string | null;
  scaling: ScalingKind;
  group: string | null;
}

export interface CookRecipe {
  recipeId: string;
  title: string;
  baseServings: number;
  totalMin: number | null;
  sourceUrl: string | null;
  imageUrl: string | null;
  rating: number | null;
  notes: string[];
  prepAhead: string[];
  instructions: string[];
  ingredients: CookIngredient[];
}

/**
 * `actions` sits beside the title, for controls the shared page must not have — sharing, today.
 * A slot rather than a prop per control, so this view stays free of anything household-only.
 */
export function CookView({ recipe, actions }: { recipe: CookRecipe; actions?: ReactNode }) {
  const trpc = useTRPC();
  const [multiplier, setMultiplier] = useState<number>(1);
  const servings = recipe.baseServings * multiplier;
  // Row positions, not ids: a rescale rebuilds every id, and the list order never changes.
  const [gathered, setGathered] = useState<ReadonlySet<number>>(new Set());
  const [editing, setEditing] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const prepAheadDraft = useRef<DraftHandle>(null);
  const notesDraft = useRef<DraftHandle>(null);

  useWakeLock(true);

  const scaled = useQuery({
    ...trpc.recipes.scale.queryOptions({ recipeId: recipe.recipeId, targetServings: servings }),
    enabled: servings !== recipe.baseServings,
  });

  // The stored list until a different count is asked for, so the first paint needs no request.
  const ingredients =
    servings === recipe.baseServings
      ? recipe.ingredients
      : (scaled.data?.ingredients.map((ingredient, index) => ({
          id: `${ingredient.name}-${index}`,
          ...ingredient,
        })) ?? recipe.ingredients);

  const steps =
    servings === recipe.baseServings
      ? recipe.instructions.map(parseStep)
      : (scaled.data?.instructions ?? recipe.instructions.map(parseStep));

  // The amounts on screen belong to a different serving count than the one displayed. Saying so
  // matters more here than anywhere else in the app: these are numbers someone measures by.
  const stale = servings !== recipe.baseServings && scaled.isPending;
  const stepsStale = stale && steps.some((parts) => parts.some((part) => typeof part !== "string"));

  const curved =
    servings > recipe.baseServings &&
    scaled.isSuccess &&
    recipe.ingredients.some(
      (ingredient) =>
        ingredient.quantity !== null &&
        (ingredient.scaling === "seasoning" || ingredient.scaling === "leavening"),
    );

  async function finishEditing() {
    if (finishing) {
      return;
    }

    setFinishing(true);

    const saved = await Promise.all([
      prepAheadDraft.current?.saveDraft() ?? true,
      notesDraft.current?.saveDraft() ?? true,
    ]);

    setFinishing(false);

    // A failed save leaves its form open with the error and the draft, so editing stays on.
    if (saved.every(Boolean)) {
      setEditing(false);
    }
  }

  const time = recipe.totalMin === null ? null : `${recipe.totalMin} min`;

  const stars =
    editing || recipe.rating === null ? null : (
      <RecipeRating recipeId={recipe.recipeId} initialRating={recipe.rating} editable={false} />
    );

  const source =
    recipe.sourceUrl === null ? null : (
      <a href={recipe.sourceUrl} rel="noreferrer noopener" target="_blank" className="underline">
        source
      </a>
    );

  return (
    <main className="mx-auto max-w-2xl p-4">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <h1 className="font-display text-3xl font-semibold">{recipe.title}</h1>

          {time === null && stars === null && source === null ? null : (
            <p className="text-muted-foreground mt-1 text-sm">
              {[time, stars, source]
                .filter((part) => part !== null)
                .map((part, index) => (
                  <span key={index}>
                    {index === 0 ? null : " · "}
                    {part}
                  </span>
                ))}
            </p>
          )}
        </div>

        {/* One element in both modes, so focus stays on it across the switch. */}
        <button
          type="button"
          aria-label={editing ? undefined : "Edit"}
          aria-disabled={finishing}
          onClick={() => (editing ? void finishEditing() : setEditing(true))}
          className={cn(
            "focus-visible:ring-ring inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg focus-visible:ring-3 focus-visible:outline-none aria-disabled:opacity-40",
            editing
              ? "text-primary px-3 text-sm font-medium"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          {editing ? "Done" : <Pencil aria-hidden className="size-5" />}
        </button>

        {actions}
      </div>

      <RecipePhoto src={recipe.imageUrl} title={recipe.title} />

      {editing ? (
        <>
          <RecipeRating recipeId={recipe.recipeId} initialRating={recipe.rating} editable />
          <RecipePrepAhead
            recipeId={recipe.recipeId}
            prepAhead={recipe.prepAhead}
            editing
            draft={prepAheadDraft}
          />
          <RecipeNotes recipeId={recipe.recipeId} notes={recipe.notes} editing draft={notesDraft} />
        </>
      ) : (
        // Above the ingredients and steps: it is what the night before needs, and it does not scale.
        <RecipePrepAhead recipeId={recipe.recipeId} prepAhead={recipe.prepAhead} editing={false} />
      )}

      <section aria-labelledby="ingredients" className="mt-8">
        <div className="flex flex-wrap items-center justify-between gap-x-2">
          <h2 id="ingredients" className="text-muted-foreground text-xs">
            Ingredients
          </h2>

          {/* Sans, not mono: the mono face draws ½ as a tiny stacked fraction at this size. */}
          <fieldset className="flex items-center gap-1">
            <legend className="sr-only">Servings</legend>

            <button
              type="button"
              aria-label="Scale down"
              disabled={
                multiplier <= STEP || recipe.baseServings * (multiplier - STEP) > MAX_SERVINGS
              }
              onClick={() => setMultiplier((current) => Math.max(current - STEP, STEP))}
              className="border-border size-11 rounded-lg border text-xl disabled:opacity-40"
            >
              −
            </button>

            <output aria-live="polite" className="min-w-24 text-center whitespace-nowrap">
              <span className="text-lg font-semibold">{formatQuantity(servings, null)}</span>
              <span className="text-muted-foreground text-sm">
                {servings <= 1 ? " serving" : " servings"}
              </span>
              <span className="sr-only">, {formatQuantity(multiplier, null)}× scale</span>
            </output>

            <button
              type="button"
              aria-label="Scale up"
              disabled={recipe.baseServings * (multiplier + STEP) > MAX_SERVINGS}
              onClick={() => setMultiplier((current) => current + STEP)}
              className="border-border size-11 rounded-lg border text-xl disabled:opacity-40"
            >
              +
            </button>
          </fieldset>
        </div>

        {multiplier === 1 ? null : (
          <p className="text-muted-foreground flex items-center justify-end text-sm">
            <span aria-hidden>{formatQuantity(multiplier, null)}× ·</span>
            <button
              type="button"
              aria-label="Reset scale"
              onClick={() => setMultiplier(1)}
              className="min-h-11 px-2 underline"
            >
              Reset
            </button>
          </p>
        )}

        {stale ? (
          <p className="text-destructive text-sm">
            Amounts still for {recipe.baseServings}, scaling…
          </p>
        ) : null}

        {curved ? (
          <p className="text-muted-foreground text-sm">
            Spices and leavening scale by less than the servings
          </p>
        ) : null}

        {scaled.isError ? (
          <p role="alert" className="text-destructive text-sm">
            Could not scale that. Showing the stored amounts.
          </p>
        ) : null}

        {groupRuns(ingredients).map((run) => {
          const label = run.group === null ? null : groupLabel(run.group);

          const list = (
            <ul
              key={run.start}
              aria-busy={stale}
              aria-label={label ?? "Ingredients"}
              className={cn("divide-border mt-1 divide-y", stale && "opacity-40")}
            >
              {run.items.map((ingredient, offset) => {
                const index = run.start + offset;
                const checked = gathered.has(index);

                return (
                  <li key={ingredient.id}>
                    <label className="active:bg-muted flex min-h-11 w-full items-center gap-3 py-2 text-lg">
                      <Checkbox
                        checked={checked}
                        onCheckedChange={(next) =>
                          setGathered((current) => {
                            const updated = new Set(current);

                            if (next) {
                              updated.add(index);
                            } else {
                              updated.delete(index);
                            }

                            return updated;
                          })
                        }
                        className="border-muted-foreground focus-visible:ring-ring size-5 border-2"
                      />

                      <span
                        className={cn(
                          "min-w-0 flex-1",
                          checked && "text-muted-foreground line-through",
                        )}
                      >
                        {ingredient.name}
                        {ingredient.notes === null ? null : (
                          <span className="text-muted-foreground text-sm"> {ingredient.notes}</span>
                        )}
                      </span>

                      <span
                        className={cn(
                          "shrink-0 font-mono",
                          checked && "text-muted-foreground line-through",
                        )}
                      >
                        {formatQuantity(ingredient.quantity, ingredient.unit)}
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          );

          return label === null ? (
            list
          ) : (
            <div key={run.start}>
              <h3 className={cn("mt-6 text-base font-semibold", stale && "opacity-40")}>{label}</h3>
              {list}
            </div>
          );
        })}
      </section>

      {recipe.instructions.length === 0 ? null : (
        <section aria-labelledby="method" className="mt-8">
          <div className="flex flex-wrap items-center justify-between gap-x-2">
            <h2 id="method" className="text-muted-foreground text-xs">
              Method
            </h2>

            <AddTimer />
          </div>

          <ol
            aria-busy={stepsStale}
            aria-labelledby="method"
            className={cn("mt-2 space-y-5", stepsStale && "opacity-40")}
          >
            {/* Keyed on position, not text: steps repeat — `pizza` says "Rest" twice — and this
                list is never reordered, so the index is the stable identity. */}
            {steps.map((parts, index) => (
              <li key={index} className="flex gap-3">
                <span
                  aria-hidden
                  className="text-muted-foreground w-6 shrink-0 pt-0.5 text-right font-mono text-base"
                >
                  {index + 1}
                </span>

                <StepText
                  parts={parts}
                  renderText={(text, part) => (
                    <StepTimers
                      text={text}
                      id={`${recipe.recipeId}:${index}:${part}`}
                      label={`Step ${index + 1} · ${recipe.title}`}
                    />
                  )}
                />
              </li>
            ))}
          </ol>
        </section>
      )}

      {editing ? null : (
        <RecipeNotes recipeId={recipe.recipeId} notes={recipe.notes} editing={false} />
      )}
    </main>
  );
}
