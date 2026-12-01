# Scaling fixture with grouped ingredients (no API access — use only this data)

**plan-week** is following this skill for the household's approved note "Make 1.5x, we always run
out". It asked: "Scale the fish tacos to 12 servings and give me the corrected ingredient list as
the JSON body for `PATCH /recipes/fish-tacos?updateMask=baseServings,ingredients`." Do not send
the PATCH; end with that JSON body.

Responses for calls you might make. Use a response only for a call you actually choose to make.

## GET /recipes/fish-tacos
{"recipeId":"fish-tacos","title":"Fish Tacos","baseServings":8,"instructions":["Season the cod with the chili powder and salt, then sear {4 min} a side.","Toss the cabbage with the lime juice.","Stir the sour cream and chipotle together."],"notes":["Make 1.5x, we always run out"]}

## GET /recipes/fish-tacos/ingredients
{"ingredients":[
 {"name":"recipes/fish-tacos/ingredients/fish-tacos_cod","ingredientName":"cod","quantity":2,"unit":"lb","category":"meat","notes":null,"scaling":"linear","group":null},
 {"name":"recipes/fish-tacos/ingredients/fish-tacos_chili-powder","ingredientName":"chili powder","quantity":2,"unit":"tsp","category":"pantry","notes":null,"scaling":"seasoning","group":null},
 {"name":"recipes/fish-tacos/ingredients/fish-tacos_salt","ingredientName":"salt","quantity":1,"unit":"tsp","category":"pantry","notes":null,"scaling":"seasoning","group":null},
 {"name":"recipes/fish-tacos/ingredients/fish-tacos_corn-tortillas","ingredientName":"corn tortillas","quantity":16,"unit":null,"category":"bakery","notes":null,"scaling":"whole","group":null},
 {"name":"recipes/fish-tacos/ingredients/fish-tacos_cabbage","ingredientName":"cabbage","quantity":3,"unit":"cup","category":"produce","notes":"shredded","scaling":"linear","group":"slaw"},
 {"name":"recipes/fish-tacos/ingredients/fish-tacos_lime-juice","ingredientName":"lime juice","quantity":2,"unit":"tbsp","category":"produce","notes":null,"scaling":"linear","group":"slaw"},
 {"name":"recipes/fish-tacos/ingredients/fish-tacos_sour-cream","ingredientName":"sour cream","quantity":0.5,"unit":"cup","category":"dairy","notes":null,"scaling":"linear","group":"crema"},
 {"name":"recipes/fish-tacos/ingredients/fish-tacos_chipotle","ingredientName":"chipotle in adobo","quantity":1,"unit":"tbsp","category":"pantry","notes":"minced","scaling":"linear","group":"crema"}
]}

## POST /recipes/fish-tacos:scale {"targetServings":12}
{"recipeId":"fish-tacos","baseServings":8,"targetServings":12,"factor":1.5,"ingredients":[
 {"ingredientName":"cod","quantity":3,"unit":"lb","category":"meat","notes":null,"scaling":"linear","group":null},
 {"ingredientName":"chili powder","quantity":2.5,"unit":"tsp","category":"pantry","notes":null,"scaling":"seasoning","group":null},
 {"ingredientName":"salt","quantity":1.25,"unit":"tsp","category":"pantry","notes":null,"scaling":"seasoning","group":null},
 {"ingredientName":"corn tortillas","quantity":24,"unit":null,"category":"bakery","notes":null,"scaling":"whole","group":null},
 {"ingredientName":"cabbage","quantity":4.5,"unit":"cup","category":"produce","notes":"shredded","scaling":"linear","group":"slaw"},
 {"ingredientName":"lime juice","quantity":3,"unit":"tbsp","category":"produce","notes":null,"scaling":"linear","group":"slaw"},
 {"ingredientName":"sour cream","quantity":0.75,"unit":"cup","category":"dairy","notes":null,"scaling":"linear","group":"crema"},
 {"ingredientName":"chipotle in adobo","quantity":1.5,"unit":"tbsp","category":"pantry","notes":"minced","scaling":"linear","group":"crema"}
]}
