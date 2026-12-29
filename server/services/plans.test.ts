import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createTestDb } from "@server/db/testing";
import type { Database } from "@server/db";
import { setConfigValue } from "@server/services/config";
import { listHistory, recordMeal } from "@server/services/history";
import { createRecipe, deleteRecipe } from "@server/services/recipes";

import {
  currentOrLatestPlan,
  createPlan,
  DateOutsidePlanError,
  DuplicateRecipeError,
  InvalidDateError,
  deletePlan,
  deletePlanDay,
  getPlan,
  getPlanDay,
  InvalidPlanIdError,
  listPlanIngredients,
  movePlanDay,
  PlanDayNotFoundError,
  PlanExistsError,
  PlanNotFoundError,
  setPlanDay,
  updatePlan,
  upsertPlan,
} from "./plans";

const H = "loewer";
const WEEK = "2026-W36";
const MONDAY = "2026-08-31";

let db: Database;
let close: () => Promise<void>;

beforeEach(async () => {
  ({ db, close } = await createTestDb());

  await setConfigValue(H, "default_budget", "120", db);

  for (const id of ["fajitas", "pico", "cornbread", "brownies"]) {
    await createRecipe(H, id, { title: id, baseServings: 8 }, [], db);
  }
});

afterEach(async () => {
  await close();
});

describe("createPlan", () => {
  it("keeps the target it was created with when the default changes later", async () => {
    await createPlan(H, WEEK, undefined, db);
    await setConfigValue(H, "default_budget", "200", db);

    const { plan } = await getPlan(H, WEEK, db);

    expect(plan.budgetTarget).toBe("120.00");
  });

  it("refuses a duplicate week rather than creating a second one", async () => {
    await createPlan(H, WEEK, undefined, db);

    await expect(createPlan(H, WEEK, undefined, db)).rejects.toBeInstanceOf(PlanExistsError);
  });

  it.each(["2026-36", "2026-W54", "next-week"])("rejects %s as a plan id", async (id) => {
    await expect(createPlan(H, id, undefined, db)).rejects.toBeInstanceOf(InvalidPlanIdError);
  });
});

describe("setPlanDay", () => {
  beforeEach(async () => {
    await createPlan(H, WEEK, undefined, db);
  });

  it("stores the main, side and extras as rows", async () => {
    await setPlanDay(
      H,
      WEEK,
      MONDAY,
      "dinner",
      { servings: 8, main: "fajitas", side: "pico", extras: ["cornbread", "brownies"] },
      db,
    );

    const day = await getPlanDay(H, WEEK, MONDAY, "dinner", db);

    expect(day.main).toBe("fajitas");
    expect(day.side).toBe("pico");
    expect(day.extras).toEqual(["cornbread", "brownies"]);
  });

  it("replaces the whole day when written again", async () => {
    await setPlanDay(H, WEEK, MONDAY, "dinner", { servings: 8, main: "fajitas", side: "pico" }, db);
    await setPlanDay(H, WEEK, MONDAY, "dinner", { servings: 4, main: "cornbread" }, db);

    const day = await getPlanDay(H, WEEK, MONDAY, "dinner", db);

    expect(day.main).toBe("cornbread");
    expect(day.side).toBeNull();
    expect(day.servings).toBe(4);
  });

  it("keeps per-day servings, so a potluck day differs from the rest of the week", async () => {
    await setPlanDay(H, WEEK, MONDAY, "dinner", { servings: 8, main: "fajitas" }, db);
    await setPlanDay(
      H,
      WEEK,
      "2026-09-03",
      "dinner",
      { servings: 27, status: "potluck", main: "cornbread" },
      db,
    );

    const { days } = await getPlan(H, WEEK, db);

    expect(days.map((day) => day.servings)).toEqual([8, 27]);
    expect(days.map((day) => day.status)).toEqual(["planned", "potluck"]);
  });

  it("refuses a date outside the plan's own week", async () => {
    // The Monday of W37 — a caller mistake that would otherwise store a day the grid never shows.
    await expect(
      setPlanDay(H, WEEK, "2026-09-07", "dinner", { servings: 8, main: "fajitas" }, db),
    ).rejects.toBeInstanceOf(DateOutsidePlanError);
  });

  it("refuses the same recipe in two roles, rather than failing on a key clash", async () => {
    await expect(
      setPlanDay(H, WEEK, MONDAY, "dinner", { servings: 8, main: "fajitas", side: "fajitas" }, db),
    ).rejects.toBeInstanceOf(DuplicateRecipeError);
  });

  it("refuses a recipe repeated in extras", async () => {
    await expect(
      setPlanDay(
        H,
        WEEK,
        MONDAY,
        "dinner",
        { servings: 8, main: "fajitas", extras: ["pico", "pico"] },
        db,
      ),
    ).rejects.toBeInstanceOf(DuplicateRecipeError);
  });

  it.each(["2026-13-45", "2026-02-30"])(
    "refuses %s, which is not a calendar date",
    async (date) => {
      await expect(
        setPlanDay(H, WEEK, date, "dinner", { servings: 8, main: "fajitas" }, db),
      ).rejects.toBeInstanceOf(InvalidDateError);
    },
  );

  it("refuses to write a day into a plan that does not exist", async () => {
    await expect(
      setPlanDay(H, "2026-W37", "2026-09-07", "dinner", { servings: 8 }, db),
    ).rejects.toBeInstanceOf(PlanNotFoundError);
  });

  it("writes nothing when a recipe on the day does not exist", async () => {
    await expect(
      setPlanDay(H, WEEK, MONDAY, "dinner", { servings: 8, main: "not-a-recipe" }, db),
    ).rejects.toThrow();

    await expect(getPlanDay(H, WEEK, MONDAY, "dinner", db)).rejects.toBeInstanceOf(
      PlanDayNotFoundError,
    );
  });
});

