import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { schema } from "@server/db";
import { createTestDb } from "@server/db/testing";

const HOUSEHOLD = "loewer";
import type { Database } from "@server/db";

import {
  addIngredient,
  allRecipes,
  createRecipe,
  getIngredient,
  InvalidPageTokenError,
  deleteIngredient,
  deleteRecipe,
  getRecipe,
  GroupSplitError,
  IngredientExistsError,
  listIngredients,
  listRecipes,
  normalizeNotes,
  RecipeExistsError,
  RecipeNotFoundError,
  ScalingConflictError,
  scaleRecipe,
  StepLinkError,
  updateRecipe,
} from "./recipes";

let db: Database;
let close: () => Promise<void>;

beforeEach(async () => {
  ({ db, close } = await createTestDb());
});

afterEach(async () => {
  await close();
});

const fajitas = {
  title: "Chicken Fajitas",
  baseServings: 8,
  totalMin: 40,
  tags: ["mexican", "kid-friendly"],
  instructions: ["Preheat the oven.", "Slice the peppers."],
};

const ingredients = [
  {
    name: "chili powder",
    quantity: 2,
    unit: "Tbsp",
    category: "pantry" as const,
    scaling: "linear" as const,
  },
  {
    name: "bell pepper",
    quantity: 3,
    unit: "ea",
    category: "produce" as const,
    scaling: "linear" as const,
  },
  {
    name: "salt",
    quantity: null,
    unit: null,
    category: "pantry" as const,
    notes: "to taste",
    scaling: "linear" as const,
  },
];

describe("createRecipe", () => {
  it("stores the recipe and its ingredients in recipe order", async () => {
    await createRecipe(HOUSEHOLD, "fajitas", fajitas, ingredients, db);

    const stored = await listIngredients(HOUSEHOLD, "fajitas", db);

    expect(stored.map((row) => row.name)).toEqual(["chili powder", "bell pepper", "salt"]);
    expect(stored.map((row) => row.position)).toEqual([0, 1, 2]);
  });

  it("stores the prep-ahead tasks, trimmed, with blanks and repeats dropped", async () => {
    await createRecipe(
      HOUSEHOLD,
      "fajitas",
      {
        ...fajitas,
        prepAhead: [" Marinate the chicken overnight. ", "", "marinate the chicken overnight."],
      },
      ingredients,
      db,
    );

    expect((await getRecipe(HOUSEHOLD, "fajitas", db)).prepAhead).toEqual([
      "Marinate the chicken overnight.",
    ]);
  });

  it("stores no prep-ahead tasks when the input names none", async () => {
    await createRecipe(HOUSEHOLD, "fajitas", fajitas, ingredients, db);

    expect((await getRecipe(HOUSEHOLD, "fajitas", db)).prepAhead).toEqual([]);
  });

  it("lowercases units, so merging does not see Tbsp and tbsp as two products", async () => {
    await createRecipe(HOUSEHOLD, "fajitas", fajitas, ingredients, db);

    const [first] = await listIngredients(HOUSEHOLD, "fajitas", db);

    expect(first.unit).toBe("tbsp");
  });

  it("keeps a null quantity for a to-taste ingredient rather than inventing a zero", async () => {
    await createRecipe(HOUSEHOLD, "fajitas", fajitas, ingredients, db);

    const salt = (await listIngredients(HOUSEHOLD, "fajitas", db)).find(
      (row) => row.name === "salt",
    );

    expect(salt?.quantity).toBeNull();
    expect(salt?.notes).toBe("to taste");
  });

  it("suffixes the id when a recipe uses the same ingredient twice", async () => {
    await createRecipe(
      HOUSEHOLD,
      "stew",
      fajitas,
      [
        { name: "onion", quantity: 1, unit: "ea", category: "produce", scaling: "linear" },
        {
          name: "onion",
          quantity: 2,
          unit: "ea",
          category: "produce",
          notes: "for the garnish",
          scaling: "linear",
        },
      ],
      db,
    );

    expect((await listIngredients(HOUSEHOLD, "stew", db)).map((row) => row.id)).toEqual([
      "stew_onion",
      "stew_onion-2",
    ]);
  });

  it("refuses an id that already exists instead of creating a second copy", async () => {
    await createRecipe(HOUSEHOLD, "fajitas", fajitas, ingredients, db);

    await expect(
      createRecipe(HOUSEHOLD, "fajitas", fajitas, ingredients, db),
    ).rejects.toBeInstanceOf(RecipeExistsError);
  });

  it("writes nothing when an ingredient is invalid, rather than leaving a half-saved recipe", async () => {
    await expect(
      createRecipe(
        HOUSEHOLD,
        "broken",
        fajitas,
        [
          {
            name: "mystery",
            quantity: 1,
            unit: "ea",
            category: "not-an-aisle" as never,
            scaling: "linear",
          },
        ],
        db,
      ),
    ).rejects.toThrow();

    await expect(getRecipe(HOUSEHOLD, "broken", db)).rejects.toBeInstanceOf(RecipeNotFoundError);
  });
});

