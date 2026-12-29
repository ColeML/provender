---
name: plan-week
description: Use when the user says "plan my week", "plan meals", "make a meal plan", or gives constraints like "$120, 5 dinners, quick Monday".
---

# Plan a week

You choose the menu. The API stores it. Nothing is written until the user approves.

## 1. Read the household

```bash
./scripts/prov GET /config
./scripts/prov GET '/weather?days=14'
./scripts/prov GET '/planning/rotation?week=<iso-week>'
./scripts/prov GET /weeks/<iso-week>/notes
```

`config` carries `people`, `location`, `default_budget`, `default_meals`, `dislikes`, `allergies`,
`dietary_restrictions`, `equipment`, `preferences`, `no_repeat_days`, and optionally
`new_mains_per_week`. Ask only for what the user is overriding. Every value is a string.

`weather` starts today. Use only the dates in the week you are planning.

`GET /planning/rotation` returns `recipes`, every recipe tiered. `unplanned` has never been
planned, `eligible` is outside `no_repeat_days`, `blocked` is inside it, and `daysUntilEligible`
says when it frees up. Both count from the planned week's Monday, or from today if that week has
started. The tier is the answer — do not recompute it from dates. Each row also carries
`baseServings`, the yield the recipe is stored at, which is what a day's `servings` takes in step 6.

`notes` are what the household wrote down for the week being planned, so read the week you are
planning and no other. Each has a `body` and a `date`; a null `date` means any day. An empty list
changes nothing.

## 2. Choose the menu

Apply in order:

1. **Allergies and dietary restrictions** — absolute.
2. **Notes.** A note is the household asking, so it overrides dislikes, repeat-avoidance and the
   novelty quota: plan the `blocked` main it names, the disliked dish it asks for, a known dish over
   a new one. A dated note applies to its day. A note that conflicts with rule 1 goes unhonored.
3. **Dislikes** — avoid unless the user asks.
4. **Weather.** Cold or wet → soups, braises, comfort food. Hot → grill, salads, no oven. Match the
   day to its forecast, not the week to an average. Skip this rule for a day with no forecast, and
   say so in step 5.
5. **Day preferences.** "Quick Monday" means ≤30 minutes, and say the number.
6. **Equipment honesty.** Cite a device in a day's note only if that recipe uses it. Verify after
   scraping, and change the note rather than the recipe.
7. **Repeat-avoidance, mains only.** Do not plan a `blocked` main. Offer them as a list the
   household can pull from — history records what was *planned*, not what was eaten. Sides may
   repeat freely.
8. **Novelty quota.** `new_mains_per_week` mains come from the `unplanned` tier — saved recipes the
   household already owns and has never planned. Scrape the web only once `unplanned` runs dry, or
   when the user asks for something new. Absent `new_mains_per_week`, the quota is a third of the
   week's mains, rounded up — 2 of 5, 3 of 7.
9. **Ratings.** Each rotation row carries `rating`, the household's 1–5 rating of the recipe.
   Drop mains rated 1–2 from the pool unless the user asks for one; favor 4–5. `rating: null`
   means unrated, not low-rated.