describe("getPlan", () => {
  it("reports a missing plan rather than an empty week", async () => {
    await expect(getPlan(H, WEEK, db)).rejects.toBeInstanceOf(PlanNotFoundError);
  });
});

describe("listPlanIngredients", () => {
  const item = (name: string) => ({
    name,
    quantity: 2,
    unit: "cup",
    category: "produce" as const,
    scaling: "linear" as const,
  });

  beforeEach(async () => {
    await createPlan(H, WEEK, undefined, db);
    await createRecipe(H, "soup", { title: "Soup", baseServings: 8 }, [item("onion")], db);
    await createRecipe(H, "salad", { title: "Salad", baseServings: 8 }, [item("onion")], db);
    await createRecipe(
      H,
      "crisp",
      { title: "Crisp", baseServings: 8 },
      [item("oats"), item("apples")],
      db,
    );
  });

  it("returns each planned recipe's own lines once, with the days that use it", async () => {
    await setPlanDay(
      H,
      WEEK,
      MONDAY,
      "dinner",
      { servings: 8, main: "soup", side: "salad", extras: ["crisp"] },
      db,
    );
    await setPlanDay(H, WEEK, "2026-09-01", "dinner", { servings: 8, side: "salad" }, db);

    const lines = await listPlanIngredients(H, WEEK, db);

    expect(lines.map((line) => [line.recipeId, line.name, line.dayCount])).toEqual([
      ["crisp", "oats", 1],
      ["crisp", "apples", 1],
      ["salad", "onion", 2],
      ["soup", "onion", 1],
    ]);
  });

  it("leaves out a recipe planned only in another week", async () => {
    await createPlan(H, "2026-W37", undefined, db);
    await setPlanDay(H, "2026-W37", "2026-09-07", "dinner", { servings: 8, main: "soup" }, db);

    await expect(listPlanIngredients(H, WEEK, db)).resolves.toEqual([]);
  });

  it("reports a missing plan rather than an empty list", async () => {
    await expect(listPlanIngredients(H, "2026-W40", db)).rejects.toBeInstanceOf(PlanNotFoundError);
  });
});