describe("listRecipes", () => {
  beforeEach(async () => {
    for (const id of ["a", "b", "c", "d", "e"]) {
      await createRecipe(HOUSEHOLD, id, { ...fajitas, title: id.toUpperCase() }, [], db);
    }
  });

  it("pages through every recipe exactly once", async () => {
    const seen: string[] = [];
    let pageToken: string | undefined;

    do {
      const page = await listRecipes(HOUSEHOLD, { pageSize: 2, pageToken }, db);

      seen.push(...page.recipes.map((row) => row.id));
      pageToken = page.nextPageToken;
    } while (pageToken);

    expect(seen).toEqual(["a", "b", "c", "d", "e"]);
  });

  it("rejects a token this API did not issue rather than returning a wrong page", async () => {
    await expect(
      listRecipes(HOUSEHOLD, { pageToken: "not-a-real-token" }, db),
    ).rejects.toBeInstanceOf(InvalidPageTokenError);
  });

  it("omits nextPageToken on the last page", async () => {
    const page = await listRecipes(HOUSEHOLD, { pageSize: 50 }, db);

    expect(page.nextPageToken).toBeUndefined();
  });

  it("does not skip a recipe when an earlier one is deleted between pages", async () => {
    const first = await listRecipes(HOUSEHOLD, { pageSize: 2 }, db);

    // Keyset pagination is the reason this holds; an offset token would skip "d" here.
    await deleteRecipe(HOUSEHOLD, "a", db);

    const second = await listRecipes(
      HOUSEHOLD,
      { pageSize: 2, pageToken: first.nextPageToken },
      db,
    );

    expect(second.recipes.map((row) => row.id)).toEqual(["c", "d"]);
  });
});

