import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createTestDb } from "@server/db/testing";
import type { Database } from "@server/db";

let testDb: Database;
let close: () => Promise<void>;

// A getter, not a value: the module is imported once but each service call reads `db` again, so
// every test gets the database created in its own beforeEach.
vi.mock("@server/db", async () => {
  const actual = await vi.importActual<typeof import("@server/db")>("@server/db");

  return {
    ...actual,
    get db() {
      return testDb;
    },
  };
});

vi.mock("@server/services/fetch-page", () => ({ fetchPage: vi.fn() }));

const { api } = await import("@server/api/app");
const { fetchPage } = await import("@server/services/fetch-page");
const fetchPageMock = vi.mocked(fetchPage);

const authed = { Authorization: "Bearer test-token" };

const fajitas = {
  title: "Chicken Fajitas",
  baseServings: 8,
  totalMin: 40,
  tags: ["mexican"],
  instructions: ["Preheat.", "Slice."],
  ingredients: [
    {
      ingredientName: "chili powder",
      quantity: 2,
      unit: "Tbsp",
      category: "pantry",
      scaling: "linear",
      group: null,
    },
    {
      ingredientName: "salt",
      quantity: null,
      unit: null,
      category: "pantry",
      notes: "to taste",
      scaling: "linear",
      group: null,
    },
  ],
};

function post(path: string, body: unknown) {
  return api.request(path, {
    method: "POST",
    headers: { ...authed, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

beforeEach(async () => {
  ({ db: testDb, close } = await createTestDb());
});

afterEach(async () => {
  await close();
});

describe("POST /v1/recipes", () => {
  it("creates the recipe and returns an AIP resource name", async () => {
    const response = await post("/v1/recipes?recipeId=fajitas", fajitas);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      name: "recipes/fajitas",
      recipeId: "fajitas",
      title: "Chicken Fajitas",
      tags: ["mexican"],
      rating: null,
      notes: [],
      prepAhead: [],
    });
  });

  it("stores the prep-ahead tasks it is given and returns them", async () => {
    const response = await post("/v1/recipes?recipeId=fajitas", {
      ...fajitas,
      prepAhead: ["Marinate the chicken overnight."],
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      prepAhead: ["Marinate the chicken overnight."],
    });

    const read = await api.request("/v1/recipes/fajitas", { headers: authed });

    await expect(read.json()).resolves.toMatchObject({
      prepAhead: ["Marinate the chicken overnight."],
    });
  });

  it("rejects prep-ahead tasks that are not a list of strings", async () => {
    const response = await post("/v1/recipes?recipeId=fajitas", { ...fajitas, prepAhead: "Soak" });

    expect(response.status).toBe(400);
  });

  it("returns ALREADY_EXISTS rather than a duplicate row", async () => {
    await post("/v1/recipes?recipeId=fajitas", fajitas);

    const response = await post("/v1/recipes?recipeId=fajitas", fajitas);

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: 409, status: "ALREADY_EXISTS" },
    });
  });

  it("rejects an id that is not a slug", async () => {
    const response = await post("/v1/recipes?recipeId=Not A Slug", fajitas);

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: { status: "INVALID_ARGUMENT" },
    });
  });

  it("reports the offending field when the body is invalid", async () => {
    const response = await post("/v1/recipes?recipeId=fajitas", { ...fajitas, baseServings: 0 });

    expect(response.status).toBe(400);

    const body = (await response.json()) as {
      error: { details: [{ fieldViolations: [{ field: string }] }] };
    };

    expect(body.error.details[0].fieldViolations[0].field).toBe("baseServings");
  });

  it("refuses an ingredient without a scaling kind, naming the field", async () => {
    const { scaling: _, ...unkinded } = fajitas.ingredients[0];
    const response = await post("/v1/recipes?recipeId=fajitas", {
      ...fajitas,
      ingredients: [unkinded],
    });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: {
        status: "INVALID_ARGUMENT",
        details: [{ fieldViolations: [{ field: "ingredients.0.scaling" }] }],
      },
    });
  });

  it("refuses two ingredients that share a name but not a kind", async () => {
    const response = await post("/v1/recipes?recipeId=fajitas", {
      ...fajitas,
      ingredients: [
        ...fajitas.ingredients,
        {
          ingredientName: "Salt",
          quantity: 1,
          unit: "tsp",
          category: "pantry",
          scaling: "seasoning",
          group: null,
        },
      ],
    });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: { status: "INVALID_ARGUMENT", message: expect.stringContaining("Salt") },
    });
  });

  it("refuses a step link that names no ingredient of the recipe, naming the brace", async () => {
    const response = await post("/v1/recipes?recipeId=fajitas", {
      ...fajitas,
      instructions: ["Rub {2 tbsp|Chili Powder} and {1 tsp|cumin} over the chicken."],
    });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: { status: "INVALID_ARGUMENT", message: expect.stringContaining("{1 tsp|cumin}") },
    });
    expect((await api.request("/v1/recipes/fajitas", { headers: authed })).status).toBe(404);
  });

  it("refuses a step whose braces hold no amount, naming the step", async () => {
    const response = await post("/v1/recipes?recipeId=fajitas", {
      ...fajitas,
      instructions: ["Slice {1 lb} chicken.", "Season {to taste}."],
    });

    expect(response.status).toBe(400);

    const body = (await response.json()) as {
      error: { details: [{ fieldViolations: [{ field: string; description: string }] }] };
    };

    expect(body.error.details[0].fieldViolations[0]).toMatchObject({
      field: "instructions.1",
      description: expect.stringContaining("{to taste}"),
    });
  });
});

