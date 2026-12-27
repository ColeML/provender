import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createTestDb } from "@server/db/testing";
import type { Database } from "@server/db";
import { setConfigValue } from "@server/services/config";
import {
  createPlan,
  deletePlan,
  InvalidPlanIdError,
  PlanNotFoundError,
} from "@server/services/plans";

import {
  addItem,
  deleteItem,
  DuplicateItemError,
  estimatedTotal,
  getItem,
  listItems,
  ManualItemOnlyError,
  needItem,
  replaceItems,
  ShoppingItemNotFoundError,
  shoppingWeek,
  updateItem,
  type ShoppingItemInput,
} from "./shopping";

const H = "loewer";
const WEEK = "2026-W36";

let db: Database;
let close: () => Promise<void>;

const chicken: ShoppingItemInput = {
  name: "chicken breast",
  quantity: 3,
  unit: "lb",
  category: "meat",
  feedsRecipes: ["fajitas"],
  estCost: 12.5,
};

const peppers: ShoppingItemInput = {
  name: "bell peppers",
  quantity: 3,
  unit: "ea",
  category: "produce",
  estCost: 4,
};

beforeEach(async () => {
  ({ db, close } = await createTestDb());
  await setConfigValue(H, "default_budget", "120", db);
  await createPlan(H, WEEK, 120, db);
});

afterEach(async () => {
  await close();
});

describe("replaceItems", () => {
  it("writes the list", async () => {
    const items = await replaceItems(H, WEEK, [chicken, peppers], db);

    expect(items.map((item) => item.name).sort()).toEqual(["bell peppers", "chicken breast"]);
  });

  it("reads aisle by aisle, not in the order it was given", async () => {
    // The category enum is declared in the order the aisles are walked, so ordering by it gives a
    // list you can shop straight down. Produce comes before meat regardless of input order.
    const items = await replaceItems(H, WEEK, [chicken, peppers], db);

    expect(items.map((item) => item.category)).toEqual(["produce", "meat"]);
  });

  it("lowercases units, so one product cannot become two entries", async () => {
    await replaceItems(H, WEEK, [{ ...chicken, unit: "LB" }], db);

    expect((await listItems(H, WEEK, db))[0].unit).toBe("lb");
  });

  it("keeps a tick when the list is rebuilt", async () => {
    await replaceItems(H, WEEK, [chicken, peppers], db);
    const [item] = await listItems(H, WEEK, db);

    await updateItem(H, WEEK, item.id, { purchased: true }, ["purchased"], db);
    await replaceItems(H, WEEK, [chicken, peppers], db);

    expect((await getItem(H, WEEK, item.id, db)).purchased).toBe(true);
  });

  it("keeps haveAlready when the list is rebuilt", async () => {
    await replaceItems(H, WEEK, [chicken], db);
    const [item] = await listItems(H, WEEK, db);

    await updateItem(H, WEEK, item.id, { haveAlready: true }, ["haveAlready"], db);
    await replaceItems(H, WEEK, [chicken], db);

    expect((await getItem(H, WEEK, item.id, db)).haveAlready).toBe(true);
  });

  it("puts an item the household ran out of back to buy, even one already ticked", async () => {
    await replaceItems(H, WEEK, [{ ...chicken, haveAlready: true }], db);
    const [item] = await listItems(H, WEEK, db);

    await updateItem(H, WEEK, item.id, { purchased: true }, ["purchased"], db);
    await needItem(H, WEEK, item.id, db);

    expect(await getItem(H, WEEK, item.id, db)).toMatchObject({
      haveAlready: false,
      purchased: false,
    });
  });

  it("keeps the tick when another phone already put the item back and bought it", async () => {
    await replaceItems(H, WEEK, [{ ...chicken, haveAlready: true }], db);
    const [item] = await listItems(H, WEEK, db);

    await needItem(H, WEEK, item.id, db);
    await updateItem(H, WEEK, item.id, { purchased: true }, ["purchased"], db);
    await needItem(H, WEEK, item.id, db);

    expect((await getItem(H, WEEK, item.id, db)).purchased).toBe(true);
  });

  it("updates the quantity and cost of an item that is still called for", async () => {
    await replaceItems(H, WEEK, [chicken], db);
    await replaceItems(H, WEEK, [{ ...chicken, quantity: 5, estCost: 20 }], db);

    const [item] = await listItems(H, WEEK, db);

    expect(item.quantity).toBe("5");
    expect(item.estCost).toBe("20.00");
  });

  it("drops plan items the new list no longer calls for", async () => {
    await replaceItems(H, WEEK, [chicken, peppers], db);
    await replaceItems(H, WEEK, [chicken], db);

    expect((await listItems(H, WEEK, db)).map((item) => item.name)).toEqual(["chicken breast"]);
  });

  it("clears the plan items when given an empty list", async () => {
    await replaceItems(H, WEEK, [chicken], db);
    await replaceItems(H, WEEK, [], db);

    expect(await listItems(H, WEEK, db)).toEqual([]);
  });

  it("reports two items that resolve to the same row, rather than failing the whole write", async () => {
    await expect(
      replaceItems(
        H,
        WEEK,
        [
          { name: "chicken breast", quantity: 2, unit: "lb", category: "meat" },
          { name: "chicken breast", quantity: 1, unit: "LB", category: "meat" },
        ],
        db,
      ),
    ).rejects.toBeInstanceOf(DuplicateItemError);
  });

  it("reports a plan that does not exist", async () => {
    await expect(replaceItems(H, "2026-W37", [chicken], db)).rejects.toBeInstanceOf(
      PlanNotFoundError,
    );
  });
});