describe("scaling kinds", () => {
  const muffins = { title: "Muffins", baseServings: 12 };
  const batter = [
    {
      name: "flour",
      quantity: 2,
      unit: "cup",
      category: "pantry" as const,
      scaling: "linear" as const,
    },
    {
      name: "cinnamon",
      quantity: 1,
      unit: "tsp",
      category: "pantry" as const,
      scaling: "seasoning" as const,
    },
    {
      name: "baking powder",
      quantity: 2,
      unit: "tsp",
      category: "pantry" as const,
      scaling: "leavening" as const,
    },
    {
      name: "eggs",
      quantity: 2,
      unit: null,
      category: "dairy" as const,
      scaling: "whole" as const,
    },
    {
      name: "salt",
      quantity: null,
      unit: null,
      category: "pantry" as const,
      notes: "a pinch",
      scaling: "seasoning" as const,
    },
  ];

  it("stores each ingredient's kind", async () => {
    await createRecipe(HOUSEHOLD, "muffins", muffins, batter, db);

    const stored = await listIngredients(HOUSEHOLD, "muffins", db);

    expect(stored.map((row) => row.scaling)).toEqual([
      "linear",
      "seasoning",
      "leavening",
      "whole",
      "seasoning",
    ]);
  });

  it("reads a row written without a kind as linear", async () => {
    await createRecipe(HOUSEHOLD, "muffins", muffins, [], db);
    await db.insert(schema.ingredients).values({
      householdId: HOUSEHOLD,
      id: "muffins_flour",
      recipeId: "muffins",
      name: "flour",
      quantity: "2",
      unit: "cup",
      category: "pantry",
      position: 0,
    });

    const [flour] = await listIngredients(HOUSEHOLD, "muffins", db);

    expect(flour.scaling).toBe("linear");
  });

  it("puts each kind on its curve when scaling up", async () => {
    await createRecipe(HOUSEHOLD, "muffins", muffins, batter, db);

    const scaled = await scaleRecipe(HOUSEHOLD, "muffins", 24, db);

    expect(scaled.ingredients).toMatchObject([
      { name: "flour", quantity: 4, unit: "cup", scaling: "linear" },
      // 2^0.6 is 1.52, and 1.52 tsp snaps to 1 1/2.
      { name: "cinnamon", quantity: 1.5, unit: "tsp", scaling: "seasoning" },
      // 2 x 2^0.8 is 3.48, which snaps to 3 1/2.
      { name: "baking powder", quantity: 3.5, unit: "tsp", scaling: "leavening" },
      { name: "eggs", quantity: 4, unit: null, scaling: "whole" },
      { name: "salt", quantity: null, notes: "a pinch", scaling: "seasoning" },
    ]);
  });

  it("rounds a whole item, halves up", async () => {
    await createRecipe(HOUSEHOLD, "muffins", muffins, batter, db);

    const scaled = await scaleRecipe(HOUSEHOLD, "muffins", 15, db);

    // 2 x 15/12 is 2.5.
    expect(scaled.ingredients.find((row) => row.name === "eggs")?.quantity).toBe(3);
  });

  it("scales every kind linearly when scaling down", async () => {
    await createRecipe(HOUSEHOLD, "muffins", muffins, batter, db);

    const scaled = await scaleRecipe(HOUSEHOLD, "muffins", 6, db);

    expect(scaled.ingredients.map((row) => row.quantity)).toEqual([1, 0.5, 1, 1, null]);
  });

  it("refuses two ingredients that share a name but not a kind, ignoring case", async () => {
    await expect(
      createRecipe(
        HOUSEHOLD,
        "muffins",
        muffins,
        [...batter, { ...batter[1], name: "Cinnamon ", scaling: "linear" as const }],
        db,
      ),
    ).rejects.toBeInstanceOf(ScalingConflictError);
    await expect(getRecipe(HOUSEHOLD, "muffins", db)).rejects.toBeInstanceOf(RecipeNotFoundError);
  });

  it("accepts a repeated name that keeps its kind", async () => {
    await createRecipe(HOUSEHOLD, "muffins", muffins, [...batter, { ...batter[1] }], db);

    expect(await listIngredients(HOUSEHOLD, "muffins", db)).toHaveLength(6);
  });

  it("refuses a replacement list that splits a name across kinds, keeping the stored list", async () => {
    await createRecipe(HOUSEHOLD, "muffins", muffins, batter, db);

    await expect(
      updateRecipe(
        HOUSEHOLD,
        "muffins",
        ["ingredients"],
        {},
        [batter[3], { ...batter[3], scaling: "linear" }],
        db,
      ),
    ).rejects.toBeInstanceOf(ScalingConflictError);
    expect(await listIngredients(HOUSEHOLD, "muffins", db)).toHaveLength(5);
  });

  it("refuses an added ingredient whose kind differs from a stored one of the same name", async () => {
    await createRecipe(HOUSEHOLD, "muffins", muffins, batter, db);

    await expect(
      addIngredient(
        HOUSEHOLD,
        "muffins",
        { ...batter[3], name: "Eggs", scaling: "linear", group: "glaze" },
        db,
      ),
    ).rejects.toBeInstanceOf(ScalingConflictError);
    expect(await listIngredients(HOUSEHOLD, "muffins", db)).toHaveLength(5);
  });
});