describe("deletePlanDay", () => {
  beforeEach(async () => {
    await createPlan(H, WEEK, undefined, db);
    await setPlanDay(H, WEEK, MONDAY, "dinner", { servings: 8, main: "fajitas", side: "pico" }, db);
  });

  it("removes the row rather than blanking it", async () => {
    await deletePlanDay(H, WEEK, MONDAY, "dinner", {}, db);

    const { days } = await getPlan(H, WEEK, db);

    expect(days).toEqual([]);
  });

  it("reports a day that was not planned", async () => {
    await expect(deletePlanDay(H, WEEK, "2026-09-01", "dinner", {}, db)).rejects.toBeInstanceOf(
      PlanDayNotFoundError,
    );
  });
});

describe("movePlanDay", () => {
  const TUESDAY = "2026-09-01";
  const plan = (date: string, recipeId: string, notes: string) =>
    setPlanDay(H, WEEK, date, "dinner", { servings: 6, main: recipeId, notes }, db);
  const record = (date: string, recipeId: string, notes?: string) =>
    recordMeal(H, { date, recipeId, title: recipeId, planId: WEEK, notes }, db);
  const history = async () =>
    (await listHistory(H, { withinDays: 3650 }, db)).map(({ id, planDate, notes }) => ({
      id,
      planDate,
      notes,
    }));

  beforeEach(async () => {
    await createPlan(H, WEEK, undefined, db);
    await setPlanDay(
      H,
      WEEK,
      MONDAY,
      "dinner",
      { servings: 6, status: "potluck", notes: "Grill", side: "pico", extras: ["brownies"] },
      db,
    );
  });

  it("carries the whole meal to a free day and leaves the old one unplanned", async () => {
    await movePlanDay(H, WEEK, MONDAY, TUESDAY, "dinner", db);

    const { days } = await getPlan(H, WEEK, db);

    expect(days).toHaveLength(1);
    expect(days[0]).toMatchObject({
      date: TUESDAY,
      servings: 6,
      status: "potluck",
      notes: "Grill",
      main: null,
      side: "pico",
      extras: ["brownies"],
    });
  });

  it("trades two planned days, re-dating their history with its notes", async () => {
    await plan(MONDAY, "fajitas", "Grill");
    await plan(TUESDAY, "cornbread", "Oven");
    await record(MONDAY, "fajitas", "Kids loved it");
    await record(TUESDAY, "cornbread");

    await movePlanDay(H, WEEK, MONDAY, TUESDAY, "dinner", db);

    expect((await getPlan(H, WEEK, db)).days).toMatchObject([
      { date: MONDAY, main: "cornbread", notes: "Oven" },
      { date: TUESDAY, main: "fajitas", notes: "Grill" },
    ]);
    expect(await history()).toEqual([
      { id: `${TUESDAY}-fajitas`, planDate: TUESDAY, notes: "Kids loved it" },
      { id: `${MONDAY}-cornbread`, planDate: MONDAY, notes: null },
    ]);
  });

  it("keeps both history entries when the two days share a dish", async () => {
    await plan(MONDAY, "fajitas", "Grill");
    await plan(TUESDAY, "fajitas", "Leftovers");
    await record(MONDAY, "fajitas", "From Monday");
    await record(TUESDAY, "fajitas", "From Tuesday");

    await movePlanDay(H, WEEK, MONDAY, TUESDAY, "dinner", db);

    expect(await history()).toEqual([
      { id: `${TUESDAY}-fajitas`, planDate: TUESDAY, notes: "From Monday" },
      { id: `${MONDAY}-fajitas`, planDate: MONDAY, notes: "From Tuesday" },
    ]);
  });

  it("leaves an entry kept from a cleared day as it was", async () => {
    await plan(TUESDAY, "fajitas", "Grill");
    await record(TUESDAY, "fajitas", "We ate it anyway");
    await deletePlanDay(H, WEEK, TUESDAY, "dinner", { keepHistory: true }, db);
    await plan(MONDAY, "fajitas", "Grill");
    await record(MONDAY, "fajitas", "Again");

    await movePlanDay(H, WEEK, MONDAY, TUESDAY, "dinner", db);

    expect(await history()).toEqual([
      { id: `${TUESDAY}-fajitas`, planDate: null, notes: "We ate it anyway" },
    ]);
  });

  it("refuses to move an unplanned day, or to move one out of its week", async () => {
    await expect(movePlanDay(H, WEEK, TUESDAY, MONDAY, "dinner", db)).rejects.toBeInstanceOf(
      PlanDayNotFoundError,
    );
    await expect(movePlanDay(H, WEEK, MONDAY, "2026-09-07", "dinner", db)).rejects.toBeInstanceOf(
      DateOutsidePlanError,
    );
  });
});