describe("an item added by hand", () => {
  const brownSugar: ShoppingItemInput = {
    name: "brown sugar",
    quantity: 1,
    unit: "bag",
    category: "pantry",
    estCost: 3,
  };

  beforeEach(async () => {
    await replaceItems(H, WEEK, [chicken], db);
    await addItem(H, WEEK, brownSugar, db);
  });

  it("is marked manual, and feeds no recipe", async () => {
    const item = await getItem(H, WEEK, "brown-sugar_bag", db);

    expect(item.source).toBe("manual");
    expect(item.feedsRecipes).toEqual([]);
  });

  it("survives a rebuild that knows nothing about it", async () => {
    await replaceItems(H, WEEK, [chicken, peppers], db);

    expect((await listItems(H, WEEK, db)).map((item) => item.name)).toContain("brown sugar");
  });

  it("survives a rebuild that clears every plan item", async () => {
    await replaceItems(H, WEEK, [], db);

    expect((await listItems(H, WEEK, db)).map((item) => item.name)).toEqual(["brown sugar"]);
  });

  it("keeps its tick across a rebuild", async () => {
    await updateItem(H, WEEK, "brown-sugar_bag", { purchased: true }, ["purchased"], db);
    await replaceItems(H, WEEK, [chicken, peppers], db);

    expect((await getItem(H, WEEK, "brown-sugar_bag", db)).purchased).toBe(true);
  });

  it("can be deleted", async () => {
    await deleteItem(H, WEEK, "brown-sugar_bag", db);

    await expect(getItem(H, WEEK, "brown-sugar_bag", db)).rejects.toBeInstanceOf(
      ShoppingItemNotFoundError,
    );
  });

  it("is adjusted rather than rejected when added twice", async () => {
    await addItem(H, WEEK, { ...brownSugar, quantity: 2 }, db);

    const items = await listItems(H, WEEK, db);

    expect(items.filter((item) => item.name === "brown sugar")).toHaveLength(1);
    expect((await getItem(H, WEEK, "brown-sugar_bag", db)).quantity).toBe("2");
  });
});

describe("an amount changed after a build", () => {
  const paprika: ShoppingItemInput = { name: "paprika", quantity: 1, category: "pantry" };

  beforeEach(async () => {
    await addItem(H, WEEK, paprika, db);
    await replaceItems(H, WEEK, [chicken, { ...paprika, feedsRecipes: ["fajitas"] }], db);
  });

  it.each([
    ["raised in place", () => updateItem(H, WEEK, "paprika", { quantity: 3 }, ["quantity"], db)],
    ["added again", () => addItem(H, WEEK, { ...paprika, quantity: 3 }, db)],
  ])("stops a hand-added row reading as the build's when %s", async (_name, change) => {
    await change();

    await expect(getItem(H, WEEK, "paprika", db)).resolves.toMatchObject({
      quantity: "3",
      feedsRecipes: [],
    });
  });

  it("keeps the recipes on a hand-added row that is only ticked, and on a plan row", async () => {
    await updateItem(H, WEEK, "paprika", { purchased: true }, ["purchased"], db);
    await updateItem(H, WEEK, "chicken-breast_lb", { quantity: 5 }, ["quantity"], db);

    await expect(getItem(H, WEEK, "paprika", db)).resolves.toMatchObject({
      feedsRecipes: ["fajitas"],
    });
    await expect(getItem(H, WEEK, "chicken-breast_lb", db)).resolves.toMatchObject({
      feedsRecipes: ["fajitas"],
    });
  });
});

describe("a week nobody has planned", () => {
  const UNPLANNED = "2026-W37";
  const paprika: ShoppingItemInput = { name: "paprika", category: "pantry" };

  it("keeps an item added ahead through planning and the first build, in that week only", async () => {
    await addItem(H, UNPLANNED, paprika, db);
    await createPlan(H, UNPLANNED, 120, db);

    const built = await replaceItems(H, UNPLANNED, [chicken], db);

    expect(built.map((item) => item.name).sort()).toEqual(["chicken breast", "paprika"]);
    await expect(listItems(H, WEEK, db)).resolves.toEqual([]);
  });

  it("refuses an id that is not an ISO week", async () => {
    await expect(addItem(H, "2026-W99", paprika, db)).rejects.toBeInstanceOf(InvalidPlanIdError);
  });

  it("keeps only the items added by hand when its plan is deleted", async () => {
    await createPlan(H, UNPLANNED, 120, db);
    await replaceItems(H, UNPLANNED, [peppers], db);
    await addItem(H, WEEK, paprika, db);
    // The build names a recipe on the hand-added row, which must not outlive the plan.
    await replaceItems(H, WEEK, [chicken, { ...paprika, feedsRecipes: ["fajitas"] }], db);

    await deletePlan(H, WEEK, db);

    await expect(listItems(H, WEEK, db)).resolves.toMatchObject([
      { name: "paprika", feedsRecipes: [] },
    ]);
    await expect(listItems(H, UNPLANNED, db)).resolves.toMatchObject([{ name: "bell peppers" }]);
  });
});

