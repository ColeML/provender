# Ingredient Groups - Ticket Breakdown

## 1. Store an ingredient's group through the API

- **Type:** Task
- **Summary:** Recipe ingredients carry an optional `group` that the API stores, checks, and returns
- **Why:** The agent can save a recipe's components, and every later slice reads them from one place.
- **AC:**
  - Migration adds `ingredients.ingredient_group text` (nullable, no default); recipe create, `PATCH`, `GET /recipes/{id}/ingredients`, `:scale`, and `POST /plans/{plan}:commit` carry `group`, and `/openapi.json` shows it
  - An `IngredientInput` without `group` is refused with a 400 that names the field; `null` is accepted; a value is trimmed, `""` is stored as `null`, and over 40 characters is refused
  - A write whose group is split by another group or an ungrouped ingredient in `position` order is refused with a 400, and nothing is saved
  - `plan-week`, `scale-recipe`, and `add-recipe` pass `group` on every ingredient write, and their evals pass
  - The shopping list for a week with a grouped recipe is unchanged from the same recipe ungrouped
- **Size:** M
- **Blocks:** none

## 2. Show ingredient groups as subheadings

- **Type:** Story
- **Summary:** The recipe page, cook view, `/r`, and `/d` show each group's ingredients under its name
- **Why:** The cook sees what goes into the sauce apart from the main dish.
- **AC:**
  - Ungrouped ingredients show first with no heading, then each group under its name, in order of its first ingredient
  - A recipe with no groups renders exactly as today
  - Crossing off in the cook view still works per ingredient, and scaling keeps each ingredient under its group
  - `/r/{token}` and `/d/{token}` show the same groups
  - Walked at 375px, light and dark, with no console errors
- **Size:** S
- **Blocks:** Store an ingredient's group through the API

## 3. Group new recipes when the agent saves them

- **Type:** Story
- **Summary:** `add-recipe` assigns groups when the source has distinct components
- **Why:** New recipes arrive grouped without the household doing it by hand.
- **AC:**
  - `.claude/skills/add-recipe/SKILL.md` groups only when the source shows component headings or a step makes a component on its own, with at least two groups or one group alongside ungrouped ingredients
  - A same-named ingredient used in two components (butter for the batter and for the pan) goes under each group, with the same `scaling`
  - Eval cases cover a recipe that should be grouped and one that should not; 5 reps each, results in the commit message
- **Size:** S
- **Blocks:** Store an ingredient's group through the API

## 4. Group the existing recipe library

- **Type:** Task
- **Summary:** The agent proposes groups for the saved recipes, and the household approves them as one list
- **Why:** Dishes already in rotation get the same layout as new ones.
- **AC:**
  - The agent applies the `add-recipe` rule to every recipe, re-reading the source page where there is one, and lists only the recipes it would group, with each group's ingredients
  - Only approved recipes are written, through `PATCH /recipes/{id}?updateMask=ingredients`, with every other ingredient field unchanged
  - A recipe the household rejects or doesn't mention is untouched
- **Size:** S
- **Blocks:** Show ingredient groups as subheadings; Group new recipes when the agent saves them