describe("GET /v1/recipes", () => {
  it("returns a page and a token, then the rest", async () => {
    for (const id of ["a", "b", "c"]) {
      await post(`/v1/recipes?recipeId=${id}`, { ...fajitas, ingredients: [] });
    }

    const first = (await (
      await api.request("/v1/recipes?pageSize=2", { headers: authed })
    ).json()) as {
      recipes: { recipeId: string }[];
      nextPageToken?: string;
    };

    expect(first.recipes.map((r) => r.recipeId)).toEqual(["a", "b"]);
    expect(first.nextPageToken).toBeTruthy();

    const second = (await (
      await api.request(`/v1/recipes?pageToken=${first.nextPageToken}`, { headers: authed })
    ).json()) as { recipes: { recipeId: string }[]; nextPageToken?: string };

    expect(second.recipes.map((r) => r.recipeId)).toEqual(["c"]);
    expect(second.nextPageToken).toBeUndefined();
  });
});

describe("GET /v1/recipes with a bad token", () => {
  it("returns INVALID_ARGUMENT rather than a silently wrong page", async () => {
    const response = await api.request("/v1/recipes?pageToken=garbage!!", { headers: authed });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: { status: "INVALID_ARGUMENT" },
    });
  });
});

describe("GET /v1/recipes/{recipe}", () => {
  it("returns NOT_FOUND for an unknown recipe", async () => {
    const response = await api.request("/v1/recipes/nope", { headers: authed });

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toMatchObject({ error: { status: "NOT_FOUND" } });
  });
});

describe("GET /v1/recipes/{recipe}/ingredients", () => {
  it("returns them in recipe order with resource names", async () => {
    await post("/v1/recipes?recipeId=fajitas", fajitas);

    const body = (await (
      await api.request("/v1/recipes/fajitas/ingredients", { headers: authed })
    ).json()) as { ingredients: { name: string; ingredientName: string; unit: string | null }[] };

    expect(body.ingredients.map((i) => i.ingredientName)).toEqual(["chili powder", "salt"]);
    expect(body.ingredients[0].name).toBe("recipes/fajitas/ingredients/fajitas_chili-powder");
    expect(body.ingredients[0].unit).toBe("tbsp");
  });

  it("distinguishes an unknown recipe from one with no ingredients", async () => {
    await post("/v1/recipes?recipeId=empty", { ...fajitas, ingredients: [] });

    const missing = await api.request("/v1/recipes/nope/ingredients", { headers: authed });
    const empty = await api.request("/v1/recipes/empty/ingredients", { headers: authed });

    expect(missing.status).toBe(404);
    expect(empty.status).toBe(200);
    await expect(empty.json()).resolves.toEqual({ ingredients: [] });
  });
});

