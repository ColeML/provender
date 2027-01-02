import type { Database } from "@server/db";
import { createTestDb } from "@server/db/testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createPlan, setPlanDay } from "./plans";
import { getPrepByDate, getPrepFor } from "./prep";
import { createRecipe } from "./recipes";

const H = "loewer";
const WEEK = "2026-W48";
const TUESDAY = "2026-11-24";
const WEDNESDAY = "2026-11-25";

let db: Database;
let close: () => Promise<void>;

function dish(id: string, title: string, prepAhead: string[] = []) {
  return createRecipe(H, id, { title, baseServings: 4, prepAhead }, [], db);
}

beforeEach(async () => {
  ({ db, close } = await createTestDb());

  await createPlan(H, WEEK, 120, db);
  await dish("fajitas", "Chicken Fajitas", ["Marinate the chicken in the fridge (8–24 hours)."]);
  await dish("rice", "Cilantro Rice");
  await dish("beans", "Refried Beans", ["Soak the pinto beans overnight."]);
  await dish("flan", "Flan", ["Bake the flan and chill it overnight.", "Make the caramel."]);
  await dish("oats", "Overnight Oats", ["Stir the oats into the milk and refrigerate."]);
});

afterEach(async () => {
  await close();
});

describe("getPrepFor", () => {
  it("lists prep from the side and the extras, not only the main", async () => {
    await dish("tacos", "Fish Tacos");
    await setPlanDay(
      H,
      WEEK,
      WEDNESDAY,
      "dinner",
      { servings: 8, main: "tacos", side: "beans", extras: ["rice", "flan"] },
      db,
    );

    await expect(getPrepFor(H, WEDNESDAY, db)).resolves.toEqual([
      {
        slot: "dinner",
        recipeId: "beans",
        title: "Refried Beans",
        tasks: ["Soak the pinto beans overnight."],
      },
      {
        slot: "dinner",
        recipeId: "flan",
        title: "Flan",
        tasks: ["Bake the flan and chill it overnight.", "Make the caramel."],
      },
    ]);
  });

  it("puts breakfast before dinner, whatever order they were planned in", async () => {
    await setPlanDay(H, WEEK, WEDNESDAY, "dinner", { servings: 8, main: "fajitas" }, db);
    await setPlanDay(H, WEEK, WEDNESDAY, "breakfast", { servings: 4, main: "oats" }, db);

    const prep = await getPrepFor(H, WEDNESDAY, db);

    expect(prep.map((each) => [each.slot, each.recipeId])).toEqual([
      ["breakfast", "oats"],
      ["dinner", "fajitas"],
    ]);
  });

  it("reads a slot as main, then side, then extras in their order", async () => {
    await dish("churros", "Churros", ["Make the dough and chill it."]);
    await setPlanDay(
      H,
      WEEK,
      WEDNESDAY,
      "dinner",
      { servings: 8, main: "fajitas", side: "beans", extras: ["flan", "churros"] },
      db,
    );

    const prep = await getPrepFor(H, WEDNESDAY, db);

    expect(prep.map((each) => each.recipeId)).toEqual(["fajitas", "beans", "flan", "churros"]);
  });

  it("is empty for a date with nothing planned", async () => {
    await setPlanDay(H, WEEK, TUESDAY, "dinner", { servings: 8, main: "fajitas" }, db);

    await expect(getPrepFor(H, WEDNESDAY, db)).resolves.toEqual([]);
  });

  it("is empty for a date in a week with no plan at all", async () => {
    await expect(getPrepFor(H, "2026-12-07", db)).resolves.toEqual([]);
  });

  it("is empty when nothing planned that day needs prep", async () => {
    await dish("tacos", "Fish Tacos");
    await setPlanDay(
      H,
      WEEK,
      WEDNESDAY,
      "dinner",
      { servings: 8, main: "tacos", side: "rice" },
      db,
    );

    await expect(getPrepFor(H, WEDNESDAY, db)).resolves.toEqual([]);
  });
});

describe("getPrepByDate", () => {
  it("keeps each date's prep apart, and leaves out a date with none", async () => {
    await setPlanDay(H, WEEK, TUESDAY, "dinner", { servings: 8, main: "fajitas" }, db);
    await setPlanDay(H, WEEK, WEDNESDAY, "breakfast", { servings: 4, main: "oats" }, db);
    await setPlanDay(H, WEEK, "2026-11-26", "dinner", { servings: 8, main: "rice" }, db);

    const prep = await getPrepByDate(H, [TUESDAY, WEDNESDAY, "2026-11-26"], db);

    expect(Object.keys(prep).sort()).toEqual([TUESDAY, WEDNESDAY]);
    expect(prep[TUESDAY].map((dish) => dish.recipeId)).toEqual(["fajitas"]);
    expect(prep[WEDNESDAY].map((dish) => dish.recipeId)).toEqual(["oats"]);
  });
});