describe("ingredient groups", () => {
  const tacos = { title: "Fish Tacos", baseServings: 4 };
  const item = (name: string, group?: string | null) => ({
    name,
    quantity: 1,
    unit: "cup",
    category: "produce" as const,
    scaling: "linear" as const,
    group,
  });
  const grouped = [
    item("cod"),
    item("cabbage", "Slaw"),
    item("lime juice", "slaw"),
    item("sour cream", "Crema"),
    item("chipotle", "crema"),
  ];

  it("stores each group trimmed, lowercased and single-spaced, and a blank or missing one as none", async () => {
    await createRecipe(
      HOUSEHOLD,
      "tacos",
      tacos,
      [
        item("cod"),
        item("tortillas", ""),
        item("salsa", null),
        item("cabbage", "  For the   Slaw "),
      ],
      db,
    );

    const stored = await listIngredients(HOUSEHOLD, "tacos", db);

    expect(stored.map((row) => row.ingredientGroup)).toEqual([null, null, null, "for the slaw"]);
  });

  it("treats labels that differ only in case as one group", async () => {
    await createRecipe(HOUSEHOLD, "tacos", tacos, grouped, db);

    const stored = await listIngredients(HOUSEHOLD, "tacos", db);

    expect(stored.map((row) => row.ingredientGroup)).toEqual([
      null,
      "slaw",
      "slaw",
      "crema",
      "crema",
    ]);
  });

  it("accepts ungrouped ingredients before the groups", async () => {
    await createRecipe(
      HOUSEHOLD,
      "tacos",
      tacos,
      [item("cod"), item("salt"), item("cabbage", "slaw")],
      db,
    );

    expect(await listIngredients(HOUSEHOLD, "tacos", db)).toHaveLength(3);
  });

  it("refuses an ungrouped ingredient after a group, writing nothing", async () => {
    await expect(
      createRecipe(HOUSEHOLD, "tacos", tacos, [item("cabbage", "slaw"), item("cod")], db),
    ).rejects.toThrow(new GroupSplitError("slaw", { name: "cod", group: null }).message);
    await expect(getRecipe(HOUSEHOLD, "tacos", db)).rejects.toBeInstanceOf(RecipeNotFoundError);
  });

  it("refuses a group split by another group, writing nothing", async () => {
    await expect(
      createRecipe(
        HOUSEHOLD,
        "tacos",
        tacos,
        [item("cabbage", "slaw"), item("sour cream", "crema"), item("lime juice", "slaw")],
        db,
      ),
    ).rejects.toThrow(new GroupSplitError("slaw", { name: "sour cream", group: "crema" }).message);
    await expect(getRecipe(HOUSEHOLD, "tacos", db)).rejects.toBeInstanceOf(RecipeNotFoundError);
  });

  it("refuses a group split by an ungrouped ingredient, ignoring case", async () => {
    await expect(
      createRecipe(
        HOUSEHOLD,
        "tacos",
        tacos,
        [item("cabbage", "Slaw"), item("cod"), item("lime juice", "slaw")],
        db,
      ),
    ).rejects.toThrow(new GroupSplitError("slaw", { name: "cod", group: null }).message);
  });

  it("refuses a replacement list that splits a group, keeping the stored list", async () => {
    await createRecipe(HOUSEHOLD, "tacos", tacos, grouped, db);

    await expect(
      updateRecipe(
        HOUSEHOLD,
        "tacos",
        ["ingredients"],
        {},
        [grouped[1], grouped[3], grouped[2]],
        db,
      ),
    ).rejects.toBeInstanceOf(GroupSplitError);
    expect(await listIngredients(HOUSEHOLD, "tacos", db)).toHaveLength(5);
  });

  it("refuses an added ingredient that would split a stored group", async () => {
    await createRecipe(HOUSEHOLD, "tacos", tacos, grouped, db);

    await expect(
      addIngredient(HOUSEHOLD, "tacos", item("red onion", "SLAW"), db),
    ).rejects.toBeInstanceOf(GroupSplitError);
    expect(await listIngredients(HOUSEHOLD, "tacos", db)).toHaveLength(5);
  });

  it("adds an ingredient to the last group", async () => {
    await createRecipe(HOUSEHOLD, "tacos", tacos, grouped, db);

    const added = await addIngredient(HOUSEHOLD, "tacos", item("cilantro", " Crema"), db);

    expect(added.ingredientGroup).toBe("crema");
  });

  it("returns each ingredient's group when scaling", async () => {
    await createRecipe(HOUSEHOLD, "tacos", tacos, grouped, db);

    const scaled = await scaleRecipe(HOUSEHOLD, "tacos", 8, db);

    expect(scaled.ingredients.map((row) => row.group)).toEqual([
      null,
      "slaw",
      "slaw",
      "crema",
      "crema",
    ]);
  });
});

