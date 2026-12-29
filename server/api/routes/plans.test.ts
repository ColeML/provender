import { beforeEach, describe, expect, it } from "vitest";

import { request, testDb } from "@server/api/testing";
import { setConfigValue } from "@server/services/config";
import { createRecipe } from "@server/services/recipes";

const WEEK = "2026-W36";
const MONDAY = "2026-08-31";

beforeEach(async () => {
  await setConfigValue("loewer", "default_budget", "120", testDb);

  for (const id of ["fajitas", "pico"]) {
    await createRecipe("loewer", id, { title: id, baseServings: 8 }, [], testDb);
  }
});

describe("POST /v1/plans", () => {
  it("creates the week with the configured budget", async () => {
    const response = await request("POST", `/v1/plans?planId=${WEEK}`, {});

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      name: `plans/${WEEK}`,
      planId: WEEK,
      budgetTarget: 120,
      days: [],
    });
  });

  it("returns ALREADY_EXISTS for a week that is planned", async () => {
    await request("POST", `/v1/plans?planId=${WEEK}`, {});

    expect((await request("POST", `/v1/plans?planId=${WEEK}`, {})).status).toBe(409);
  });

  it("rejects an id that is not an ISO week", async () => {
    const response = await request("POST", "/v1/plans?planId=next-week", {});

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: { status: "INVALID_ARGUMENT" },
    });
  });
});

describe("PUT /v1/plans/{plan}/days/{day}", () => {
  beforeEach(async () => {
    await request("POST", `/v1/plans?planId=${WEEK}`, {});
  });

  it("writes a day with its main, side and extras", async () => {
    const response = await request("PUT", `/v1/plans/${WEEK}/days/${MONDAY}`, {
      servings: 8,
      main: "fajitas",
      side: "pico",
      notes: "hot day, no oven",
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      name: `plans/${WEEK}/days/${MONDAY}`,
      main: "fajitas",
      side: "pico",
      servings: 8,
      notes: "hot day, no oven",
    });
  });

  it("refuses a date outside the plan's week", async () => {
    const response = await request("PUT", `/v1/plans/${WEEK}/days/2026-09-07`, {
      servings: 8,
      main: "fajitas",
    });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: { status: "INVALID_ARGUMENT", message: expect.stringContaining("2026-W37") },
    });
  });

  it("rejects a day that is not a date", async () => {
    expect((await request("PUT", `/v1/plans/${WEEK}/days/monday`, { servings: 8 })).status).toBe(
      400,
    );
  });
});

describe("GET /v1/plans/{plan}", () => {
  it("returns only planned days, with no phantom blanks", async () => {
    await request("POST", `/v1/plans?planId=${WEEK}`, {});
    await request("PUT", `/v1/plans/${WEEK}/days/${MONDAY}`, { servings: 8, main: "fajitas" });

    const body = (await (await request("GET", `/v1/plans/${WEEK}`)).json()) as {
      days: { date: string }[];
    };

    expect(body.days).toHaveLength(1);
    expect(body.days[0].date).toBe(MONDAY);
  });

  it("returns NOT_FOUND for an unplanned week", async () => {
    expect((await request("GET", `/v1/plans/${WEEK}`)).status).toBe(404);
  });
});