describe("POST /v1/recipes/{recipe}/ingredients", () => {
  it("appends one without rewriting the list", async () => {
    await post("/v1/recipes?recipeId=fajitas", fajitas);

    const response = await post("/v1/recipes/fajitas/ingredients", {
      ingredientName: "lime",
      quantity: 1,
      unit: "EA",
      category: "produce",
      scaling: "whole",
      group: null,
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      name: "recipes/fajitas/ingredients/fajitas_lime",
      ingredientName: "lime",
      unit: "ea",
    });

    const body = (await (
      await api.request("/v1/recipes/fajitas/ingredients", { headers: authed })
    ).json()) as { ingredients: { ingredientName: string }[] };

    expect(body.ingredients.map((i) => i.ingredientName)).toEqual(["chili powder", "salt", "lime"]);
  });

  it("returns the kind, and refuses one missing or at odds with a stored namesake", async () => {
    await post("/v1/recipes?recipeId=fajitas", fajitas);

    const added = await post("/v1/recipes/fajitas/ingredients", {
      ingredientName: "cumin",
      quantity: 1,
      unit: "tsp",
      category: "pantry",
      scaling: "seasoning",
      group: null,
    });

    await expect(added.json()).resolves.toMatchObject({ scaling: "seasoning", group: null });

    const unkinded = await post("/v1/recipes/fajitas/ingredients", {
      ingredientName: "lime",
      category: "produce",
      group: null,
    });

    expect(unkinded.status).toBe(400);
    await expect(unkinded.json()).resolves.toMatchObject({
      error: { details: [{ fieldViolations: [{ field: "scaling" }] }] },
    });

    const clashing = await post("/v1/recipes/fajitas/ingredients", {
      ingredientName: "salt",
      quantity: 1,
      unit: "tsp",
      category: "pantry",
      scaling: "seasoning",
      group: "rub",
    });

    expect(clashing.status).toBe(400);
    await expect(clashing.json()).resolves.toMatchObject({
      error: { status: "INVALID_ARGUMENT" },
    });
  });

  it("returns ALREADY_EXISTS for an ingredient already in the same group", async () => {
    await post("/v1/recipes?recipeId=fajitas", fajitas);

    const duplicate = await post("/v1/recipes/fajitas/ingredients", {
      ingredientName: "Salt",
      quantity: 1,
      unit: "tsp",
      category: "pantry",
      scaling: "linear",
      group: null,
    });

    expect(duplicate.status).toBe(409);
    await expect(duplicate.json()).resolves.toMatchObject({
      error: { status: "ALREADY_EXISTS" },
    });
  });

  it("returns NOT_FOUND for an unknown recipe", async () => {
    const response = await post("/v1/recipes/nope/ingredients", {
      ingredientName: "lime",
      category: "produce",
      scaling: "whole",
      group: null,
    });

    expect(response.status).toBe(404);
  });
});

describe("GET /v1/recipes/{recipe}/ingredients/{ingredient}", () => {
  it("returns one ingredient", async () => {
    await post("/v1/recipes?recipeId=fajitas", fajitas);

    const response = await api.request("/v1/recipes/fajitas/ingredients/fajitas_salt", {
      headers: authed,
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      ingredientName: "salt",
      quantity: null,
      notes: "to taste",
    });
  });

  it("returns NOT_FOUND for an ingredient on another recipe", async () => {
    await post("/v1/recipes?recipeId=fajitas", fajitas);
    await post("/v1/recipes?recipeId=other", { ...fajitas, ingredients: [] });

    const response = await api.request("/v1/recipes/other/ingredients/fajitas_salt", {
      headers: authed,
    });

    expect(response.status).toBe(404);
  });
});

