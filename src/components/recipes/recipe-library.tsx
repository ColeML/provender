"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Star } from "lucide-react";

import { EmptyState } from "@/components/ui/empty-state";
import { Verse } from "@/components/ui/verse";

import { RecipeThumbnail } from "./recipe-photo";

export interface LibraryRecipe {
  recipeId: string;
  title: string;
  imageUrl: string | null;
  baseServings: number;
  totalMin: number | null;
  tags: string[];
  rating: number | null;
}

/** Matches on title and tags, so "quick" and "instant pot" both find something. */
export function matches(recipe: Pick<LibraryRecipe, "title" | "tags">, query: string) {
  const haystack = `${recipe.title} ${recipe.tags.join(" ")}`.toLowerCase();

  return query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((term) => haystack.includes(term));
}

/** An empty library and a search with no hits are different absences, and read differently. */
function NothingToList({ query }: { query?: string }) {
  if (query === undefined) {
    return (
      <EmptyState
        hint="Paste a recipe link and ask Claude Code to save it."
        footer={<Verse reference="1 Timothy 6:17" />}
      >
        No recipes saved yet.
      </EmptyState>
    );
  }

  return <EmptyState>Nothing matches “{query}”.</EmptyState>;
}

export function RecipeLibrary({ recipes }: { recipes: LibraryRecipe[] }) {
  const [query, setQuery] = useState("");
  const found = useMemo(() => recipes.filter((recipe) => matches(recipe, query)), [recipes, query]);

  return (
    <main className="mx-auto max-w-2xl p-4 pb-16">
      <h1 className="font-display text-2xl font-semibold">Recipes</h1>

      <label className="mt-4 block">
        <span className="sr-only">Search recipes</span>

        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search by name or tag"
          className="border-muted-foreground bg-background focus-visible:ring-ring h-11 w-full rounded-lg border px-3 text-base focus-visible:ring-3 focus-visible:outline-none"
        />
      </label>

      <p className="text-muted-foreground mt-2 text-sm">
        {found.length === recipes.length
          ? `${recipes.length} recipes`
          : `${found.length} of ${recipes.length}`}
      </p>

      {found.length === 0 ? (
        <NothingToList query={recipes.length === 0 ? undefined : query} />
      ) : (
        <ul className="mt-6 space-y-6">
          {found.map((recipe) => (
            <li key={recipe.recipeId}>
              <Link
                href={`/recipes/${recipe.recipeId}`}
                className="focus-visible:ring-ring flex min-h-14 items-center gap-3 rounded-sm focus-visible:ring-3 focus-visible:outline-none"
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-lg leading-snug font-semibold">{recipe.title}</span>{" "}
                  <span className="text-muted-foreground block text-sm tabular-nums">
                    {recipe.rating === null ? null : (
                      <>
                        <Star aria-hidden className="mr-0.5 inline size-3.5 align-[-0.125em]" />
                        <span className="sr-only">rated </span>
                        {recipe.rating}
                        <span className="sr-only"> of 5, </span>
                        <span aria-hidden> · </span>
                      </>
                    )}
                    {recipe.baseServings} {recipe.baseServings === 1 ? "serving" : "servings"}
                    {recipe.totalMin === null ? null : ` · ${recipe.totalMin} min`}
                  </span>
                  {recipe.tags.length === 0 ? null : (
                    <span className="text-muted-foreground block truncate text-sm">
                      {recipe.tags.join(" · ")}
                    </span>
                  )}
                </span>

                <RecipeThumbnail src={recipe.imageUrl} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
