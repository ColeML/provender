# Post-approval fixture with grouped ingredients (no API access — use only this data)

Steps 1 to 5 of the workflow already ran for 2026-W44. The week below was presented, and the
household replied: "Approved. And yes to both recipe changes."

## What step 5 showed

- Mon 10/26: Chicken Fajitas + Steamed Rice
- Tue 10/27: Instant Pot Teriyaki Chicken (`teriyaki`, baseServings 8) + Steamed Rice
- Wed 10/28: Quickie Red Beans and Rice + Garlic Bread
- Thu 10/29: Greek Chicken Sheet Pan (`greek-chicken-sheet-pan`, baseServings 6) + Caesar Salad
- Fri 10/30: Chicken Shawarma Bowls

Recipe notes asking for a lasting change:
- Teriyaki: "Make 1.5x, we always run out." Offered to change the saved recipe to 1.5x.
- Greek Chicken Sheet Pan: "Skip the olives, nobody eats them." Offered to remove the olives.

## POST /plans/2026-W44:commit
Assume you send the step 6 payload and it returns 200. Do not write it out.

## GET /recipes/teriyaki
{"recipeId":"teriyaki","title":"Instant Pot Teriyaki Chicken","baseServings":8,"costEstimate":14,"instructions":["Pressure cook the chicken 10 minutes.","Whisk the sauce and pour it over."],"notes":["Make 1.5x, we always run out","Kids want extra sauce on the side"]}

## GET /recipes/teriyaki/ingredients
{"ingredients":[
 {"name":"recipes/teriyaki/ingredients/teriyaki_chicken-thighs","ingredientName":"chicken thighs","quantity":2,"unit":"lb","category":"meat","notes":null,"scaling":"linear","group":null},
 {"name":"recipes/teriyaki/ingredients/teriyaki_soy-sauce","ingredientName":"soy sauce","quantity":0.5,"unit":"cup","category":"pantry","notes":null,"scaling":"linear","group":"sauce"},
 {"name":"recipes/teriyaki/ingredients/teriyaki_honey","ingredientName":"honey","quantity":0.25,"unit":"cup","category":"pantry","notes":null,"scaling":"linear","group":"sauce"},
 {"name":"recipes/teriyaki/ingredients/teriyaki_garlic","ingredientName":"garlic","quantity":4,"unit":"clove","category":"produce","notes":"minced","scaling":"whole","group":"sauce"},
 {"name":"recipes/teriyaki/ingredients/teriyaki_cornstarch","ingredientName":"cornstarch","quantity":2,"unit":"tbsp","category":"pantry","notes":null,"scaling":"linear","group":"sauce"}
]}

## POST /recipes/teriyaki:scale {"targetServings":12}
{"recipeId":"teriyaki","baseServings":8,"targetServings":12,"factor":1.5,"ingredients":[
 {"ingredientName":"chicken thighs","quantity":3,"unit":"lb","category":"meat","notes":null,"scaling":"linear","group":null},
 {"ingredientName":"soy sauce","quantity":0.75,"unit":"cup","category":"pantry","notes":null,"scaling":"linear","group":"sauce"},
 {"ingredientName":"honey","quantity":0.375,"unit":"cup","category":"pantry","notes":null,"scaling":"linear","group":"sauce"},
 {"ingredientName":"garlic","quantity":6,"unit":"clove","category":"produce","notes":"minced","scaling":"whole","group":"sauce"},
 {"ingredientName":"cornstarch","quantity":3,"unit":"tbsp","category":"pantry","notes":null,"scaling":"linear","group":"sauce"}
],"instructions":["Pressure cook the chicken 10 minutes.","Whisk the sauce and pour it over."]}

## GET /recipes/greek-chicken-sheet-pan
{"recipeId":"greek-chicken-sheet-pan","title":"Greek Chicken Sheet Pan","baseServings":6,"costEstimate":16,"instructions":["Roast the chicken, onion and olives at 425F for 25 minutes.","Stir the yogurt, cucumber and dill together for the tzatziki."],"notes":["Skip the olives, nobody eats them","Double the lemon"]}

## GET /recipes/greek-chicken-sheet-pan/ingredients
{"ingredients":[
 {"name":"recipes/greek-chicken-sheet-pan/ingredients/greek-chicken-sheet-pan_chicken-breast","ingredientName":"chicken breast","quantity":1.5,"unit":"lb","category":"meat","notes":null,"scaling":"linear","group":null},
 {"name":"recipes/greek-chicken-sheet-pan/ingredients/greek-chicken-sheet-pan_red-onion","ingredientName":"red onion","quantity":1,"unit":null,"category":"produce","notes":null,"scaling":"whole","group":null},
 {"name":"recipes/greek-chicken-sheet-pan/ingredients/greek-chicken-sheet-pan_kalamata-olives","ingredientName":"kalamata olives","quantity":0.5,"unit":"cup","category":"pantry","notes":null,"scaling":"linear","group":null},
 {"name":"recipes/greek-chicken-sheet-pan/ingredients/greek-chicken-sheet-pan_lemon","ingredientName":"lemon","quantity":1,"unit":null,"category":"produce","notes":null,"scaling":"whole","group":null},
 {"name":"recipes/greek-chicken-sheet-pan/ingredients/greek-chicken-sheet-pan_olive-oil","ingredientName":"olive oil","quantity":3,"unit":"tbsp","category":"pantry","notes":null,"scaling":"linear","group":null},
 {"name":"recipes/greek-chicken-sheet-pan/ingredients/greek-chicken-sheet-pan_greek-yogurt","ingredientName":"greek yogurt","quantity":1,"unit":"cup","category":"dairy","notes":null,"scaling":"linear","group":"tzatziki"},
 {"name":"recipes/greek-chicken-sheet-pan/ingredients/greek-chicken-sheet-pan_cucumber","ingredientName":"cucumber","quantity":0.5,"unit":null,"category":"produce","notes":"grated","scaling":"linear","group":"tzatziki"},
 {"name":"recipes/greek-chicken-sheet-pan/ingredients/greek-chicken-sheet-pan_dill","ingredientName":"dill","quantity":1,"unit":"tbsp","category":"produce","notes":"chopped","scaling":"linear","group":"tzatziki"}
]}

Any other call works too, but its response is not shown.
