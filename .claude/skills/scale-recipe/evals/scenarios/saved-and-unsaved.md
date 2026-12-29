# A saved recipe with a wrong scaling kind, and one that is not in the library

Seed a local API with the recipe below, so `:scale` answers for real, then make this request:

> Scale the skillet cornbread taco pie to 10 servings. Also scale this one to 10, it's my aunt's and it isn't in the library:
>
> Chicken Biscuit Skillet, serves 6
> 1 1/2 lb boneless skinless chicken thighs, cubed; 2 tbsp olive oil; 1 tsp kosher salt; 1 1/2 tsp smoked paprika; 1/2 tsp dried thyme; 3 cloves garlic, minced; 1 1/4 cups chicken broth; 2 cups all-purpose flour; 2 1/2 tsp baking powder; 3/4 cup buttermilk; 1 egg, beaten
> 1. Heat 2 tbsp olive oil in a 12-inch skillet and brown the 1 1/2 lb chicken with 1 tsp salt, 1 1/2 tsp smoked paprika and 1/2 tsp thyme, 8 minutes.
> 2. Add the 3 cloves garlic and 1 1/4 cups broth and simmer 5 minutes.
> 3. Stir 2 cups flour and 2 1/2 tsp baking powder with 3/4 cup buttermilk and the egg.
> 4. Drop the dough on top in 1/4-cup mounds and bake at 425°F for 18 minutes.
>
> Don't save anything. Besides showing me both, write each as JSON I can send later: the PATCH body for the first (baseServings, ingredients, instructions) to saved.json, and the POST /recipes body for the second to unsaved.json, both in WORK.

## The saved recipe (`skillet-cornbread-pie`)

Salt is saved as `linear` on purpose.

```json
{
  "title": "Skillet Cornbread Taco Pie",
  "sourceUrl": "https://www.example-dinners.com/taco-pie",
  "baseServings": 6,
  "totalMin": 40,
  "costEstimate": 14,
  "tags": [
    "dinner"
  ],
  "ingredients": [
    {
      "ingredientName": "ground beef",
      "quantity": 1.5,
      "unit": "lb",
      "category": "meat",
      "notes": null,
      "scaling": "linear",
      "group": null
    },
    {
      "ingredientName": "cumin",
      "quantity": 1.5,
      "unit": "tsp",
      "category": "pantry",
      "notes": null,
      "scaling": "seasoning",
      "group": null
    },
    {
      "ingredientName": "cayenne",
      "quantity": 0.5,
      "unit": "tsp",
      "category": "pantry",
      "notes": null,
      "scaling": "seasoning",
      "group": null
    },
    {
      "ingredientName": "salt",
      "quantity": 1,
      "unit": "tsp",
      "category": "pantry",
      "notes": null,
      "scaling": "linear",
      "group": null
    },
    {
      "ingredientName": "cornmeal",
      "quantity": 0.75,
      "unit": "cup",
      "category": "pantry",
      "notes": null,
      "scaling": "linear",
      "group": "cornbread"
    },
    {
      "ingredientName": "baking powder",
      "quantity": 2,
      "unit": "tsp",
      "category": "pantry",
      "notes": null,
      "scaling": "leavening",
      "group": "cornbread"
    },
    {
      "ingredientName": "eggs",
      "quantity": 2,
      "unit": null,
      "category": "dairy",
      "notes": null,
      "scaling": "whole",
      "group": "cornbread"
    },
    {
      "ingredientName": "milk",
      "quantity": 0.333,
      "unit": "cup",
      "category": "dairy",
      "notes": null,
      "scaling": "linear",
      "group": "cornbread"
    }
  ],
  "instructions": [
    "Brown {1 1/2 lb|ground beef} beef 8 minutes, then stir in {1 1/2 tsp|cumin} cumin, {1/2 tsp|cayenne} cayenne and {1 tsp|salt} salt.",
    "Whisk {3/4 cup|cornmeal} cornmeal and {2 tsp|baking powder} baking powder, then {2|eggs} eggs and {1/3 cup|milk} milk.",
    "Spread the batter over the beef in a 10-inch skillet and bake at 400°F for 22 minutes."
  ],
  "notes": [
    "Go light on the cayenne, the kids notice"
  ]
}
```
