---
name: build-shopping-list
description: Use when the user says "build my shopping list", "make the grocery list", or "what do I need to buy", or just after a week is planned.
---

# Build the shopping list

The API stores the list. You do the merging, the aisles, and the prices.

## 1. Read the week

```bash
./scripts/prov GET /plans/<plan>          # e.g. 2026-W37
./scripts/prov GET /plans/<plan>/ingredients    # every main, side and extra, in one call
./scripts/prov GET /plans/<plan>/shoppingList   # `source: manual` items were added by hand
./scripts/prov GET /config                # pantry_staples
./scripts/prov GET /stores                # where the household shops, and what each is for
./scripts/prov GET /ingredientStores      # ingredients the household buys at a particular store
```

`ingredients` is unmerged: one entry per ingredient of each recipe, with its `recipeId` and
`dayCount`, how many of the week's meals use that recipe.

- **Quantities are for one cooking**, already at the servings that will be cooked. Multiply by the
  number of times the recipe is cooked: `dayCount`, less any day whose `notes` or `status` say it is
  leftovers. Do not re-scale them otherwise.
- **A recipe on a day's `main`, `side` or `extras` with no entry** has no ingredients saved. Name it
  in the report, since nothing for it reaches the list.

## 2. Merge across recipes

- **Same ingredient, compatible units** → sum. Convert with
  `./scripts/prov POST /units:convert` when needed.
- **Same ingredient, incompatible units** → separate lines. "2 cloves garlic" and "1 tsp garlic
  powder" are different products.
- **Same name, different form** → separate. Fresh and canned tomatoes are not interchangeable.
- **Round up to what a shop sells.** 1.3 onions is 2. 0.6 lb of beef is 1 lb.
- **Convert to how it is bought.** 37 tbsp of butter is 5 sticks; 19 eggs is 2 dozen.
- **A package unit carries its size.** When a line is bought by the box, can, package, jar, bag,
  bottle, container, tub or carton, put the size in the unit:
  `{"quantity": 1, "unit": "box (3.4 oz)"}`, read on `/shop` as `1 box (3.4 oz)`. Pudding,
  gelatin, cheese and canned goods each come in more than one common size, and a bare `1 box`
  leaves the shopper guessing. Keep it in the unit, not the name, so store rules still match the
  name.
  - **Where the size comes from.** Usually the ingredient's `notes` ("10.5 oz each"). An amount
    that is a sum of packages counts as one too: `43.5 oz` diced tomatoes noted "three 14.5 oz
    cans" is `3` of `can (14.5 oz)`.
  - **No size in the recipe.** Pick the smallest common size that covers the amount — 0.5 cup of
    grated parmesan is a `container (8 oz)` — and list the line among the estimates in the report,
    so the household knows it was a guess.
  - **Merging.** The same size from two recipes is summed. Two different sizes stay two lines,
    since they are different products. A recipe that gives no size takes the size another recipe
    gives for the same product, so one product does not split into a sized and an unsized line.

**Check each line against the `manual` items already on the list.** The household can add these
before the week is planned, usually because they ran out. One with `feedsRecipes` set was updated by
an earlier build and holds that build's amount: write its line again with the current amount. For
the rest:

- **The hand-added item covers it** → leave the line out. A hand-added `paprika` with no quantity
  covers the 2 tsp a recipe needs, and a `jar (2 oz)` line would put paprika on the list twice.
- **The recipes need more than it covers** → write the line with the recipes' amount. Under the
  same name and unit it updates the hand-added row; otherwise it is a second row. A `purchased` item
  keeps its tick, so say in the report how much more to buy.
- **An item named `<ingredient>, extra`** is bought on top of the recipes, so it covers nothing.

Two lines that resolve to the same name and unit are rejected as a duplicate — merge them before
writing.

## 3. Pick a store for each line

Skip this step when `/stores` is empty; every line goes out with no `store`.

- **An `only` rule is fixed.** The household buys that ingredient there and nowhere else. The API
  enforces it for an exact name match, but match it yourself too when the line is worded
  differently — "whole milk" is the `milk` Braum's sells, so name `store: "braums"` on it.
- **A rule without `only` is the usual store.** Keep it unless the week gives a reason not to:
  that store gets no other line this week, or a learned price elsewhere is much lower.
- **Everything else is your judgment, from each store's `notes`.** They say what the household
  uses a store for — "cheapest produce", "only on Fridays", "skip for meat". A learned price in
  `/prices` names its store too, so compare like for like.
- **Count trips.** Do not send one or two lines to a store nothing else needs this week to save a
  little; put them at the `primary` store. A store an `only` rule already forces a trip to is the
  exception — it is being visited anyway, so its other strengths are in play.
- Leave `store` off a line to let the API decide: the usual store from a rule, then the primary.

## 4. Price each line

In order: a match from `./scripts/prov GET /prices` — at the line's store when there is one —
then `./scripts/prov GET '/kroger/prices?term=<item>'`, then your own estimate. Say which lines
were estimated. A learned price is for one of its `unit`: `each` matches a line with no unit, and a
package such as `bag (5 lb)` is priced by how many packages cover the line.

Kroger is opt-in and answers `FAILED_PRECONDITION` when the deployment has no credentials or the
household has picked no store. Skip that tier for the rest of the list the first time it does.
It returns every match, including deli slices for "chicken breast" — pick the one the recipe
meant, or fall through to an estimate.

## 5. Mark what the household already has

Set `haveAlready: true` for anything in `pantry_staples`, and for long-life goods a household that
cooks weekly already owns — flour, sugar, vinegars, dried spices, extracts. These stay on the list
and drop out of the total, so the number reflects the actual shop.

## 6. Write it

```bash
./scripts/prov PUT '/plans/<plan>/shoppingList' @items.json
```

A `PUT` replaces what the plan calls for and leaves alone both the shopper's ticks and anything
they added by hand, so rebuilding after a late-planned day is safe. Each item carries its `store`
id; an unknown one is refused, so use ids from `/stores`.

## 7. Report

Item count, estimated total against the plan's `budgetTarget`, and — when it is over — which lines
are driving it. When the list spans stores, give each store's item count and subtotal, and say
why any store got lines its notes or rules did not call for. Name each hand-added item that
overlaps a recipe and what you did about it, and any that has no price and so is missing from the
total. Say the list is at `/shop`, where it can be narrowed to one store.