describe("deletePlan", () => {
  it("takes its days and their recipes with it", async () => {
    await createPlan(H, WEEK, undefined, db);
    await setPlanDay(H, WEEK, MONDAY, "dinner", { servings: 8, main: "fajitas" }, db);

    await deletePlan(H, WEEK, db);

    await expect(getPlan(H, WEEK, db)).rejects.toBeInstanceOf(PlanNotFoundError);
  });
});

describe("a recipe a plan still uses", () => {
  it("cannot be deleted, so a planned week is never silently emptied", async () => {
    await createPlan(H, WEEK, undefined, db);
    await setPlanDay(H, WEEK, MONDAY, "dinner", { servings: 8, main: "fajitas" }, db);

    await expect(deleteRecipe(H, "fajitas", db)).rejects.toThrow();

    expect((await getPlanDay(H, WEEK, MONDAY, "dinner", db)).main).toBe("fajitas");
  });

  it("can be deleted once the day no longer references it", async () => {
    await createPlan(H, WEEK, undefined, db);
    await setPlanDay(H, WEEK, MONDAY, "dinner", { servings: 8, main: "fajitas" }, db);
    await deletePlanDay(H, WEEK, MONDAY, "dinner", {}, db);

    await expect(deleteRecipe(H, "fajitas", db)).resolves.toBeUndefined();
  });
});

describe("updatePlan", () => {
  it("changes the budget target", async () => {
    await createPlan(H, WEEK, undefined, db);

    expect((await updatePlan(H, WEEK, 150, db)).budgetTarget).toBe("150.00");
  });

  it("reports a missing plan rather than creating one", async () => {
    await expect(updatePlan(H, WEEK, 150, db)).rejects.toBeInstanceOf(PlanNotFoundError);
  });
});

describe("upsertPlan", () => {
  it("creates the week with the configured default budget", async () => {
    const plan = await upsertPlan(H, WEEK, undefined, db);

    expect(plan.id).toBe(WEEK);
    expect(Number(plan.budgetTarget)).toBe(120);
  });

  it("leaves the stored budget alone when the caller names none", async () => {
    await upsertPlan(H, WEEK, 95, db);
    await upsertPlan(H, WEEK, undefined, db);

    expect(Number((await upsertPlan(H, WEEK, undefined, db)).budgetTarget)).toBe(95);
  });

  it("replaces the stored budget when the caller names one", async () => {
    await upsertPlan(H, WEEK, 95, db);

    expect(Number((await upsertPlan(H, WEEK, 140, db)).budgetTarget)).toBe(140);
  });

  it("leaves the stored budget alone when the caller passes null on an existing week", async () => {
    await upsertPlan(H, WEEK, 95, db);

    expect(Number((await upsertPlan(H, WEEK, null, db)).budgetTarget)).toBe(95);
  });

  it("falls back to the household default when the caller passes null on a new week", async () => {
    const plan = await upsertPlan(H, WEEK, null, db);

    expect(Number(plan.budgetTarget)).toBe(120);
  });

  it("rejects an id that is not an ISO week", async () => {
    await expect(upsertPlan(H, "not-a-week", undefined, db)).rejects.toThrow(InvalidPlanIdError);
  });
});

describe("currentOrLatestPlan", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("picks this week by the household's clock, not UTC's", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    // 9 pm Sunday in Chicago is Monday in UTC, a week later by ISO count.
    vi.setSystemTime(new Date("2026-11-30T03:00:00Z"));
    await createPlan(H, "2026-W48", 120, db);
    await createPlan(H, "2026-W49", 120, db);

    expect((await currentOrLatestPlan(H, db))?.id).toBe("2026-W48");

    await setConfigValue(H, "timezone", "UTC", db);

    expect((await currentOrLatestPlan(H, db))?.id).toBe("2026-W49");
  });
});