describe("step links", () => {
  const muffins = {
    title: "Muffins",
    baseServings: 12,
    instructions: [
      "Whisk {1 tsp | Cinnamon} into {2 cups|flour}.",
      "Fold in {1 tsp} cinnamon sugar.",
    ],
  };
  const batter = [
    {
      name: "flour",
      quantity: 2,
      unit: "cup",
      category: "pantry" as const,
      scaling: "linear" as const,
    },
    {
      name: "cinnamon",
      quantity: 1,
      unit: "tsp",
      category: "pantry" as const,
      scaling: "seasoning" as const,
    },
  ];

  it("scales a linked step amount on its ingredient's curve, and an unlinked one linearly", async () => {
    await createRecipe(HOUSEHOLD, "muffins", muffins, batter, db);

    const scaled = await scaleRecipe(HOUSEHOLD, "muffins", 24, db);

    expect(scaled.instructions).toEqual([
      ["Whisk ", { quantity: 1.5, unit: "tsp" }, " into ", { quantity: 4, unit: "cup" }, "."],
      ["Fold in ", { quantity: 2, unit: "tsp" }, " cinnamon sugar."],
    ]);
  });

  it("refuses a link that names no ingredient of the recipe, writing nothing", async () => {
    await expect(
      createRecipe(
        HOUSEHOLD,
        "muffins",
        { ...muffins, instructions: ["Add {1 tsp|nutmeg}."] },
        batter,
        db,
      ),
    ).rejects.toThrow(new StepLinkError("{1 tsp|nutmeg}"));
    await expect(getRecipe(HOUSEHOLD, "muffins", db)).rejects.toBeInstanceOf(RecipeNotFoundError);
  });

  it("refuses new steps whose link names no stored ingredient", async () => {
    await createRecipe(HOUSEHOLD, "muffins", muffins, batter, db);

    await expect(
      updateRecipe(
        HOUSEHOLD,
        "muffins",
        ["instructions"],
        { instructions: ["{1 cup|sugar}"] },
        undefined,
        db,
      ),
    ).rejects.toBeInstanceOf(StepLinkError);
    expect((await getRecipe(HOUSEHOLD, "muffins", db)).instructions).toEqual(muffins.instructions);
  });

  it("refuses a replacement list that drops an ingredient a stored step links to", async () => {
    await createRecipe(HOUSEHOLD, "muffins", muffins, batter, db);

    await expect(
      updateRecipe(HOUSEHOLD, "muffins", ["ingredients"], {}, [batter[0]], db),
    ).rejects.toBeInstanceOf(StepLinkError);
    expect(await listIngredients(HOUSEHOLD, "muffins", db)).toHaveLength(2);
  });

  it("accepts steps and ingredients replaced together", async () => {
    await createRecipe(HOUSEHOLD, "muffins", muffins, batter, db);

    await updateRecipe(
      HOUSEHOLD,
      "muffins",
      ["instructions", "ingredients"],
      { instructions: ["Sift {2 cups|Flour}."] },
      [batter[0]],
      db,
    );

    expect((await getRecipe(HOUSEHOLD, "muffins", db)).instructions).toEqual([
      "Sift {2 cups|Flour}.",
    ]);
  });

  it("refuses to delete an ingredient a step links to, keeping it", async () => {
    await createRecipe(HOUSEHOLD, "muffins", muffins, batter, db);

    await expect(
      deleteIngredient(HOUSEHOLD, "muffins", "muffins_cinnamon", db),
    ).rejects.toBeInstanceOf(StepLinkError);
    expect(await listIngredients(HOUSEHOLD, "muffins", db)).toHaveLength(2);
  });

  it("deletes a linked ingredient while another of the same name remains", async () => {
    await createRecipe(HOUSEHOLD, "muffins", muffins, [...batter, { ...batter[1] }], db);

    await expect(deleteIngredient(HOUSEHOLD, "muffins", "muffins_cinnamon", db)).resolves.toBe(
      true,
    );
  });

  it("keeps saving a recipe whose braces have no links", async () => {
    await createRecipe(
      HOUSEHOLD,
      "muffins",
      { ...muffins, instructions: ["Add {1 tsp}."] },
      [],
      db,
    );

    expect((await getRecipe(HOUSEHOLD, "muffins", db)).instructions).toEqual(["Add {1 tsp}."]);
  });
});

describe("addIngredient", () => {
  beforeEach(async () => {
    await createRecipe(HOUSEHOLD, "fajitas", fajitas, ingredients, db);
  });

  it("appends after the existing ingredients rather than renumbering them", async () => {
    await addIngredient(
      HOUSEHOLD,
      "fajitas",
      { name: "lime", quantity: 1, unit: "ea", category: "produce", scaling: "linear" },
      db,
    );

    const stored = await listIngredients(HOUSEHOLD, "fajitas", db);

    expect(stored.map((row) => row.name)).toEqual(["chili powder", "bell pepper", "salt", "lime"]);
    expect(stored.at(-1)?.position).toBe(3);
  });

  it("refuses an ingredient already in the same group, ignoring case, and inserts nothing", async () => {
    await expect(
      addIngredient(
        HOUSEHOLD,
        "fajitas",
        { name: " Salt", quantity: 1, unit: "tsp", category: "pantry", scaling: "linear" },
        db,
      ),
    ).rejects.toBeInstanceOf(IngredientExistsError);

    const stored = await listIngredients(HOUSEHOLD, "fajitas", db);

    expect(stored.map((row) => row.id)).toEqual([
      "fajitas_chili-powder",
      "fajitas_bell-pepper",
      "fajitas_salt",
    ]);
  });

  it("adds the same name in a different group, suffixing the id", async () => {
    const added = await addIngredient(
      HOUSEHOLD,
      "fajitas",
      {
        name: "salt",
        quantity: 1,
        unit: "tsp",
        category: "pantry",
        scaling: "linear",
        group: "Rub",
      },
      db,
    );

    expect(added).toMatchObject({ id: "fajitas_salt-2", ingredientGroup: "rub" });
    expect(await listIngredients(HOUSEHOLD, "fajitas", db)).toHaveLength(4);
  });

  it("reports a missing recipe rather than orphaning the ingredient", async () => {
    await expect(
      addIngredient(
        HOUSEHOLD,
        "nope",
        { name: "lime", quantity: 1, unit: "ea", category: "produce", scaling: "linear" },
        db,
      ),
    ).rejects.toBeInstanceOf(RecipeNotFoundError);
  });
});