10. **Recipe notes.** Each rotation row carries `notes`, the household's tips on that recipe
    ("use a rotisserie chicken", "only when it's cold out"). Weigh them like ratings when
    choosing, and carry one into the day's note when it changes how the day goes: a shortcut, a
    longer time. A note asking for a lasting change to amounts or ingredients ("make 1.5x", "skip
    the olives") is not followed here. Raise it in step 5.
11. **Rotation for the rest.** Order whatever the earlier rules left in the pool — oldest
    `lastPlanned` first by default, overridden by weather, time or ingredient overlap. For mains, do
    not reach back into a tier or rating excluded above.
12. **Ingredient overlap.** Bias toward shared ingredients across the week — it cuts cost and
    waste.
13. **A side for every dinner.** Pair each main with a saved side that adds the vegetable or
    starch the main lacks. A main that already has both may take `none`.

## 3. Source the recipes

A dish the household already has is the cheaper choice, and re-scraping one saves it twice. For
each new main the quota calls for, find a real URL and follow **add-recipe** through its draft step
— steps 1 to 4. Stop there. Nothing is saved until the household approves the week.

Then check the draft's slug against the `recipes` list from step 1, which is the whole catalog:

- **Already there.** The dish was never new. Delete the draft. If that recipe is in the `unplanned`
  tier, plan the saved one instead — that is what the novelty quota wanted. Otherwise choose a
  different dish.
- **Not there.** Keep the draft. It will be committed with the week in step 6.

A side that rule 13 needs and no saved recipe fits is drafted the same way.

Never `PATCH` a recipe from here. A slug that collides belongs to a dish the household already
owns, and rewriting it changes something nobody asked to change. Step 6 has the two exceptions,
and both need the household's yes.

Check each side and dessert's `baseServings` against its day's `servings`. A recipe has one
stored yield, so a dish once scaled up for a potluck brings that batch to every week that reuses
it. One stored at more than a single batch for this meal goes to step 5. At 3x the day's
servings or more, the commit refuses it as it stands.

Rotate the source across the week and across weeks — new dishes that all come from one site are
one house style, not exploration:

| Site | Reach for it when |
| --- | --- |
| `budgetbytes.com` | cheap, reliable, the workhorse |
| `theseasonedmom.com` | family dinners, make-ahead |
| `dinneratthezoo.com` | kid-friendly weeknights |
| `thecozycook.com` | comfort food, skillet dinners |
| `damndelicious.net` | fast weeknight one-pots |
| `skinnytaste.com` | lighter mains |
| `saltandlavender.com` | creamy pastas and skillets |
| `therecipecritic.com` | crowd-pleasers |
| `cookingclassy.com` | well-tested standards |
| `gimmesomeoven.com` | casseroles, bakes |
| `thewoksoflife.com` | Chinese |
| `justonecookbook.com` | Japanese |
| `isabeleats.com` | Mexican |
| `themediterraneandish.com` | Mediterranean |
| `feastingathome.com` | seasonal, vegetable-forward |
| `loveandlemons.com` | vegetable-forward |
| `cookieandkate.com` | vegetarian |

The scraper reads schema.org JSON-LD, so any site publishing it works — this is a starting
rotation, not a permitted list.

## 4. Cost the week

Sum the per-recipe estimates. Over budget: swap the most expensive meals and re-estimate. Show the
arithmetic and mark which lines came from `./scripts/prov GET /prices` rather than a guess.

## 5. Validate, present the week and STOP

Build `.provender/week.json` as step 6 describes and check it before the household sees the week:

```bash
./scripts/prov POST '/plans/<iso-week>:commit?validateOnly=true' @.provender/week.json
```

This runs every check the commit runs and writes nothing. It stops at the first error, so resolve
that one and send the file again until a call succeeds:

- **`ALREADY_EXISTS` naming dates**: those days are already planned. Read what they hold with
  `GET /plans/<iso-week>`, which becomes a question below. Set `replaceExistingDays` to check the
  rest, and take it back out of the file once a call succeeds.
- **`FAILED_PRECONDITION` naming a side or extra**: it is stored at 3x the day's servings or more,
  which becomes a question below. To check the rest, take it off that day in the file, and out of
  `recipes` if it is a draft. Do not raise the day's `servings` to fit it.
- **`ALREADY_EXISTS` naming a recipe id**: the dish is already in the library, and step 3's slug
  check missed it. Drop that entry from `recipes` and follow step 3's "Already there" rule,
  costing the week again if the dish changes. `replaceExistingDays` does not clear this error.
- **`INVALID_ARGUMENT`** names a mistake in the payload or a draft. Fix it in the file, and in the
  draft it came from.
- **Anything else** is the API failing, not the week. Retry once, then present the week and say it
  could not be checked.

Then present the week. One block per day, every slot filled:

```
Mon 1/5: Chicken Tinga Tacos (chicken-tinga-tacos)
  Side: Cilantro Lime Rice (cilantro-lime-rice)
  Time: 40 min · Cost: $14 + $3
  Why: warmest night, a lighter dinner
```

`Side` is a saved recipe id, a draft from step 3, or `none: <the vegetable and starch the main
already has>`, picked by rule 13. `Cost` is the main plus the side; a `none` day shows the main
alone.

Then the total against the budget. Then one line per note: the day that answers it, or why it
went unhonored. Then one line per recipe note asking for a lasting change: what it asks, and an
offer to change the saved recipe. Then one line per oversized side or dessert from step 3: its
stored yield, and an offer to rescale the saved recipe to one batch or choose a different dish. Then
one line per day already planned: what is on it now, and whether to keep it or replace it.

Wait for approval. Write nothing yet.

## 6. Save, once approved

Store every recipe at the servings that will be cooked, so the shopping list never has to scale.
A day's `servings` is the main's `baseServings` from step 1, not a number derived from household
size. Where that yield will not cover the leftovers the household expects, say so rather than
writing a larger number the recipe cannot back.

Bring `.provender/week.json` up to date with the household's answers and send it once:

```bash
./scripts/prov POST '/plans/<iso-week>:commit' @.provender/week.json
```

`.provender/week.json` carries the whole week:

- `budgetTarget` — the number the week was costed against.
- `recipes` — the drafts held from step 3, each with its `recipeId` (the draft's slug) and its
  ingredients inline. Build this list by walking the approved days' `main`, `side` and `extras`: a
  draft no approved day names does not belong in the payload. A dish the household swapped out
  during review therefore drops out on its own.
- `days` — one entry per planned day, carrying `date`, `servings`, `status`, `notes`, `main`, `side`
  and `extras`. `side` is the id from the day's step 5 block, or `null` for `none`. The plan id is
  the ISO week (`2026-W37`) and every date must fall inside it.

The call is one transaction: it writes the recipes, the plan, the days and the history together, or
it writes nothing. There is no half-written week to clean up, and a retry after a failure is the
same call again.

`mealSlot` defaults to `dinner`, which is what a week of planning writes — lunches here are
leftovers. Pass `breakfast` or `lunch` only when the user asks for that meal specifically; a date
holds one of each.

**Every side and dessert is a saved recipe, linked by id.** A dish named only in prose is invisible
to the shopping list.

History is recorded for you, one entry per day's main. Do not call `POST /mealHistory`.

**A day that was already planned** may have been edited since, and `replaceExistingDays` discards
whatever is on it. Set it only when the household says to replace, and leave a day they are keeping
out of `days`, because the flag covers every day in the file.

**An error here** means something changed since step 5. Fix an `INVALID_ARGUMENT` and send again.
Take a planned day, an oversized side or a taken recipe id to the household and wait for the answer.

**Every ingredient in a list you send carries its `scaling` and its `group`**, copied from
`GET /recipes/<recipe>/ingredients` or the `:scale` response, in the order they came. A `PATCH`
that names `ingredients` replaces the whole list, and the API refuses one with an ingredient
missing either field, or with a group's ingredients split apart.

**An oversized side the household said yes to rescaling.** Before the commit, which refuses it
otherwise: follow **scale-recipe** down to one batch for this meal (the source's own yield, or
add-recipe's side target when that yield is itself 3x the day's servings), then
`PATCH /recipes/<recipe>?updateMask=baseServings,ingredients,instructions,costEstimate`. The
instructions and cost go too, since both were written for the larger batch. A side that is a
draft from step 3 has no saved recipe yet, so rescale the draft file instead.

**A recipe note the household said yes to.** After the commit, write the change to the recipe:

- An amount ("make 1.5x"): follow **scale-recipe** for the corrected list and steps, which writes
  nothing, then `PATCH /recipes/<recipe>?updateMask=baseServings,ingredients,instructions,costEstimate`
  with them and the cost of the new batch.
- An ingredient ("skip the olives"): `PATCH /recipes/<recipe>?updateMask=ingredients,instructions`
  with the edited list and steps. The API refuses a list that drops an ingredient a step still links
  to.

Once that write succeeds, `GET /recipes/<recipe>` and `PATCH /recipes/<recipe>?updateMask=notes`
with its current `notes` minus that one. The PATCH replaces the list, and the household may have
added a note since step 1.

## 7. Hand off

Report what was written and the total. Offer **build-shopping-list** next.