describe("PATCH /v1/recipes/{recipe}", () => {
  beforeEach(async () => {
    await post("/v1/recipes?recipeId=fajitas", fajitas);
  });

  function patch(query: string, body: unknown) {
    return api.request(`/v1/recipes/fajitas?${query}`, {
      method: "PATCH",
      headers: { ...authed, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  }

  it("applies only the masked field", async () => {
    const response = await patch("updateMask=title", { title: "Beef Fajitas", baseServings: 2 });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      title: "Beef Fajitas",
      baseServings: 8,
    });
  });

  it("replaces the notes named in the mask, normalized, and returns them", async () => {
    const response = await patch("updateMask=notes", {
      notes: ["Double the sauce", " ", "double the SAUCE"],
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ notes: ["Double the sauce"] });
  });

  it("rejects notes that are not a list of strings", async () => {
    expect((await patch("updateMask=notes", { notes: "Double the sauce" })).status).toBe(400);
    expect((await patch("updateMask=notes", { notes: [1] })).status).toBe(400);
  });

  it("clears the notes when the mask names them and the body leaves them out", async () => {
    await patch("updateMask=notes", { notes: ["Double the sauce"] });

    const response = await patch("updateMask=notes", {});

    await expect(response.json()).resolves.toMatchObject({ notes: [] });
  });

  it("ignores notes in the body when the mask does not name them", async () => {
    const response = await patch("updateMask=title", { title: "Beef Fajitas", notes: ["Ignored"] });

    await expect(response.json()).resolves.toMatchObject({ title: "Beef Fajitas", notes: [] });
  });

  it("replaces the prep-ahead tasks named in the mask, normalized, and returns them", async () => {
    const response = await patch("updateMask=prepAhead", {
      prepAhead: ["Soak the beans overnight.", " ", "soak the beans OVERNIGHT."],
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      prepAhead: ["Soak the beans overnight."],
    });
  });

  it("rejects prep-ahead tasks that are not a list of strings on PATCH", async () => {
    expect((await patch("updateMask=prepAhead", { prepAhead: "Soak" })).status).toBe(400);
    expect((await patch("updateMask=prepAhead", { prepAhead: [1] })).status).toBe(400);
  });

  it("ignores prep-ahead tasks in the body when the mask does not name them", async () => {
    const response = await patch("updateMask=title", { title: "Beef Fajitas", prepAhead: ["No"] });

    await expect(response.json()).resolves.toMatchObject({ prepAhead: [] });
  });

  it("refuses a replacement ingredient list missing a scaling kind, keeping the stored one", async () => {
    const { scaling: _, ...unkinded } = fajitas.ingredients[0];
    const response = await patch("updateMask=ingredients", { ingredients: [unkinded] });

    expect(response.status).toBe(400);

    const stored = (await (
      await api.request("/v1/recipes/fajitas/ingredients", { headers: authed })
    ).json()) as { ingredients: unknown[] };

    expect(stored.ingredients).toHaveLength(2);
  });

  it("refuses a replacement ingredient list that splits a name across kinds", async () => {
    const response = await patch("updateMask=ingredients", {
      ingredients: [
        {
          ingredientName: "salt",
          quantity: 1,
          unit: "tsp",
          category: "pantry",
          scaling: "seasoning",
          group: null,
        },
        {
          ingredientName: "salt",
          quantity: 1,
          unit: "tbsp",
          category: "pantry",
          scaling: "linear",
          group: null,
        },
      ],
    });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: { status: "INVALID_ARGUMENT" },
    });
  });

  it("refuses steps whose link names no stored ingredient", async () => {
    const response = await patch("updateMask=instructions", {
      instructions: ["Add {1 tsp|cumin}."],
    });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: { status: "INVALID_ARGUMENT" },
    });
  });

  it("rejects a mask naming an unknown field instead of silently doing nothing", async () => {
    const response = await patch("updateMask=titel", { title: "typo" });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: { status: "INVALID_ARGUMENT", message: expect.stringContaining("titel") },
    });
  });

  it("requires a mask", async () => {
    const response = await patch("", { title: "x" });

    expect(response.status).toBe(400);
  });

  it("sets a rating named in the mask, and returns it", async () => {
    const response = await patch("updateMask=rating", { rating: 5 });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ rating: 5 });
  });

  it("rejects a rating outside 1–5", async () => {
    const response = await patch("updateMask=rating", { rating: 6 });

    expect(response.status).toBe(400);
  });
});

describe("DELETE /v1/recipes/{recipe}", () => {
  it("removes the recipe and its ingredients", async () => {
    await post("/v1/recipes?recipeId=fajitas", fajitas);

    expect(
      (await api.request("/v1/recipes/fajitas", { method: "DELETE", headers: authed })).status,
    ).toBe(200);
    expect((await api.request("/v1/recipes/fajitas", { headers: authed })).status).toBe(404);
    expect((await api.request("/v1/recipes/fajitas/ingredients", { headers: authed })).status).toBe(
      404,
    );
  });

  it("returns NOT_FOUND for a recipe that is not there", async () => {
    const response = await api.request("/v1/recipes/nope", { method: "DELETE", headers: authed });

    expect(response.status).toBe(404);
  });
});