describe("getIngredient", () => {
  it("will not return one belonging to a different recipe", async () => {
    await createRecipe(HOUSEHOLD, "fajitas", fajitas, ingredients, db);
    await createRecipe(HOUSEHOLD, "other", fajitas, [], db);

    await expect(getIngredient(HOUSEHOLD, "fajitas", "fajitas_salt", db)).resolves.toBeDefined();
    await expect(getIngredient(HOUSEHOLD, "other", "fajitas_salt", db)).resolves.toBeUndefined();
  });
});

describe("normalizeNotes", () => {
  it("trims, drops blanks and drops a repeat ignoring case, keeping order", () => {
    expect(
      normalizeNotes([
        "  Use a rotisserie chicken ",
        "",
        "   ",
        "Double the sauce",
        "use a ROTISSERIE chicken",
      ]),
    ).toEqual(["Use a rotisserie chicken", "Double the sauce"]);
  });

  it("keeps the line breaks inside a note", () => {
    expect(normalizeNotes(["Sear in batches.\nDon't crowd the pan."])).toEqual([
      "Sear in batches.\nDon't crowd the pan.",
    ]);
  });
});

describe("updateRecipe", () => {
  beforeEach(async () => {
    await createRecipe(HOUSEHOLD, "fajitas", fajitas, ingredients, db);
  });

  it("changes only the fields named in the mask", async () => {
    await updateRecipe(
      HOUSEHOLD,
      "fajitas",
      ["title"],
      { title: "Beef Fajitas", baseServings: 2 },
      undefined,
      db,
    );

    const recipe = await getRecipe(HOUSEHOLD, "fajitas", db);

    expect(recipe.title).toBe("Beef Fajitas");
    expect(recipe.baseServings).toBe(8);
  });

  it("sets a rating and clears it", async () => {
    await updateRecipe(HOUSEHOLD, "fajitas", ["rating"], { rating: 4 }, undefined, db);

    expect((await getRecipe(HOUSEHOLD, "fajitas", db)).rating).toBe(4);

    await updateRecipe(HOUSEHOLD, "fajitas", ["rating"], { rating: null }, undefined, db);

    expect((await getRecipe(HOUSEHOLD, "fajitas", db)).rating).toBeNull();
  });

  it("sets notes, normalized, and clears them", async () => {
    await updateRecipe(
      HOUSEHOLD,
      "fajitas",
      ["notes"],
      { notes: [" Warm the tortillas ", ""] },
      undefined,
      db,
    );

    expect((await getRecipe(HOUSEHOLD, "fajitas", db)).notes).toEqual(["Warm the tortillas"]);

    await updateRecipe(HOUSEHOLD, "fajitas", ["notes"], {}, undefined, db);

    expect((await getRecipe(HOUSEHOLD, "fajitas", db)).notes).toEqual([]);
  });

  it("leaves notes alone when the mask does not name them", async () => {
    await updateRecipe(
      HOUSEHOLD,
      "fajitas",
      ["notes"],
      { notes: ["Warm the tortillas"] },
      undefined,
      db,
    );
    await updateRecipe(HOUSEHOLD, "fajitas", ["title"], { title: "Beef Fajitas" }, undefined, db);

    expect((await getRecipe(HOUSEHOLD, "fajitas", db)).notes).toEqual(["Warm the tortillas"]);
  });

  it("sets prep-ahead tasks, normalized, and clears them", async () => {
    await updateRecipe(
      HOUSEHOLD,
      "fajitas",
      ["prepAhead"],
      { prepAhead: [" Soak the beans overnight. ", " "] },
      undefined,
      db,
    );

    expect((await getRecipe(HOUSEHOLD, "fajitas", db)).prepAhead).toEqual([
      "Soak the beans overnight.",
    ]);

    await updateRecipe(HOUSEHOLD, "fajitas", ["prepAhead"], {}, undefined, db);

    expect((await getRecipe(HOUSEHOLD, "fajitas", db)).prepAhead).toEqual([]);
  });

  it("leaves prep-ahead tasks alone when the mask does not name them", async () => {
    await updateRecipe(
      HOUSEHOLD,
      "fajitas",
      ["prepAhead"],
      { prepAhead: ["Soak the beans overnight."] },
      undefined,
      db,
    );
    await updateRecipe(HOUSEHOLD, "fajitas", ["notes"], { notes: ["Spicy"] }, undefined, db);

    expect((await getRecipe(HOUSEHOLD, "fajitas", db)).prepAhead).toEqual([
      "Soak the beans overnight.",
    ]);
  });

  it("refuses a rating outside 1–5 at the database", async () => {
    await expect(
      updateRecipe(HOUSEHOLD, "fajitas", ["rating"], { rating: 6 }, undefined, db),
    ).rejects.toThrow();
  });

  it("replaces the whole ingredient list when the mask names it", async () => {
    await updateRecipe(
      HOUSEHOLD,
      "fajitas",
      ["ingredients"],
      {},
      [{ name: "steak", quantity: 1, unit: "lb", category: "meat", scaling: "linear" }],
      db,
    );

    expect((await listIngredients(HOUSEHOLD, "fajitas", db)).map((row) => row.name)).toEqual([
      "steak",
    ]);
  });

  it("clears the ingredients when the mask names them and the body omits them", async () => {
    await updateRecipe(HOUSEHOLD, "fajitas", ["ingredients"], {}, undefined, db);

    expect(await listIngredients(HOUSEHOLD, "fajitas", db)).toEqual([]);
  });

  it("leaves ingredients alone when the mask does not name them", async () => {
    await updateRecipe(HOUSEHOLD, "fajitas", ["title"], { title: "Beef Fajitas" }, undefined, db);

    expect(await listIngredients(HOUSEHOLD, "fajitas", db)).toHaveLength(3);
  });

  it("moves updateTime forward", async () => {
    const before = await getRecipe(HOUSEHOLD, "fajitas", db);

    await updateRecipe(HOUSEHOLD, "fajitas", ["title"], { title: "Beef Fajitas" }, undefined, db);

    const after = await getRecipe(HOUSEHOLD, "fajitas", db);

    expect(after.updateTime.getTime()).toBeGreaterThanOrEqual(before.updateTime.getTime());
  });

  it("reports a missing recipe rather than creating one", async () => {
    await expect(
      updateRecipe(HOUSEHOLD, "nope", ["title"], { title: "x" }, undefined, db),
    ).rejects.toBeInstanceOf(RecipeNotFoundError);
  });
});

