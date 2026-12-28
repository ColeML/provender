import { parseStep } from "@server/lib/step-quantities";
import { Fragment } from "react";

import { LogoMark } from "@/components/ui/logo-mark";
import { Wordmark } from "@/components/ui/wordmark";
import { groupLabel, groupRuns } from "@/lib/ingredient-groups";
import { formatQuantity } from "@/lib/quantity";

import { ReadOnlyList } from "./read-only-list";
import { RecipePhoto } from "./recipe-photo";
import { Step } from "./step";

export interface SharedIngredient {
  id: string;
  name: string;
  quantity: number | null;
  unit: string | null;
  notes: string | null;
  group: string | null;
}

/**
 * What a stranger holding a share link may see.
 *
 * Narrower than `CookRecipe` on purpose, and not by accident of what the page happens to pass:
 * there is no cost, no plan, and no recipe id, so a household-specific field cannot reach this
 * component even if a future caller hands it a whole database row.
 */
interface SharedRecipeView {
  title: string;
  baseServings: number;
  totalMin: number | null;
  sourceUrl: string | null;
  imageUrl: string | null;
  /** Unlike the notes, the dish's own: what anyone cooking it has to start the night before. */
  prepAhead: string[];
  instructions: string[];
  ingredients: SharedIngredient[];
}

interface Props {
  recipe: SharedRecipeView;
}

/**
 * The read-only recipe behind `/r/{token}`.
 *
 * A server component with no interactivity — `CookView` cannot be reused here because its serving
 * stepper calls tRPC to rescale, which answers UNAUTHORIZED to a visitor with no session. Nothing
 * on this page links back into the app: the only route a stranger can reach is this one.
 */
export function SharedRecipe({ recipe }: Props) {
  return (
    <main className="mx-auto max-w-2xl p-4">
      {/* Where the recipe came from. Not a link: this page never leads a stranger into the app. */}
      <p className="text-muted-foreground mb-6 flex items-center gap-2 text-sm">
        <LogoMark height={28} className="rounded-md dark:p-0.5" />
        <Wordmark />
      </p>

      <h1 className="font-display text-3xl font-semibold">{recipe.title}</h1>

      <p className="text-muted-foreground mt-1 text-sm">
        <span>Serves {recipe.baseServings}</span>
        {recipe.totalMin === null ? null : <span> · {recipe.totalMin} min</span>}
        {recipe.sourceUrl === null ? null : (
          <span>
            {" · "}
            <a
              href={recipe.sourceUrl}
              rel="noreferrer noopener"
              target="_blank"
              className="underline"
            >
              source
            </a>
          </span>
        )}
      </p>

      <RecipePhoto src={recipe.imageUrl} title={recipe.title} />

      <ReadOnlyList heading="Prep ahead" items={recipe.prepAhead} />

      <RecipeSections ingredients={recipe.ingredients} instructions={recipe.instructions} />
    </main>
  );
}

const SUBHEADING = { 2: "h3", 3: "h4", 4: "h5" } as const;

/**
 * The ingredients as stored and the numbered steps, shared by `/r` and `/d`.
 *
 * Labeled by `aria-label` rather than heading ids, because `/d` shows several recipes on one page.
 */
export function RecipeSections({
  ingredients,
  instructions,
  headingLevel = 2,
}: {
  ingredients: SharedIngredient[];
  instructions: string[];
  headingLevel?: 2 | 3 | 4;
}) {
  const Heading = `h${headingLevel}` as const;
  const GroupHeading = SUBHEADING[headingLevel];

  return (
    <>
      <section aria-label="Ingredients" className="mt-8">
        <Heading className="text-muted-foreground text-xs">Ingredients</Heading>

        {groupRuns(ingredients).map((run) => {
          const label = run.group === null ? null : groupLabel(run.group);

          return (
            <Fragment key={run.start}>
              {label === null ? null : (
                <GroupHeading className="mt-6 text-base font-semibold">{label}</GroupHeading>
              )}

              <ul aria-label={label ?? "Ingredients"} className="divide-border mt-1 divide-y">
                {run.items.map((ingredient) => (
                  <li key={ingredient.id} className="flex justify-between gap-4 py-2 text-lg">
                    <span>
                      {ingredient.name}
                      {ingredient.notes === null ? null : (
                        <span className="text-muted-foreground text-sm"> {ingredient.notes}</span>
                      )}
                    </span>

                    <span className="shrink-0 font-mono">
                      {formatQuantity(ingredient.quantity, ingredient.unit)}
                    </span>
                  </li>
                ))}
              </ul>
            </Fragment>
          );
        })}
      </section>

      {instructions.length === 0 ? null : (
        <section aria-label="Method" className="mt-8">
          <Heading className="text-muted-foreground text-xs">Method</Heading>

          <ol aria-label="Method" className="mt-2 space-y-5">
            {/* Keyed on position, as in `cook-view`: steps repeat and the list is never reordered. */}
            {instructions.map((instruction, index) => (
              <Step key={index} number={index + 1} parts={parseStep(instruction)} />
            ))}
          </ol>
        </section>
      )}
    </>
  );
}
