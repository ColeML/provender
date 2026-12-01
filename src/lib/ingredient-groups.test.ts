import { describe, expect, it } from "vitest";

import { groupLabel, groupRuns } from "./ingredient-groups";

const item = (name: string, group: string | null) => ({ name, group });

describe("groupRuns", () => {
  it("returns one ungrouped run for a recipe with no groups", () => {
    const items = [item("chicken", null), item("salt", null)];

    expect(groupRuns(items)).toEqual([{ group: null, start: 0, items }]);
  });

  it("splits the list into consecutive runs in stored order", () => {
    const items = [
      item("cod", null),
      item("flour", null),
      item("cabbage", "slaw"),
      item("mayo", "slaw"),
      item("lime", "sauce"),
    ];

    expect(groupRuns(items)).toEqual([
      { group: null, start: 0, items: [items[0], items[1]] },
      { group: "slaw", start: 2, items: [items[2], items[3]] },
      { group: "sauce", start: 4, items: [items[4]] },
    ]);
  });

  it("starts with a group when nothing is ungrouped", () => {
    const items = [item("cabbage", "slaw"), item("lime", "sauce")];

    expect(groupRuns(items).map((run) => run.group)).toEqual(["slaw", "sauce"]);
  });

  it("returns no runs for no ingredients", () => {
    expect(groupRuns([])).toEqual([]);
  });
});

describe("groupLabel", () => {
  it("title-cases a stored label, leaving short joining words lowercase", () => {
    expect(groupLabel("for the slaw")).toBe("For the Slaw");
    expect(groupLabel("salt and pepper rub")).toBe("Salt and Pepper Rub");
  });

  it("capitalizes a short word when it comes first", () => {
    expect(groupLabel("the sauce")).toBe("The Sauce");
  });

  it("capitalizes a one-word label", () => {
    expect(groupLabel("sauce")).toBe("Sauce");
  });
});
