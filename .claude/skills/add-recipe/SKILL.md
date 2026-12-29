---
name: add-recipe
description: Use when the user pastes a recipe link, or says "save this recipe", "add this recipe", or "scrape this".
---

# Add a recipe

`./scripts/prov` calls the API and prints JSON. Read `./scripts/prov GET /openapi.json` when a
response surprises you, rather than guessing.

## 1. Scrape

```bash
./scripts/prov POST /recipes:scrape '{"url":"<url>"}'
```

Returns a draft and saves nothing: title, image, servings, times, raw `ingredients` lines, steps.

`INVALID_ARGUMENT` means the page publishes nothing machine-readable. Read it yourself and build
the same shape by hand.

`UNAVAILABLE` means the server could not load the page, usually because the site blocks its
datacenter address. Fetch the page from this machine, which sends the same browser headers and
has the API parse it:

```bash
./scripts/parse-page '<url>'
```

It prints the same draft as the scrape. When it fails:

- `INVALID_ARGUMENT`, or exit 3 (even the page's recipe data is over the 4.5 MB upload limit): read the HTML at the
  path it prints and build the same shape by hand.
- Exit 2: the page did not load here either. Only now stop and check the URL with the user. The
  same dish from elsewhere is a different dish, and ingredients reasoned out from a title are
  invented — either writes a recipe into the real library that nobody chose.
- Any other error: show it to the user and stop.

Before parsing the draft, look for the dish in the library:

```bash
./scripts/prov GET "/recipes?sourceUrl=$(jq -rn --arg url '<url>' '$url | @uri')"
./scripts/prov GET /planning/rotation
```

The first returns the recipes saved from this page, whatever the link's query. On a site that tells
its recipes apart by query (`/recipe?id=12`), only a row whose `sourceUrl` has the same id counts.
The second lists every saved recipe, so read its titles for the same dish from another page or under
another name. When either finds one, stop here and write no draft:

- A person pasted the link: give them the saved recipe's id, title and servings, and ask whether to
  replace it, keep both, or leave it as it is.
- Another workflow asked for the draft: hand it the saved recipe's id instead, to plan or to
  drop for a different dish.

## 2. Judge what the page could not

Trust `baseServings` only when `yieldText` says servings. `"1 loaf"` parses to 1, and a recipe
stored at 1 serving multiplies by the target when scaled.

Parse each raw line, so `"2 cloves garlic, minced"` becomes
`{ingredientName: "garlic", quantity: 2, unit: "clove", category: "produce", notes: "minced", scaling: "whole", group: null}`.

- `category` is `produce`, `meat`, `dairy`, `bakery`, `frozen`, `pantry` or `other` — the shopping
  list groups by it.
- `scaling` sets how the amount grows when the recipe is scaled up. Every ingredient needs one, or
  the API refuses the save:
  - `seasoning` — spices, salt, pepper, dried herbs, extracts such as vanilla.
  - `leavening` — yeast, baking powder, baking soda.
  - `whole` — items counted whole: eggs, cans, garlic cloves.
  - `linear` — everything else, including fresh herbs, sauces, oil and butter.

  An ingredient listed twice (butter for the batter and butter for the pan) takes the same
  `scaling` both times.
- `group` names a component the recipe makes on its own, such as a glaze or a dressing, and is
  `null` for everything else. Every ingredient needs the field, or the API refuses the save. Group
  only when the source shows a component heading ("For the glaze:") or a step makes a component
  on its own ("Make the dressing: whisk the oil, vinegar..."), and never put every ingredient in
  one group. Most recipes have no groups: a second bowl of dry ingredients and butter for the pan
  are steps, not components.
  - Name a group after its component, lowercase, without "for the": `glaze`, `lemon dressing`.
  - A heading line is not an ingredient. Drop it.
  - Order the list as the ungrouped ingredients first, then each group as one block, in the order
    the source gives the groups. An ungrouped line the source lists after a group, such as
    `lemon wedges, for serving`, moves up with the other ungrouped ones. The API refuses any other
    order.
  - An ingredient used in two components (butter for the cake and for the streusel) is listed
    once in each, with the same `scaling`.
- Qualifiers ("minced", "divided") belong in `notes`, so the name stays mergeable. "To taste" is
  `quantity: null`.
- An ingredient counted in packages (box, can, package, jar, bag, bottle, container, tub, carton)
  keeps the source's package size in `notes`: `{quantity: 1, unit: "box", notes: "3.4 oz"}` for
  "1 (3.4 oz) box instant pudding". Pudding, gelatin and canned goods each come in more than one
  common size, and the shopping list reads the size from here.
- The shopping list keys a row on name plus unit, so reuse the unit a saved recipe already uses
  for that ingredient, or the two lines never merge.
- Add `tags`: cuisine, "quick", equipment, "kid-friendly".

Mark each amount in a step that measures out an ingredient by putting it in braces, and end every
brace with `|` and the `ingredientName` it measures, spelled as in this draft:
`Whisk {1/3 cup|mayonnaise} mayonnaise with the honey`, `Fill all {8|flour tortillas} tortillas`.
The recipe page scales a marked amount on that ingredient's curve and shows the rest of the step
as written. Link the ingredient being measured even when the step calls it something else: "the
browned butter" from an ingredient named `unsalted butter` takes `|unsalted butter`. Leave
unmarked anything that stays put when the batch grows: temperatures, times, pan and cut sizes, and
a per-piece portion such as `1/3 cup batter per waffle`. A brace holds a whole number, a decimal,
`1/3` or `1 1/2`, an optional unit, then the link. The API refuses anything else, and a link that
matches no ingredient of the recipe, ignoring case. Drop a second measure in parentheses, such as
`(19g)`, since it would not scale.
- `prepAhead` lists what has to be started the night before, read from the steps: marinating,
  brining, soaking, an overnight chill or rest, thawing, overnight oats or chia. One task per
  element, written for the evening before and carrying the wait the steps give:
  `"Marinate the chicken in the fridge (8–24 hours)."` Steps that call for none of these get `[]`,
  the usual case, and a wait that fits before dinner, such as a 30-minute marinade, stays in the
  steps. Write each task as plain text that names the food without an amount and uses no braces:
  a task does not scale with the servings, so "Soak the black beans", not "Soak 2 cups of beans".
- `costEstimate` covers the whole recipe. Price from `./scripts/prov GET /prices` first, then
  `./scripts/prov GET '/kroger/prices?term=<item>'`, then estimate the rest; count
  `config.pantry_staples` as free and say which lines you estimated. Kroger is opt-in and answers
  `FAILED_PRECONDITION` when it is unconfigured — skip that tier for the rest of the recipe the
  first time it does. `/prices` is what the household actually paid, so a guess does not belong
  in it.

## 3. Set the servings the household will cook

`./scripts/prov GET /config` holds the household. Derive the target from `people` and
`preferences` — today a main covers next-day lunches at `people` x 2, and a side is 60-65% of
that, so `people` x 1.2 rounded up. Treat a dish that could be either as a main and say so.

A single-batch dish overrides both: a sheet-pan pizza and a whole roast feed what they feed.

The shopping list reads stored quantities as-is and never re-scales, so the draft has to end up at
the target. Step 4 does that arithmetic through the API.

## 4. Write the draft

Write it at the source's own yield and amounts first:

```bash
mkdir -p .provender/drafts
cat > .provender/drafts/<slug>.json <<'JSON'
{
  "title": "Marinated Skirt Steak",
  "sourceUrl": "https://example.com/skirt-steak",
  "imageUrl": "https://example.com/skirt-steak.jpg",
  "baseServings": 4,
  "prepMin": 15,
  "cookMin": 10,
  "totalMin": 25,
  "costEstimate": 18.5,
  "tags": ["quick", "grill"],
  "ingredients": [
    { "ingredientName": "skirt steak", "quantity": 2, "unit": "lb", "category": "meat", "notes": null, "scaling": "linear", "group": null },
    { "ingredientName": "kosher salt", "quantity": 1, "unit": "tsp", "category": "pantry", "notes": null, "scaling": "seasoning", "group": null }
  ],
  "instructions": ["Season {2 lb|skirt steak} skirt steak with the salt and marinate in the fridge for 8 to 24 hours.", "Grill 4 minutes per side."],
  "prepAhead": ["Season the skirt steak and marinate it in the fridge (8–24 hours)."]
}
JSON
```

Where step 3's target differs from that yield, scale the file:

```bash
draft=.provender/drafts/<slug>.json
jq '. + {targetServings: <n>}' $draft > .provender/to-scale.json &&
  ./scripts/prov POST /recipes:scale @.provender/to-scale.json > .provender/scaled.json &&
  jq -s '.[0] + (.[1] | {baseServings: .targetServings, ingredients, instructions})' \
    $draft .provender/scaled.json > .provender/to-scale.json &&
  mv .provender/to-scale.json $draft
```

That puts every ingredient and every marked step amount on its curve. Then edit what the call leaves
at the source's yield: `costEstimate`, an amount written in an ingredient's `notes`, and the times
when the larger batch cooks in shifts. Where several braces share one `whole` ingredient, each was
rounded on its own, so make them add up to its amount in the list.

The slug is the title, lowercase and hyphenated, letters, digits and hyphens only — an ampersand or
an apostrophe is dropped, not kept. The file holds exactly the body `POST /recipes` takes —
nothing is written to the library yet.

A caller that owns an approval gate stops here and hands the draft to that gate: **plan-week** does,
because a week the household rejects must leave no recipes behind. On its own, `add-recipe` carries
straight on to step 5 — the user pasting a link *was* the approval, so there is no gate to wait for.

## 5. Save

Skip this step if you were asked only for a draft rather than a saved recipe — that request came
from another workflow, not from a person pasting a link, and that workflow's own commit is what
writes the draft to the library.

```bash
./scripts/prov POST '/recipes?recipeId=<slug>' @.provender/drafts/<slug>.json
./scripts/prov GET /recipes/<slug>/ingredients
```

`ALREADY_EXISTS` means another dish holds that slug: pick a more specific one. When the user chose to
replace the recipe step 1 found, PATCH that one instead of creating:

```bash
./scripts/prov PATCH '/recipes/<saved id>?updateMask=title,sourceUrl,imageUrl,baseServings,prepMin,cookMin,totalMin,costEstimate,tags,ingredients,instructions,prepAhead' @.provender/drafts/<slug>.json
```

The create response omits the ingredients, so read them back to confirm they landed.

Report the `recipeId`, the servings, and the cost estimate.
