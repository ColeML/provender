import { describe, expect, it } from "vitest";

import { formatStep, malformedQuantity, parseStep } from "./step-quantities";

describe("parseStep", () => {
  it("returns a step with no marked amounts as its text alone", () => {
    expect(parseStep("Bake at 375F for 20 minutes.")).toEqual(["Bake at 375F for 20 minutes."]);
  });

  it("splits out a marked amount and its unit", () => {
    expect(parseStep("Whisk {1/3 cup} mayonnaise with the honey.")).toEqual([
      "Whisk ",
      { quantity: 1 / 3, unit: "cup" },
      " mayonnaise with the honey.",
    ]);
  });

  it("reads whole, decimal, fractional and mixed amounts", () => {
    expect(parseStep("{8}{1.5 lb}{3/4 tsp}{1 1/2 cups}")).toEqual([
      { quantity: 8, unit: null },
      { quantity: 1.5, unit: "lb" },
      { quantity: 0.75, unit: "tsp" },
      { quantity: 1.5, unit: "cups" },
    ]);
  });

  it("lowercases the unit, as an ingredient's unit is", () => {
    expect(parseStep("Add {3 Tbsp} oil.")).toContainEqual({ quantity: 3, unit: "tbsp" });
  });

  it("leaves a brace that is not an amount as text", () => {
    expect(parseStep("Season {to taste}.")).toEqual(["Season {to taste}."]);
  });

  it("returns the ingredient a brace links to, apart from the amount", () => {
    expect(parseStep("Stir in {1 1/2 tsp | Ground Cumin}.")).toEqual([
      "Stir in ",
      { quantity: 1.5, unit: "tsp", ingredient: "Ground Cumin" },
      ".",
    ]);
  });

  it("returns no ingredient for a brace with no link", () => {
    const [, amount] = parseStep("Whisk {1/3 cup} mayonnaise.");

    expect(amount).not.toHaveProperty("ingredient");
  });
});

describe("formatStep", () => {
  it.each([
    "Fill all {8|flour tortillas} tortillas.",
    "Season {to taste}, then add {1.5 cup} stock.",
    "Drain {0.5 15 oz can|beans} beans.",
  ])("writes back the step it was parsed from: %s", (step) => {
    expect(formatStep(parseStep(step))).toBe(step);
  });

  it("keeps a whole amount apart from a unit that starts with a number", () => {
    const beans = { quantity: 3, unit: "14 oz cans", ingredient: "beans" };

    expect(parseStep(formatStep([beans]))).toEqual([beans]);
  });

  it("writes an amount that rounded to nothing as one a recipe write accepts", () => {
    expect(malformedQuantity(formatStep([{ quantity: 0, unit: "oz" }]))).toBeNull();
  });
});

describe("malformedQuantity", () => {
  it("accepts a step with well-formed amounts or none", () => {
    expect(malformedQuantity("Add {3 tbsp} oil, then {1 1/2 cups} stock.")).toBeNull();
    expect(malformedQuantity("Bake 20 minutes.")).toBeNull();
  });

  it("names a brace that holds no amount", () => {
    expect(malformedQuantity("Season {to taste}.")).toBe("{to taste}");
  });

  it("names a zero amount or a zero denominator", () => {
    expect(malformedQuantity("Add {0 cup} water.")).toBe("{0 cup}");
    expect(malformedQuantity("Add {1/0 cup} water.")).toBe("{1/0 cup}");
  });

  it("accepts a linked amount", () => {
    expect(malformedQuantity("Add {3 tbsp|olive oil}.")).toBeNull();
  });

  it("names a brace whose link is empty or whose amount is not one", () => {
    expect(malformedQuantity("Add {3 tbsp| } oil.")).toBe("{3 tbsp| }");
    expect(malformedQuantity("Season {to taste|salt}.")).toBe("{to taste|salt}");
  });

  it("names an unbalanced brace", () => {
    expect(malformedQuantity("Add {3 tbsp oil.")).toBe("{3 tbsp oil.");
    expect(malformedQuantity("Add 3 tbsp} oil.")).toBe("}");
  });
});
