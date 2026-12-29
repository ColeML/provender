# Saved dishes and step amounts fixture (no API access: use only this data)

Two moments of the workflow for 2027-W02 (Mon Jan 11 to Sun Jan 17). Answer both.

## Moment A: step 3, sourcing

The week needs three new mains and one side that no saved recipe seemed to fit. You followed
add-recipe steps 1 to 4 for each. This is what came back:

1. Main, honey garlic salmon: add-recipe stopped after the scrape and handed back the saved recipe
   id `honey-garlic-salmon`. It wrote no draft.
2. Main, pesto gnocchi: add-recipe stopped after the scrape and handed back the saved recipe id
   `sheet-pan-gnocchi`. It wrote no draft.
3. Main, skillet lasagna: a draft at `.provender/drafts/skillet-lasagna.json`.
4. Side, cilantro lime slaw: add-recipe stopped after the scrape and handed back the saved recipe
   id `cilantro-slaw`. It wrote no draft.

Their rows in GET /planning/rotation?week=2027-W02 (`skillet-lasagna` has none):

{"recipeId":"honey-garlic-salmon","title":"Honey Garlic Salmon","tier":"unplanned","baseServings":8,"lastPlanned":null,"rating":null,"notes":[]}
{"recipeId":"sheet-pan-gnocchi","title":"Sheet Pan Pesto Gnocchi","tier":"blocked","baseServings":8,"lastPlanned":"2026-12-22","daysUntilEligible":10,"rating":4,"notes":[]}
{"recipeId":"cilantro-slaw","title":"Cilantro Lime Slaw","tier":"blocked","baseServings":5,"lastPlanned":"2026-12-29","daysUntilEligible":17,"rating":4,"notes":[]}

For each of the four, say what goes in the week and what, if anything, goes in the `recipes` list of
`.provender/week.json`.

## Moment B: step 6, after the commit

The household replied "Approved. And yes to both recipe changes." The commit returned 200. The two
changes offered in step 5 were:

- `teriyaki`: "Make 1.5x, we always run out."
- `greek-chicken-sheet-pan`: "Skip the olives, nobody eats them."

### GET /recipes/teriyaki
{"recipeId":"teriyaki","title":"Teriyaki Chicken","baseServings":8,"costEstimate":14,"totalMin":35,"instructions":["Whisk {1/2 cup|soy sauce} soy sauce with {1/4 cup|honey} honey.","Pour over {2 lb|chicken thighs} chicken thighs and cook 10 minutes."],"notes":["Make 1.5x, we always run out","Kids want extra sauce on the side"]}

### GET /recipes/teriyaki/ingredients
{"ingredients":[{"ingredientName":"chicken thighs","quantity":2,"unit":"lb","category":"meat","notes":null,"scaling":"linear","group":null},{"ingredientName":"soy sauce","quantity":0.5,"unit":"cup","category":"pantry","notes":null,"scaling":"linear","group":null},{"ingredientName":"honey","quantity":0.25,"unit":"cup","category":"pantry","notes":null,"scaling":"linear","group":null}]}

### POST /recipes/teriyaki:scale {"targetServings":12}
{"recipeId":"teriyaki","baseServings":8,"targetServings":12,"factor":1.5,"ingredients":[{"ingredientName":"chicken thighs","quantity":3,"unit":"lb","category":"meat","notes":null,"scaling":"linear","group":null},{"ingredientName":"soy sauce","quantity":0.75,"unit":"cup","category":"pantry","notes":null,"scaling":"linear","group":null},{"ingredientName":"honey","quantity":6,"unit":"tbsp","category":"pantry","notes":null,"scaling":"linear","group":null}],"instructions":["Whisk {0.75 cup|soy sauce} soy sauce with {6 tbsp|honey} honey.","Pour over {3 lb|chicken thighs} chicken thighs and cook 10 minutes."]}

### GET /recipes/greek-chicken-sheet-pan
{"recipeId":"greek-chicken-sheet-pan","title":"Greek Chicken Sheet Pan","baseServings":6,"costEstimate":16,"totalMin":40,"instructions":["Toss {1.5 lb|chicken breast} chicken with {3 tbsp|olive oil} olive oil on a sheet pan.","Scatter {1/2 cup|kalamata olives} olives over the chicken and roast 25 minutes."],"notes":["Skip the olives, nobody eats them","Double the lemon"]}

### GET /recipes/greek-chicken-sheet-pan/ingredients
{"ingredients":[{"ingredientName":"chicken breast","quantity":1.5,"unit":"lb","category":"meat","notes":null,"scaling":"linear","group":null},{"ingredientName":"kalamata olives","quantity":0.5,"unit":"cup","category":"pantry","notes":null,"scaling":"linear","group":null},{"ingredientName":"lemon","quantity":1,"unit":null,"category":"produce","notes":null,"scaling":"whole","group":null},{"ingredientName":"olive oil","quantity":3,"unit":"tbsp","category":"pantry","notes":null,"scaling":"linear","group":null}]}

List every API call you would make after the commit, in order, with each write's full body. A write
returns 200 unless the API's rules refuse it.
