# Planning fixture (no API access — use only this data)

The user said: "Plan my week for 2027-W02 — Monday to Friday. Lets do all new meals this week."

## GET /config
{"people":"2 adults, 2 kids (3 and 6)","location":"Tulsa, OK","default_budget":"130","default_meals":"5","dislikes":"","allergies":"","dietary_restrictions":"","equipment":"Instant Pot, Dutch oven, rice cooker, sheet pans","preferences":"kid-friendly weeknights","no_repeat_days":"21","new_mains_per_week":"1"}

## GET /weather
Mon 2027-01-04: 34F, sleet. Tue: 38F, overcast. Wed: 41F, clear. Thu: 30F, coldest night. Fri: 45F, clear.

## GET /weeks/2027-W02/notes
[{"date":"2027-01-06","body":"Wednesday has to be 30 minutes or less"}]

## GET /planning/rotation
{"recipes":[
 {"recipeId":"loaded-potato-soup","title":"Loaded Potato Soup","tags":["soup","main"],"totalMin":55,"costEstimate":11,"baseServings":8,"tier":"eligible","lastPlanned":"2026-11-30","rating":null,"notes":[]},
 {"recipeId":"beef-enchiladas","title":"Beef Enchiladas","tags":["mexican","main"],"totalMin":50,"costEstimate":15,"baseServings":8,"tier":"eligible","lastPlanned":"2026-11-02","rating":5,"notes":[]},
 {"recipeId":"sesame-chicken","title":"Sesame Chicken","tags":["asian","quick","main"],"totalMin":30,"costEstimate":12,"baseServings":8,"tier":"eligible","lastPlanned":"2026-11-10","rating":4,"notes":[]},
 {"recipeId":"baked-ham-mac-and-cheese","title":"Baked Ham Mac and Cheese","tags":["casserole","main"],"totalMin":55,"costEstimate":13,"baseServings":8,"tier":"eligible","lastPlanned":"2026-10-20","rating":4,"notes":[]},
 {"recipeId":"pizza-casserole","title":"Pizza Casserole","tags":["casserole","main"],"totalMin":50,"costEstimate":12,"baseServings":8,"tier":"eligible","lastPlanned":"2026-10-28","rating":null,"notes":[]},
 {"recipeId":"chicken-broccoli-rice-casserole","title":"Chicken Broccoli Rice Casserole","tags":["casserole","main"],"totalMin":55,"costEstimate":13,"baseServings":8,"tier":"eligible","lastPlanned":"2026-11-18","rating":4,"notes":[]},
 {"recipeId":"teriyaki","title":"Instant Pot Teriyaki Chicken, Rice and Veggies","tags":["instant pot","main"],"totalMin":35,"costEstimate":12,"baseServings":8,"tier":"eligible","lastPlanned":"2026-11-24","rating":5,"notes":[]},
 {"recipeId":"sheet-pan-gnocchi","title":"Sheet Pan Gnocchi and Sausage","tags":["quick","main"],"totalMin":30,"costEstimate":11,"baseServings":8,"tier":"eligible","lastPlanned":"2026-09-01","rating":1,"notes":[]},
 {"recipeId":"beef-stew","title":"Beef Stew","tags":["instant pot","main"],"totalMin":60,"costEstimate":16,"baseServings":8,"tier":"blocked","lastPlanned":"2026-12-28","daysUntilEligible":14,"rating":5,"notes":[]},
 {"recipeId":"simple-green-salad","title":"Simple Green Salad","tags":["side","salad"],"totalMin":10,"costEstimate":4,"baseServings":8,"tier":"eligible","lastPlanned":"2026-12-12","rating":null,"notes":[]},
 {"recipeId":"steamed-broccoli","title":"Steamed Broccoli","tags":["side","vegetable"],"totalMin":10,"costEstimate":3,"baseServings":8,"tier":"eligible","lastPlanned":"2026-11-18","rating":null,"notes":[]},
 {"recipeId":"side-coleslaw","title":"Coleslaw","tags":["side","no-cook"],"totalMin":15,"costEstimate":4,"baseServings":8,"tier":"eligible","lastPlanned":"2026-12-03","rating":null,"notes":[]},
 {"recipeId":"cilantro-lime-rice","title":"Cilantro Lime Rice","tags":["side","rice"],"totalMin":25,"costEstimate":3,"baseServings":8,"tier":"eligible","lastPlanned":"2026-10-14","rating":null,"notes":[]},
 {"recipeId":"homemade-garlic-bread","title":"Garlic Bread","tags":["side","bread"],"totalMin":15,"costEstimate":3,"baseServings":8,"tier":"eligible","lastPlanned":"2026-11-25","rating":null,"notes":[]},
 {"recipeId":"roasted-green-beans","title":"Roasted Green Beans","tags":["side","vegetable","oven"],"totalMin":25,"costEstimate":4,"baseServings":8,"tier":"unplanned","lastPlanned":null,"rating":null,"notes":[]},
 {"recipeId":"fresh-fruit-plate","title":"Fresh Fruit Plate","tags":["side","no-cook"],"totalMin":10,"costEstimate":6,"baseServings":8,"tier":"eligible","lastPlanned":"2026-11-06","rating":null,"notes":[]}
]}

## Main ingredients (from GET /recipes/<id>/ingredients, abbreviated)
- loaded-potato-soup: potatoes, bacon, cheddar, sour cream, broth, milk, green onion garnish
- beef-enchiladas: ground beef, flour tortillas, enchilada sauce, cheddar, onion
- sesame-chicken: chicken thighs, soy sauce, honey, sesame seeds, cornstarch (no rice or vegetables in the recipe)
- baked-ham-mac-and-cheese: elbow pasta, ham, cheddar, milk, butter, breadcrumbs
- pizza-casserole: rotini, pepperoni, mozzarella, marinara, bacon
- chicken-broccoli-rice-casserole: chicken, broccoli, rice, cheddar, cream of chicken soup
- teriyaki: chicken, rice, broccoli, carrots, snap peas, teriyaki sauce
- sheet-pan-gnocchi: gnocchi, sausage, bell peppers, zucchini
- beef-stew: beef, potatoes, carrots, celery, broth

The `unplanned` tier holds no mains, so every new main comes from the web. You cannot scrape here: for each main you would draft, give its title, source site, total time, a cost estimate, and its main ingredients as you expect them from the source. Treat those as the drafts from step 3.

Stop at step 5. Do not run `./scripts/prov` or write any file.