describe("GET /v1/plans/{plan}/ingredients", () => {
  it("names each line's recipe and how many planned days use it", async () => {
    await createRecipe(
      "loewer",
      "salsa",
      { title: "Salsa", baseServings: 8 },
      [
        {
          name: "tomato",
          quantity: 1.5,
          unit: "lb",
          category: "produce",
          scaling: "linear",
          group: "sauce",
        },
      ],
      testDb,
    );
    await request("POST", `/v1/plans?planId=${WEEK}`, {});
    await request("PUT", `/v1/plans/${WEEK}/days/${MONDAY}`, { servings: 8, side: "salsa" });
    await request("PUT", `/v1/plans/${WEEK}/days/2026-09-01`, { servings: 8, side: "salsa" });

    const response = await request("GET", `/v1/plans/${WEEK}/ingredients`);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      ingredients: [
        {
          name: "recipes/salsa/ingredients/salsa_tomato",
          recipeId: "salsa",
          dayCount: 2,
          ingredientName: "tomato",
          quantity: 1.5,
          unit: "lb",
          category: "produce",
          notes: null,
          scaling: "linear",
          group: "sauce",
        },
      ],
    });
  });

  it("returns NOT_FOUND for an unplanned week", async () => {
    expect((await request("GET", `/v1/plans/${WEEK}/ingredients`)).status).toBe(404);
  });

  it("rejects an id that is not an ISO week", async () => {
    expect((await request("GET", "/v1/plans/next-week/ingredients")).status).toBe(400);
  });
});

describe("PATCH /v1/plans/{plan}", () => {
  it("returns NOT_FOUND for an id that is not an ISO week", async () => {
    const response = await request("PATCH", "/v1/plans/next-week?updateMask=budgetTarget", {
      budgetTarget: 5,
    });

    expect(response.status).toBe(404);
  });
});

describe("DELETE /v1/plans/{plan}/days/{day}", () => {
  it("clears the day, replacing plan-clear", async () => {
    await request("POST", `/v1/plans?planId=${WEEK}`, {});
    await request("PUT", `/v1/plans/${WEEK}/days/${MONDAY}`, { servings: 8, main: "fajitas" });

    expect((await request("DELETE", `/v1/plans/${WEEK}/days/${MONDAY}`)).status).toBe(200);
    expect((await request("GET", `/v1/plans/${WEEK}/days/${MONDAY}`)).status).toBe(404);
  });
});