describe("POST /v1/recipes/{recipe}:scale", () => {
  beforeEach(async () => {
    await post("/v1/recipes?recipeId=stirfry", {
      title: "Stir fry",
      baseServings: 6,
      ingredients: [
        {
          ingredientName: "soy sauce",
          quantity: 1 / 3,
          unit: "cup",
          category: "pantry",
          scaling: "linear",
          group: null,
        },
        {
          ingredientName: "chicken",
          quantity: 1.5,
          unit: "lb",
          category: "meat",
          scaling: "linear",
          group: null,
        },
      ],
    });
  });

  it("returns measurable quantities without changing the recipe", async () => {
    const response = await post("/v1/recipes/stirfry:scale", { targetServings: 8 });

    expect(response.status).toBe(200);

    const body = (await response.json()) as {
      factor: number;
      ingredients: { ingredientName: string; quantity: number; unit: string }[];
    };

    expect(body.factor).toBeCloseTo(4 / 3, 4);
    expect(body.ingredients).toEqual([
      expect.objectContaining({ ingredientName: "soy sauce", quantity: 7, unit: "tbsp" }),
      expect.objectContaining({ ingredientName: "chicken", quantity: 2, unit: "lb" }),
    ]);

    // Still 1/3 cup on the stored recipe.
    const stored = (await (
      await api.request("/v1/recipes/stirfry/ingredients", { headers: authed })
    ).json()) as { ingredients: { quantity: number; unit: string }[] };

    expect(stored.ingredients[0].unit).toBe("cup");
  });

  it("puts each ingredient on its kind's curve when scaling up, and says which kind", async () => {
    await post("/v1/recipes?recipeId=bread", {
      title: "Bread",
      baseServings: 8,
      ingredients: [
        {
          ingredientName: "salt",
          quantity: 2,
          unit: "tsp",
          category: "pantry",
          scaling: "seasoning",
          group: null,
        },
        {
          ingredientName: "yeast",
          quantity: 2,
          unit: "tsp",
          category: "pantry",
          scaling: "leavening",
          group: null,
        },
        {
          ingredientName: "egg",
          quantity: 1,
          unit: null,
          category: "dairy",
          scaling: "whole",
          group: null,
        },
      ],
    });

    const response = await post("/v1/recipes/bread:scale", { targetServings: 12 });

    // 1.5^0.6 is 1.28 and 1.5^0.8 is 1.38: 2.55 tsp snaps to 2 1/2, and 2.77 to 2 3/4.
    await expect(response.json()).resolves.toMatchObject({
      ingredients: [
        { ingredientName: "salt", quantity: 2.5, unit: "tsp", scaling: "seasoning", group: null },
        { ingredientName: "yeast", quantity: 2.75, unit: "tsp", scaling: "leavening", group: null },
        { ingredientName: "egg", quantity: 2, unit: null, scaling: "whole", group: null },
      ],
    });
  });

  it("returns NOT_FOUND for a recipe that does not exist", async () => {
    const response = await post("/v1/recipes/nope:scale", { targetServings: 4 });

    expect(response.status).toBe(404);
    // Naming the recipe proves the parameter bound and the lookup ran — a missing route would
    // also answer 404, and this test used to pass for that reason.
    await expect(response.json()).resolves.toMatchObject({
      error: { status: "NOT_FOUND", message: expect.stringContaining("nope") },
    });
  });

  it.each([0, -2])("rejects %i servings", async (targetServings) => {
    expect((await post(`/v1/recipes/stirfry:scale`, { targetServings })).status).toBe(400);
  });
});