describe("deleteRecipe", () => {
  it("takes the ingredients with it", async () => {
    await createRecipe(HOUSEHOLD, "fajitas", fajitas, ingredients, db);

    await deleteRecipe(HOUSEHOLD, "fajitas", db);

    expect(await listIngredients(HOUSEHOLD, "fajitas", db)).toEqual([]);
  });

  it("reports a missing recipe instead of succeeding silently", async () => {
    await expect(deleteRecipe(HOUSEHOLD, "nope", db)).rejects.toBeInstanceOf(RecipeNotFoundError);
  });
});

describe("deleteIngredient", () => {
  beforeEach(async () => {
    await createRecipe(HOUSEHOLD, "fajitas", fajitas, ingredients, db);
  });

  it("removes one ingredient and reports it did", async () => {
    await expect(deleteIngredient(HOUSEHOLD, "fajitas", "fajitas_salt", db)).resolves.toBe(true);
    expect(await listIngredients(HOUSEHOLD, "fajitas", db)).toHaveLength(2);
  });

  it("will not delete an ingredient belonging to a different recipe", async () => {
    await createRecipe(HOUSEHOLD, "other", fajitas, [], db);

    await expect(deleteIngredient(HOUSEHOLD, "other", "fajitas_salt", db)).resolves.toBe(false);
    expect(await listIngredients(HOUSEHOLD, "fajitas", db)).toHaveLength(3);
  });

  it("will not delete another household's ingredient", async () => {
    // Recipe slugs are unique per household, so two households both having `fajitas` gives their
    // ingredients identical ids. Without the household in the filter, either can delete the other's.
    await db.insert(schema.households).values({ id: "someone-else", name: "Someone Else" });
    await createRecipe("someone-else", "fajitas", fajitas, ingredients, db);

    await expect(deleteIngredient("someone-else", "fajitas", "fajitas_salt", db)).resolves.toBe(
      true,
    );
    expect(await listIngredients(HOUSEHOLD, "fajitas", db)).toHaveLength(3);
  });
});

