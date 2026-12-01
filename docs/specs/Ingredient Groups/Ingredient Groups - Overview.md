# Ingredient Groups - Overview

A recipe's ingredients can carry an optional group label ("Sauce", "Slaw"), and every view that lists them shows each group under its own subheading. The agent assigns groups; the scraper cannot, because a recipe page's structured data (schema.org `recipeIngredient`) is a flat list of strings.

## Problem

`ingredients` in `server/db/schema/recipes.ts` stores one ordered list per recipe, with `position` as its only structure. A dish with a sauce, slaw, or topping lists those ingredients in with the main dish's. 77 of the 150 recipes in production have steps that mention a sauce, dressing, glaze, marinade, topping, filling, slaw, salsa, crust, frosting, or rub (keyword match on 2026-11-30, so an overcount).

## Design

**Data.** Migration: `ALTER TABLE ingredients ADD COLUMN ingredient_group text`, nullable with no default, so existing rows are not rewritten and every recipe reads as ungrouped.

**API.** `Ingredient` and `IngredientInput` in `server/api/schemas.ts` gain `group: string | null`. On input the field is required but can be `null`, the same way `scaling` is: `plan-week` rewrites a recipe's whole list with `PATCH ?updateMask=ingredients`, and an optional field left out of that write would erase every group. Values are trimmed, single-spaced and lowercased, so `Sauce` and `sauce` are one group; an empty string becomes `null`, and the limit is 40 characters. The `:scale` response returns `group` per ingredient.

**Service.** `server/services/recipes.ts` gains `assertContiguousGroups`, run on every write that carries ingredients (create, update, `POST /plans/{plan}:commit`). It refuses, with a 400, a group whose ingredients are not adjacent in `position` order, and an ungrouped ingredient after any group. `listIngredients` and `scaleRecipe` return the group.

**Views.** The ingredient lists in `src/components/recipes/cook-view.tsx` and `src/components/recipes/shared-recipe.tsx` (used by `/r` and `/d`) split the ordered list into runs: ungrouped ingredients first with no heading, then each group under its name in title case. Groups appear in the order of their first ingredient. Crossing off in the cook view stays per ingredient id.

**Skills.** `add-recipe` groups only when the source shows separate component headings ("For the sauce:") or a step makes a component on its own, and only with at least two groups, or one group alongside ungrouped ingredients. `plan-week` and `scale-recipe` pass `group` through on every ingredient write.

**Unchanged.** The shopping list ignores groups; same-named ingredients in different groups still merge. Steps stay one numbered list.

## Decisions

| # | Decision | Settled |
|---|---|---|
| 1 | Storage | One nullable column, ordered by `position`; no groups table |
| 2 | Contiguity | Service refuses a split group with a 400 |
| 3 | Mixed lists | Allowed; ungrouped ingredients first, no heading |
| 4 | Label | Free text, trimmed, single-spaced and lowercased, max 40 characters, empty means none; views title-case it |
| 5 | Shopping list | Ignores groups |
| 6 | Views | Recipe page, cook view, `/r`, `/d` |
| 7 | Steps | Stay flat |
| 8 | When to group | Source headings or a separately made component, at least two groups; tested with 5 reps |
| 9 | Existing recipes | Reviewed agent backfill, filed last |
| 10 | Input field | `group` required but nullable, so a full-list write cannot erase groups |

## Rejected

- A groups table or an ordered group list on the recipe: a join and a second ordering to keep in sync with `position`.
- An optional `group` on input: a full-list write that leaves it out erases the groups.
- Scraper detection: the structured data has no groups to read.
- Sectioned steps: a separate feature.