describe("ingredient groups", () => {
  const item = (ingredientName: string, group: string | null) => ({
    ingredientName,
    quantity: 1,
    unit: "cup",
    category: "produce",
    scaling: "linear",
    group,
  });
  const tacos = {
    title: "Fish Tacos",
    baseServings: 4,
    ingredients: [item("cod", null), item("cabbage", " Slaw "), item("lime juice", "slaw")],
  };

  it("stores each group normalized, and returns it from the list and from :scale", async () => {
    expect((await post("/v1/recipes?recipeId=tacos", tacos)).status).toBe(200);

    const listed = await api.request("/v1/recipes/tacos/ingredients", { headers: authed });

    await expect(listed.json()).resolves.toMatchObject({
      ingredients: [{ group: null }, { group: "slaw" }, { group: "slaw" }],
    });

    const scaled = await post("/v1/recipes/tacos:scale", { targetServings: 8 });

    await expect(scaled.json()).resolves.toMatchObject({
      ingredients: [{ group: null }, { group: "slaw" }, { group: "slaw" }],
    });
  });

  it("refuses an ingredient without a group, naming the field", async () => {
    const { group: _, ...ungrouped } = tacos.ingredients[0];
    const response = await post("/v1/recipes?recipeId=tacos", {
      ...tacos,
      ingredients: [ungrouped],
    });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: { details: [{ fieldViolations: [{ field: "ingredients.0.group" }] }] },
    });
  });

  it("refuses a group over 40 characters once trimmed and single-spaced", async () => {
    const fits = await post("/v1/recipes?recipeId=tacos", {
      ...tacos,
      ingredients: [item("cod", `  ${"a".repeat(20)}    ${"b".repeat(19)}  `)],
    });
    const tooLong = await post("/v1/recipes?recipeId=tacos-2", {
      ...tacos,
      ingredients: [item("cod", "a".repeat(41))],
    });

    expect(fits.status).toBe(200);
    await expect(
      (await api.request("/v1/recipes/tacos/ingredients", { headers: authed })).json(),
    ).resolves.toMatchObject({ ingredients: [{ group: `${"a".repeat(20)} ${"b".repeat(19)}` }] });
    expect(tooLong.status).toBe(400);
    await expect(tooLong.json()).resolves.toMatchObject({
      error: { details: [{ fieldViolations: [{ field: "ingredients.0.group" }] }] },
    });
  });

  it("refuses a split group on create, writing nothing", async () => {
    const response = await post("/v1/recipes?recipeId=tacos", {
      ...tacos,
      ingredients: [item("cabbage", "slaw"), item("cod", null), item("lime juice", "Slaw")],
    });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: { status: "INVALID_ARGUMENT", message: expect.stringContaining("cod") },
    });
    expect((await api.request("/v1/recipes/tacos", { headers: authed })).status).toBe(404);
  });

  it("refuses a split group in a replacement list, keeping the stored one", async () => {
    await post("/v1/recipes?recipeId=tacos", tacos);

    const response = await api.request("/v1/recipes/tacos?updateMask=ingredients", {
      method: "PATCH",
      headers: { ...authed, "content-type": "application/json" },
      body: JSON.stringify({
        ingredients: [item("cabbage", "slaw"), item("cod", null), item("lime juice", "slaw")],
      }),
    });

    expect(response.status).toBe(400);

    const listed = await api.request("/v1/recipes/tacos/ingredients", { headers: authed });

    await expect(listed.json()).resolves.toMatchObject({
      ingredients: [{ ingredientName: "cod" }, { ingredientName: "cabbage" }, {}],
    });
  });

  it("refuses an added ingredient without a group, naming the field", async () => {
    await post("/v1/recipes?recipeId=tacos", tacos);

    const { group: _, ...ungrouped } = item("salsa", null);
    const response = await post("/v1/recipes/tacos/ingredients", ungrouped);

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: { details: [{ fieldViolations: [{ field: "group" }] }] },
    });
  });

  it("adds an ingredient to the last group, and refuses one for an earlier group or none", async () => {
    await post("/v1/recipes?recipeId=tacos", {
      ...tacos,
      ingredients: [item("cabbage", "slaw"), item("sour cream", "crema")],
    });

    const intoLast = await post("/v1/recipes/tacos/ingredients", item("chipotle", "Crema"));
    const intoEarlier = await post("/v1/recipes/tacos/ingredients", item("radish", "slaw"));

    expect(intoLast.status).toBe(200);
    expect(intoEarlier.status).toBe(400);
    await expect(intoEarlier.json()).resolves.toMatchObject({
      error: { status: "INVALID_ARGUMENT", message: expect.stringContaining("sour cream") },
    });

    const ungrouped = await post("/v1/recipes/tacos/ingredients", item("cod", null));

    expect(ungrouped.status).toBe(400);
    await expect(ungrouped.json()).resolves.toMatchObject({
      error: { status: "INVALID_ARGUMENT", message: expect.stringContaining("cod") },
    });
  });
});