describe("shoppingWeek", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    // Tuesday of W37, the week after the one planned above.
    vi.setSystemTime(new Date("2026-09-08T17:00:00Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("falls back to the latest plan while this week has neither a plan nor items", async () => {
    await expect(shoppingWeek(H, db)).resolves.toMatchObject({
      planId: WEEK,
      plan: { id: WEEK },
    });
  });

  it("opens on this week once it has items, though it is not planned", async () => {
    await addItem(H, "2026-W37", { name: "paprika", category: "pantry" }, db);

    await expect(shoppingWeek(H, db)).resolves.toEqual({ planId: "2026-W37", plan: undefined });
  });

  it("names this week for a household that has planned nothing", async () => {
    await deletePlan(H, WEEK, db);

    await expect(shoppingWeek(H, db)).resolves.toEqual({ planId: "2026-W37", plan: undefined });
  });
});

describe("adding something the plan already covers", () => {
  /** What the /shop form sends: a name, an amount, an aisle. No cost, no recipes. */
  const byHand: ShoppingItemInput = {
    name: "chicken breast",
    quantity: 5,
    unit: "lb",
    category: "meat",
  };

  beforeEach(async () => {
    await replaceItems(H, WEEK, [chicken], db);
  });

  it("adjusts the row the plan owns, and leaves it the plan's", async () => {
    await addItem(H, WEEK, byHand, db);

    const item = await getItem(H, WEEK, "chicken-breast_lb", db);

    expect(item.quantity).toBe("5");
    // Taking ownership would orphan it: only `plan` rows are deleted on a rebuild, so a row
    // flipped to manual outlives the recipe that called for it and can never be removed.
    expect(item.source).toBe("plan");
  });

  it("is still the plan's to remove, not the shopper's", async () => {
    await addItem(H, WEEK, byHand, db);

    await expect(deleteItem(H, WEEK, "chicken-breast_lb", db)).rejects.toBeInstanceOf(
      ManualItemOnlyError,
    );
  });

  it("leaves it out of the week once no recipe calls for it", async () => {
    await addItem(H, WEEK, byHand, db);
    await replaceItems(H, WEEK, [], db);

    await expect(listItems(H, WEEK, db)).resolves.toEqual([]);
  });

  it("keeps the estimate when the caller priced nothing", async () => {
    await addItem(H, WEEK, byHand, db);

    // A null cost landing here would quietly drop the item out of the budget footer.
    expect((await getItem(H, WEEK, "chicken-breast_lb", db)).estCost).toBe("12.50");
  });

  it("takes a new estimate from a caller who has one", async () => {
    await addItem(H, WEEK, { ...byHand, estCost: 11 }, db);

    expect((await getItem(H, WEEK, "chicken-breast_lb", db)).estCost).toBe("11.00");
  });
});

describe("deleting a plan item", () => {
  it("is refused, because a rebuild would bring it back", async () => {
    await replaceItems(H, WEEK, [chicken], db);
    const [item] = await listItems(H, WEEK, db);

    await expect(deleteItem(H, WEEK, item.id, db)).rejects.toBeInstanceOf(ManualItemOnlyError);
  });
});

describe("updateItem", () => {
  it("toggles purchased without touching anything else", async () => {
    await replaceItems(H, WEEK, [chicken], db);
    const [before] = await listItems(H, WEEK, db);

    await updateItem(H, WEEK, before.id, { purchased: true }, ["purchased"], db);

    const after = await getItem(H, WEEK, before.id, db);

    expect(after.purchased).toBe(true);
    expect(after.haveAlready).toBe(before.haveAlready);
    expect(after.quantity).toBe(before.quantity);
  });

  it("reports an item that is not on the list", async () => {
    await expect(
      updateItem(H, WEEK, "nope", { purchased: true }, ["purchased"], db),
    ).rejects.toBeInstanceOf(ShoppingItemNotFoundError);
  });
});

describe("estimatedTotal", () => {
  it("ignores what the shopper already has", async () => {
    await replaceItems(H, WEEK, [chicken, peppers], db);
    const [first] = await listItems(H, WEEK, db);

    await updateItem(H, WEEK, first.id, { haveAlready: true }, ["haveAlready"], db);

    expect(estimatedTotal(await listItems(H, WEEK, db))).toBeCloseTo(12.5);
  });
});