describe("scaleRecipe", () => {
  beforeEach(async () => {
    await createRecipe(
      HOUSEHOLD,
      "stirfry",
      {
        title: "Stir fry",
        baseServings: 6,
        instructions: [
          "Whisk {1/3 cup} soy sauce with half the garlic.",
          "Stir-fry {1 1/2 lb} chicken over high heat for 5 minutes.",
          "Season to taste.",
        ],
      },
      [
        { name: "soy sauce", quantity: 1 / 3, unit: "cup", category: "pantry", scaling: "linear" },
        { name: "chicken breast", quantity: 1.5, unit: "lb", category: "meat", scaling: "linear" },
        { name: "garlic", quantity: 3, unit: "clove", category: "produce", scaling: "linear" },
        {
          name: "salt",
          quantity: null,
          unit: null,
          category: "pantry",
          notes: "to taste",
          scaling: "linear",
        },
      ],
      db,
    );
  });

  it("snaps a volume to something measurable, changing the unit if needed", async () => {
    // 1/3 cup at 6 servings becomes 4/9 cup at 8 — which is 7 1/8 tbsp.
    const scaled = await scaleRecipe(HOUSEHOLD, "stirfry", 8, db);
    const soy = scaled.ingredients.find((row) => row.name === "soy sauce");

    expect(soy).toMatchObject({ quantity: 7.125, unit: "tbsp" });
  });

  it("scales a mass linearly and leaves its unit alone", async () => {
    const scaled = await scaleRecipe(HOUSEHOLD, "stirfry", 8, db);
    const chicken = scaled.ingredients.find((row) => row.name === "chicken breast");

    expect(chicken).toMatchObject({ quantity: 2, unit: "lb" });
  });

  it("scales a count without pretending it is a fraction", async () => {
    const scaled = await scaleRecipe(HOUSEHOLD, "stirfry", 8, db);
    const garlic = scaled.ingredients.find((row) => row.name === "garlic");

    // 4 cloves exactly: a `linear` count is not rounded.
    expect(garlic).toMatchObject({ quantity: 4, unit: "clove" });
  });

  it("leaves a to-taste ingredient untouched", async () => {
    const scaled = await scaleRecipe(HOUSEHOLD, "stirfry", 8, db);
    const salt = scaled.ingredients.find((row) => row.name === "salt");

    expect(salt).toMatchObject({ quantity: null, notes: "to taste" });
  });

  it("scales a marked step amount exactly as the ingredient list scales the same amount", async () => {
    const scaled = await scaleRecipe(HOUSEHOLD, "stirfry", 8, db);

    expect(scaled.instructions[0]).toEqual([
      "Whisk ",
      { quantity: 7.125, unit: "tbsp" },
      " soy sauce with half the garlic.",
    ]);
    expect(scaled.instructions[1]).toEqual([
      "Stir-fry ",
      { quantity: 2, unit: "lb" },
      " chicken over high heat for 5 minutes.",
    ]);
  });

  it("leaves a step with no marked amount as its text", async () => {
    const scaled = await scaleRecipe(HOUSEHOLD, "stirfry", 8, db);

    expect(scaled.instructions[2]).toEqual(["Season to taste."]);
  });

  it("writes nothing — the stored recipe is unchanged", async () => {
    await scaleRecipe(HOUSEHOLD, "stirfry", 24, db);

    const stored = await listIngredients(HOUSEHOLD, "stirfry", db);
    const soy = stored.find((row) => row.name === "soy sauce");

    expect(Number(soy?.quantity)).toBeCloseTo(1 / 3, 4);
    expect((await getRecipe(HOUSEHOLD, "stirfry", db)).baseServings).toBe(6);
  });

  it("reports the factor it used", async () => {
    await expect(scaleRecipe(HOUSEHOLD, "stirfry", 3, db)).resolves.toMatchObject({
      baseServings: 6,
      targetServings: 3,
      factor: 0.5,
    });
  });

  it("reports a recipe that does not exist", async () => {
    await expect(scaleRecipe(HOUSEHOLD, "nope", 4, db)).rejects.toBeInstanceOf(RecipeNotFoundError);
  });
});

describe("allRecipes", () => {
  it("follows the page token, so nothing past the first page is lost", async () => {
    // MAX_PAGE_SIZE is 200, so this needs more than that to prove it pages rather than caps.
    for (let index = 0; index < 205; index += 1) {
      await createRecipe(HOUSEHOLD, `recipe-${String(index).padStart(3, "0")}`, fajitas, [], db);
    }

    const all = await allRecipes(HOUSEHOLD, db);

    expect(all).toHaveLength(205);
    expect(new Set(all.map((recipe) => recipe.id)).size).toBe(205);
  });

  it("keeps one household's library out of another's", async () => {
    await db.insert(schema.households).values({ id: "elsewhere", name: "Elsewhere" });
    await createRecipe("elsewhere", "theirs", fajitas, [], db);
    await createRecipe(HOUSEHOLD, "ours", fajitas, [], db);

    expect((await allRecipes(HOUSEHOLD, db)).map((recipe) => recipe.id)).toEqual(["ours"]);
  });
});