describe("POST /v1/units:convert", () => {
  it("converts within a dimension", async () => {
    const response = await post("/v1/units:convert", { quantity: 1, from: "cup", to: "tbsp" });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ quantity: 16, unit: "tbsp" });
  });

  it("refuses volume against mass", async () => {
    const response = await post("/v1/units:convert", { quantity: 1, from: "cup", to: "gram" });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: { status: "INVALID_ARGUMENT", message: expect.stringContaining("volume") },
    });
  });

  it("refuses a unit it does not know", async () => {
    expect((await post("/v1/units:convert", { quantity: 1, from: "clove", to: "g" })).status).toBe(
      400,
    );
  });
});

describe("POST /v1/recipes:parse", () => {
  const html = `<html><head><script type="application/ld+json">${JSON.stringify({
    "@type": "Recipe",
    name: "Parsed Fajitas",
    recipeYield: "4 servings",
    recipeIngredient: ["2 lb chicken", "3 peppers"],
    recipeInstructions: [{ "@type": "HowToStep", text: "Cook." }],
  })}</script></head></html>`;

  it("returns a draft from the page the caller sent, without fetching or saving", async () => {
    fetchPageMock.mockReset();

    const response = await post("/v1/recipes:parse", { url: "https://example.test/fajitas", html });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      title: "Parsed Fajitas",
      sourceUrl: "https://example.test/fajitas",
      imageUrl: null,
      baseServings: 4,
      yieldText: "4 servings",
      prepMin: null,
      cookMin: null,
      totalMin: null,
      ingredients: [{ text: "2 lb chicken" }, { text: "3 peppers" }],
      instructions: ["Cook."],
    });
    expect(fetchPageMock).not.toHaveBeenCalled();

    const list = (await (await api.request("/v1/recipes", { headers: authed })).json()) as {
      recipes: unknown[];
    };

    expect(list.recipes).toEqual([]);
  });

  it("returns INVALID_ARGUMENT for a page with no recipe", async () => {
    const response = await post("/v1/recipes:parse", {
      url: "https://example.test/blog",
      html: "<html><body>blog</body></html>",
    });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: { status: "INVALID_ARGUMENT" },
    });
  });

  it("returns INVALID_ARGUMENT for a URL that is not a public web address", async () => {
    const response = await post("/v1/recipes:parse", { url: "http://localhost:3000/x", html });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: { status: "INVALID_ARGUMENT" },
    });
  });

  it("rejects a request without the page", async () => {
    expect((await post("/v1/recipes:parse", { url: "https://example.test/x" })).status).toBe(400);
  });
});

describe("POST /v1/recipes:scrape", () => {
  it("returns a draft without saving it", async () => {
    const jsonLd = {
      "@type": "Recipe",
      name: "Scraped Fajitas",
      recipeYield: ["4", "4 (2 fajitas each)"],
      totalTime: "PT40M",
      recipeIngredient: ["2 lb chicken", "3 peppers"],
      recipeInstructions: [{ "@type": "HowToStep", text: "Cook." }],
    };

    fetchPageMock.mockResolvedValueOnce({
      status: 200,
      location: null,
      html: `<html><head><script type="application/ld+json">${JSON.stringify(
        jsonLd,
      )}</script></head></html>`,
    });

    const response = await post("/v1/recipes:scrape", { url: "https://example.test/fajitas" });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      title: "Scraped Fajitas",
      baseServings: 4,
      yieldText: "4 (2 fajitas each)",
      totalMin: 40,
      ingredients: [{ text: "2 lb chicken" }, { text: "3 peppers" }],
    });

    // Nothing was created.
    const list = (await (await api.request("/v1/recipes", { headers: authed })).json()) as {
      recipes: unknown[];
    };

    expect(list.recipes).toEqual([]);
  });

  it("returns INVALID_ARGUMENT for a page with no recipe", async () => {
    fetchPageMock.mockResolvedValueOnce({
      status: 200,
      location: null,
      html: "<html><body>blog</body></html>",
    });

    const response = await post("/v1/recipes:scrape", { url: "https://example.test/blog" });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: { status: "INVALID_ARGUMENT" },
    });
  });

  it("returns UNAVAILABLE when the page refuses to load", async () => {
    fetchPageMock.mockResolvedValueOnce({ status: 403, location: null, html: "" });

    const response = await post("/v1/recipes:scrape", { url: "https://example.test/blocked" });

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({ error: { status: "UNAVAILABLE" } });
  });

  it("rejects something that is not a URL", async () => {
    expect((await post("/v1/recipes:scrape", { url: "not a url" })).status).toBe(400);
  });
});
