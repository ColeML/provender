"use client";

import type { RecipeSummary } from "@server/services/recipes";
import { X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { matches } from "@/components/recipes/recipe-library";
import { RecipeThumbnail } from "@/components/recipes/recipe-photo";
import { DialogClose, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { FIELD } from "@/components/ui/field";
import { cn } from "@/lib/utils";

export interface RecipeChoice extends RecipeSummary {
  imageUrl: string | null;
  tags: string[];
  /** The latest date in the household's meal history, as `YYYY-MM-DD`. */
  lastPlanned: string | null;
}

interface Props {
  title: string;
  current: RecipeSummary | null;
  recipes: RecipeChoice[];
  onPick: (recipe: RecipeSummary) => void;
  /** Called from the current dish's Remove button. */
  onRemove?: () => void;
}

/** A sheet from the bottom edge on a phone, a centered dialog from `sm` up. */
export const SHEET =
  "top-auto bottom-0 left-0 flex max-h-[88dvh] max-w-none translate-x-0 translate-y-0 flex-col gap-4 rounded-t-2xl rounded-b-none p-4 pb-6 sm:top-1/2 sm:bottom-auto sm:left-1/2 sm:max-w-md sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl";
export const SHEET_ROW =
  "hover:bg-muted focus-visible:ring-ring flex min-h-16 w-full items-center gap-3 rounded-lg px-2 py-2 text-left focus-visible:ring-3 focus-visible:outline-none focus-visible:ring-inset";
export const CHIP =
  "bg-muted focus-visible:ring-ring inline-flex min-h-11 max-w-full items-center gap-1.5 rounded-full px-4 text-left text-sm focus-visible:ring-3 focus-visible:outline-none";

const DAY = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

function facts({ totalMin, costEstimate, lastPlanned }: RecipeChoice) {
  return [
    totalMin === null ? null : `${totalMin} min`,
    costEstimate === null ? null : `$${costEstimate.toFixed(2)}`,
    lastPlanned === null
      ? null
      : `last planned ${DAY.format(new Date(`${lastPlanned}T00:00:00Z`))}`,
  ]
    .filter((fact) => fact !== null)
    .join(" · ");
}

export function SheetHeader({ children }: { children: string }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <DialogTitle className="text-lg font-semibold">{children}</DialogTitle>
      <DialogClose
        aria-label="Close"
        className={cn(CHIP, "text-muted-foreground w-11 shrink-0 justify-center px-0")}
      >
        <X aria-hidden className="size-5" />
      </DialogClose>
    </div>
  );
}

export function DishPicker({ title, current, recipes, onPick, onRemove }: Props) {
  return (
    <DialogContent showCloseButton={false} className={SHEET}>
      <SheetHeader>{title}</SheetHeader>

      {current === null ? null : (
        <div>
          <p className="text-base">{current.title}</p>
          <div className="mt-2 flex gap-2">
            <Link href={`/recipes/${current.recipeId}`} className={CHIP}>
              Open recipe
            </Link>
            <DialogClose onClick={onRemove} className={cn(CHIP, "text-destructive")}>
              Remove
            </DialogClose>
          </div>
        </div>
      )}

      <RecipeSearch recipes={recipes} onPick={onPick} />
    </DialogContent>
  );
}

/** Inside the dialog's content, so closing it unmounts the search and the next open starts blank. */
function RecipeSearch({ recipes, onPick }: Pick<Props, "recipes" | "onPick">) {
  const [query, setQuery] = useState("");
  const found = recipes.filter((recipe) => matches(recipe, query));

  return (
    <>
      <input
        type="search"
        aria-label="Search recipes"
        placeholder="Search by name or tag"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        className={cn(FIELD, "w-full shrink-0")}
      />

      {/* A fixed height, so the sheet does not jump as the search narrows the list. */}
      <ul aria-label="Recipes" className="-mx-2 h-[56dvh] overflow-y-auto">
        {found.map((recipe) => (
          <li key={recipe.recipeId}>
            <DialogClose onClick={() => onPick(recipe)} className={SHEET_ROW}>
              <RecipeThumbnail src={recipe.imageUrl} />
              <span className="min-w-0">
                <span className="block text-base font-medium">{recipe.title}</span>{" "}
                <span className="text-muted-foreground block text-sm">{facts(recipe)}</span>
              </span>
            </DialogClose>
          </li>
        ))}

        {found.length === 0 ? (
          <li className="text-muted-foreground px-2 py-3 text-base">No recipes match.</li>
        ) : null}
      </ul>
    </>
  );
}
