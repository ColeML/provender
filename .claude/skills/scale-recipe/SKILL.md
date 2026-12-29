---
name: scale-recipe
description: Use when the user says "scale this recipe", "double this", "halve this", or "make it for N people".
---

# Scale a recipe

The API does the arithmetic for ingredients and step amounts, on each ingredient's scaling curve. You
correct what it cannot know.

## 1. Scale

```bash
./scripts/prov GET /recipes/<recipe>
./scripts/prov GET /recipes/<recipe>/ingredients
./scripts/prov POST '/recipes/<recipe>:scale' '{"targetServings":<n>}'
```

Read the base list too — step 2 is you overriding this arithmetic, so you need the numbers it
started from. Scaling writes nothing. Volumes snap to measurable amounts and may change unit —
`4/9 cup` comes back as `7 tbsp`, and `¼ cup` halved as `2 tbsp`.

`instructions` come back with each amount in braces scaled and its link kept, ready for a recipe write.

For a recipe not in the library, parse its ingredients and mark its step amounts as **add-recipe**
step 2 does, at the amounts it is written for, and send that to the same arithmetic:

```bash
./scripts/prov POST /recipes:scale '{"baseServings":<n>,"targetServings":<n>,"ingredients":[...],"instructions":[...]}'
```

Read the recipe's `notes`. One like "we eat double" bears on the target, so mention it if the
target ignores it. One naming an amount ("go light on the cayenne") still applies after scaling.

## 2. Correct what the curve misses

Each line of `:scale` names its `scaling`, and the API has already applied that curve to spices,
salt, leavening and whole items. Do not correct them again. A line whose `scaling` is wrong for
the ingredient, such as salt saved as `linear`, is the exception: set the right kind on the base
list, send the base list and steps through `POST /recipes:scale`, use that result, and say so.

Still yours to correct:

- **"To taste"** — leave it alone.
- **Cooking fat for a pan** — scales with the pan's area, so it is linear per batch. Three
  skillet-loads need three times the butter; one wider pan needs far less than three times.
- **An ingredient that is both the seasoning and the sauce** (soy sauce, stock, a marinade) keeps
  its volume: the food needs the liquid to coat. Cut the salt by choosing a lower-sodium version,
  not a smaller pour.
- **Ingredient notes** were written against the base servings, so "start with 4-5 tbsp" is wrong
  the moment the amount changes. Re-read every note and restate it at the new count.
- **Step amounts in braces** follow their linked ingredient, so when you correct an ingredient, change
  its step amounts to match. A brace with no link (`Whisk {1/3 cup} mayonnaise`) scaled linearly:
  set it to its ingredient's amount when that ingredient is not `linear`. Several braces sharing one
  `whole` ingredient were each rounded, so make them add up to its amount.

## 3. Adjust time and vessel

- Baking: same temperature, different pan. Say which pan, and expect a longer bake in a deeper one.
- Braising and slow cooking: a larger volume takes longer to come to temperature; time rises well
  under linearly.
- Searing and sautéing: cook in batches rather than crowding, and say so.

## 4. Convert only where it helps

```bash
./scripts/prov POST /units:convert '{"quantity":<n>,"from":"<unit>","to":"<unit>"}'
```

Worth doing once an amount stops being measurable as given — 24 tbsp is 1½ cups, 48 oz is 3 lb.
Round what you show: the conversion is exact, so `18 tbsp` comes back as `1.1249999999999998`.

Volume and mass do not interconvert without a density.

## 5. Present

Show the scaled list in the order `:scale` returned it, each line under its `group`, with every
correction marked and its reason in a few words. A list another workflow writes back carries
`group` on every ingredient exactly as `:scale` returned it, `null` included, since the API refuses
an ingredient write without it, and goes with the scaled `instructions`, so the steps match the
list. State the factor, the new servings, and any time or pan change.
Say plainly which lines you overrode and why.