describe("POST /v1/plans/{plan}:commit", () => {
  const body = {
    budgetTarget: 95,
    recipes: [
      {
        recipeId: "gnocchi",
        title: "Sheet-Pan Gnocchi",
        baseServings: 8,
        ingredients: [
          {
            ingredientName: "gnocchi",
            quantity: 32,
            unit: "oz",
            category: "pantry",
            scaling: "linear",
            group: null,
          },
        ],
      },
    ],
    days: [{ date: MONDAY, servings: 8, main: "gnocchi", notes: "58F and wet" }],
  };

  it("writes the week and reports what it wrote", async () => {
    const response = await request("POST", `/v1/plans/${WEEK}:commit`, body);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      plan: {
        name: `plans/${WEEK}`,
        planId: WEEK,
        budgetTarget: 95,
        days: [{ date: MONDAY, main: "gnocchi", servings: 8 }],
      },
      createdRecipeIds: ["gnocchi"],
      historyEntryIds: [`${MONDAY}-gnocchi`],
    });
  });

  it.each([
    ["a misspelled query flag", "?validate_only=true", {}],
    ["validateOnly in the body", "", { validateOnly: true }],
  ])("refuses %s rather than committing the week", async (_, query, extra) => {
    const response = await request("POST", `/v1/plans/${WEEK}:commit${query}`, {
      ...body,
      ...extra,
    });

    expect(response.status).toBe(400);
    expect((await request("GET", `/v1/plans/${WEEK}`)).status).toBe(404);
  });

  it("commits the week when validateOnly is false", async () => {
    await request("POST", `/v1/plans/${WEEK}:commit?validateOnly=false`, body);

    expect((await request("GET", `/v1/plans/${WEEK}`)).status).toBe(200);
  });

  it("validates the week without writing it when validateOnly is set", async () => {
    const response = await request("POST", `/v1/plans/${WEEK}:commit?validateOnly=true`, body);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ createdRecipeIds: ["gnocchi"] });
    expect((await request("GET", `/v1/plans/${WEEK}`)).status).toBe(404);
    expect((await request("GET", "/v1/recipes/gnocchi")).status).toBe(404);
  });

  it.each([
    [
      "without a scaling kind",
      [{ ingredientName: "salt", quantity: 1, unit: "tsp", category: "pantry" }],
    ],
    [
      "that splits a name across kinds",
      [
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
    ],
    [
      "without a group",
      [
        {
          ingredientName: "salt",
          quantity: 1,
          unit: "tsp",
          category: "pantry",
          scaling: "seasoning",
        },
      ],
    ],
    [
      "that splits a group",
      [
        { ingredientName: "soy sauce", category: "pantry", scaling: "linear", group: "Sauce" },
        { ingredientName: "chicken", category: "meat", scaling: "linear", group: null },
        { ingredientName: "honey", category: "pantry", scaling: "linear", group: "sauce" },
      ],
    ],
  ])("refuses a recipe with an ingredient %s, writing nothing", async (_, ingredients) => {
    const response = await request("POST", `/v1/plans/${WEEK}:commit`, {
      ...body,
      recipes: [{ ...body.recipes[0], ingredients }],
    });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({ error: { status: "INVALID_ARGUMENT" } });
    expect((await request("GET", "/v1/recipes/gnocchi")).status).toBe(404);
  });

  it("refuses a recipe whose step links to no ingredient of it, writing nothing", async () => {
    const response = await request("POST", `/v1/plans/${WEEK}:commit`, {
      ...body,
      recipes: [{ ...body.recipes[0], instructions: ["Add {1 tsp|nutmeg}."] }],
    });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({ error: { status: "INVALID_ARGUMENT" } });
    expect((await request("GET", "/v1/recipes/gnocchi")).status).toBe(404);
  });

  it("refuses a kind clash before checking the days already planned", async () => {
    await request("POST", `/v1/plans/${WEEK}:commit`, body);

    const response = await request("POST", `/v1/plans/${WEEK}:commit`, {
      ...body,
      recipes: [
        {
          ...body.recipes[0],
          recipeId: "gnocchi-2",
          ingredients: [
            { ingredientName: "salt", category: "pantry", scaling: "seasoning", group: null },
            { ingredientName: "salt", category: "pantry", scaling: "linear", group: null },
          ],
        },
      ],
      days: [{ date: MONDAY, servings: 8, main: "gnocchi-2" }],
    });

    expect(response.status).toBe(400);
  });

  it("maps a taken recipe id to ALREADY_EXISTS", async () => {
    const response = await request("POST", `/v1/plans/${WEEK}:commit`, {
      ...body,
      recipes: [{ recipeId: "fajitas", title: "Fajitas", baseServings: 8 }],
      days: [{ date: MONDAY, servings: 8, main: "fajitas" }],
    });

    expect(response.status).toBe(409);
  });

  it("maps a day already planned to ALREADY_EXISTS", async () => {
    await request("POST", `/v1/plans/${WEEK}:commit`, body);

    const response = await request("POST", `/v1/plans/${WEEK}:commit`, {
      recipes: [],
      days: [{ date: MONDAY, servings: 4, main: "pico" }],
    });

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({
      error: { status: "ALREADY_EXISTS", message: expect.stringContaining(MONDAY) },
    });
  });

  it("overwrites that day when the caller opts in", async () => {
    await request("POST", `/v1/plans/${WEEK}:commit`, body);

    const response = await request("POST", `/v1/plans/${WEEK}:commit`, {
      replaceExistingDays: true,
      recipes: [],
      days: [{ date: MONDAY, servings: 4, main: "pico" }],
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      plan: { days: [{ date: MONDAY, main: "pico", servings: 4 }] },
    });
  });

  it("maps an unknown recipe on a day to INVALID_ARGUMENT", async () => {
    const response = await request("POST", `/v1/plans/${WEEK}:commit`, {
      recipes: [],
      days: [{ date: MONDAY, servings: 8, main: "ghost" }],
    });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: { status: "INVALID_ARGUMENT", message: expect.stringContaining("ghost") },
    });
  });

  it("rejects an empty days array before reaching the service", async () => {
    const response = await request("POST", `/v1/plans/${WEEK}:commit`, { recipes: [], days: [] });

    expect(response.status).toBe(400);
  });
});
