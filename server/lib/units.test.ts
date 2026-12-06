import { describe, expect, it } from "vitest";

import {
  convert,
  IncompatibleUnitsError,
  isKnownUnit,
  scaleFactor,
  scaleQuantity,
  snapToKitchenUnit,
  UnknownUnitError,
} from "./units";

/**
 * The cases in this file are ported from v1's `tests/test_scale.py`, on the
 * `legacy/python-cli` branch.
 *
 * The fraction snapping was a deliberate fix there (f8a20b4), and the tolerance is tight enough
 * that the conversion factors have to agree — so these are the regression tests that prove the
 * local table matches what `pint` produced, not merely that it is self-consistent.
 */
describe("convert", () => {
  it("matches pint on a cup in millilitres", () => {
    expect(convert(1, "cup", "ml")).toBeCloseTo(236.588, 2);
  });

  it("treats the volume ladder as exact ratios", () => {
    // A cup is 16 tbsp and 48 tsp by definition, which is what makes the snapping predictable.
    expect(convert(1, "cup", "tbsp")).toBeCloseTo(16, 9);
    expect(convert(1, "cup", "tsp")).toBeCloseTo(48, 9);
    expect(convert(1, "tbsp", "tsp")).toBeCloseTo(3, 9);
  });

  it.each([
    [1, "lb", "oz", 16],
    [1, "kg", "g", 1000],
    [1, "oz", "g", 28.3495],
    [1, "lb", "g", 453.592],
  ])("converts %i %s to %s", (quantity, from, to, expected) => {
    expect(convert(quantity, from, to)).toBeCloseTo(expected, 3);
  });

  it("refuses volume to mass, which needs a density it does not know", () => {
    expect(() => convert(1, "cup", "gram")).toThrowError(IncompatibleUnitsError);
  });

  it.each(["clove", "pinch", ""])("refuses %p as a unit", (unit) => {
    expect(() => convert(1, unit, "ml")).toThrowError(UnknownUnitError);
  });
});

describe("isKnownUnit", () => {
  it.each(["cup", "CUP", " tbsp ", "lb", "grams"])("knows %p", (unit) => {
    expect(isKnownUnit(unit)).toBe(true);
  });

  it.each(["clove", "ea", "head", "bunch"])("does not know %p, which is a count", (unit) => {
    expect(isKnownUnit(unit)).toBe(false);
  });
});

describe("snapToKitchenUnit", () => {
  it("steps down to a unit where the amount is measurable", () => {
    // 1/3 cup scaled by 4/3 is 4/9 cup, or 7.111 tbsp: no measuring cup holds it, and 7 tbsp is
    // under 2% off.
    expect(snapToKitchenUnit(4 / 9, "cup")).toEqual({ quantity: 7, unit: "tbsp" });
  });

  it("turns an eighth of a cup, which no measuring cup holds, into tablespoons", () => {
    expect(snapToKitchenUnit(0.125, "cup")).toEqual({ quantity: 2, unit: "tbsp" });
  });

  it.each([
    [0.375, "cup", 6, "tbsp"],
    [0.625, "cup", 10, "tbsp"],
    [0.875, "cup", 14, "tbsp"],
    [1.5, "tsp", 1.5, "tsp"],
    [3, "tsp", 1, "tbsp"],
    [4.5, "tsp", 1.5, "tbsp"],
    [12, "tsp", 0.25, "cup"],
    [4, "tbsp", 0.25, "cup"],
    [16, "tbsp", 1, "cup"],
    [0.125, "tsp", 0.125, "tsp"],
    [2.5, "tbsp", 2.5, "tbsp"],
  ])("measures %p %s as %p %s", (quantity, unit, expectedQuantity, expectedUnit) => {
    expect(snapToKitchenUnit(quantity, unit)).toEqual({
      quantity: expectedQuantity,
      unit: expectedUnit,
    });
  });

  it("rounds an amount nothing measures exactly in the largest unit that stays close", () => {
    // 2.6 cups is 41.6 tbsp and 124.8 tsp, none of them measurable; 2⅔ cups is under 3% over.
    expect(snapToKitchenUnit(2.6, "cup")).toEqual({ quantity: 2.6667, unit: "cup" });
  });

  it.each([
    [1.1, 1],
    [1.15, 1.25],
    [3.05, 3],
  ])("keeps %p cups, which no cup measures, in cups as %p", (quantity, expected) => {
    expect(snapToKitchenUnit(quantity, "cup")).toEqual({ quantity: expected, unit: "cup" });
  });

  it("does not count ¼ cup or more out in teaspoons", () => {
    // 0.27 cup is 4.32 tbsp and 12.96 tsp. 13 tsp would be closer, but nobody spoons that out.
    expect(snapToKitchenUnit(0.27, "cup")).toEqual({ quantity: 4.5, unit: "tbsp" });
  });

  it("never goes below the smallest measuring spoon", () => {
    expect(snapToKitchenUnit(1 / 16, "tsp")).toEqual({ quantity: 0.125, unit: "tsp" });
  });

  it("leaves zero in its own unit", () => {
    expect(snapToKitchenUnit(0, "cup")).toEqual({ quantity: 0, unit: "cup" });
  });

  it("leaves a cup amount that is already clean", () => {
    expect(snapToKitchenUnit(3.75, "cup")).toEqual({ quantity: 3.75, unit: "cup" });
  });

  it("drops a negligible fraction rather than inventing an eighth", () => {
    expect(snapToKitchenUnit(2.005, "cup")).toEqual({ quantity: 2, unit: "cup" });
  });

  it("snaps in place for a unit that is not on the ladder", () => {
    expect(snapToKitchenUnit(1.51, "lb")).toEqual({ quantity: 1.5, unit: "lb" });
    expect(snapToKitchenUnit(2, "lb")).toEqual({ quantity: 2, unit: "lb" });
    expect(snapToKitchenUnit(1.005, "lb")).toEqual({ quantity: 1, unit: "lb" });
  });

  it("normalises the unit's casing", () => {
    expect(snapToKitchenUnit(2, "CUP").unit).toBe("cup");
  });

  it.each([
    [0.5, "cup", 0.5, "cup"],
    [0.333, "cup", 1 / 3, "cup"],
    [0.75, "cup", 0.75, "cup"],
  ])("keeps %p %s measurable", (quantity, unit, expectedQuantity, expectedUnit) => {
    const snapped = snapToKitchenUnit(quantity, unit);

    expect(snapped.unit).toBe(expectedUnit);
    expect(snapped.quantity).toBeCloseTo(expectedQuantity, 3);
  });
});

describe("scaleFactor", () => {
  it.each([
    [2, 4, 2],
    [6, 8, 4 / 3],
    [4, 4, 1],
  ])("scales %i servings to %i", (base, target, expected) => {
    expect(scaleFactor(base, target)).toBeCloseTo(expected, 6);
  });

  it.each([null, undefined, 0, -1])(
    "returns 1 for a base of %p, so the caller can surface the ambiguity",
    (base) => {
      expect(scaleFactor(base, 4)).toBe(1);
    },
  );
});

describe("scaleQuantity", () => {
  it("snaps a spelled-out volume as it snaps the short unit", () => {
    expect(scaleQuantity(1 / 3, "cups", 4 / 3, "linear")).toEqual(
      scaleQuantity(1 / 3, "cup", 4 / 3, "linear"),
    );
    expect(scaleQuantity(1 / 3, "cups", 4 / 3, "linear")).toEqual({
      quantity: 7,
      unit: "tbsp",
    });
    // 2⅔ tbsp has no spoon, but it is exactly 8 tsp.
    expect(scaleQuantity(2, "Tablespoons", 4 / 3, "linear")).toEqual({
      quantity: 8,
      unit: "tsp",
    });
  });

  it("leaves an amount unscaled at a factor of 1", () => {
    expect(scaleQuantity(3, "tsp", 1, "linear")).toEqual({ quantity: 3, unit: "tsp" });
    expect(scaleQuantity(0.625, "Cups", 1, "seasoning")).toEqual({ quantity: 0.625, unit: "cup" });
    expect(scaleQuantity(3, "clove", 1, "whole")).toEqual({ quantity: 3, unit: "clove" });
    expect(scaleQuantity(0.333, "cup", 1, "linear")).toEqual({ quantity: 0.3333, unit: "cup" });
  });

  it("halves a quarter cup into tablespoons", () => {
    expect(scaleQuantity(0.25, "cup", 0.5, "linear")).toEqual({ quantity: 2, unit: "tbsp" });
  });

  it("scales a third stored as a decimal as it scales the exact third", () => {
    expect(scaleQuantity(0.333, "cup", 4 / 3, "linear")).toEqual(
      scaleQuantity(1 / 3, "cup", 4 / 3, "linear"),
    );
    expect(scaleQuantity(0.33, "cup", 4 / 3, "linear")).toEqual(
      scaleQuantity(1 / 3, "cup", 4 / 3, "linear"),
    );
    expect(scaleQuantity(0.67, "cup", 2 / 3, "linear")).toEqual(
      scaleQuantity(2 / 3, "cup", 2 / 3, "linear"),
    );
  });

  it("snaps a unit written with a trailing period", () => {
    expect(scaleQuantity(2, "tbsp.", 4 / 3, "linear")).toEqual(
      scaleQuantity(2, "tbsp", 4 / 3, "linear"),
    );
  });

  it("scales a mass or a count linearly, keeping its unit", () => {
    expect(scaleQuantity(1.5, "lb", 4 / 3, "linear")).toEqual({ quantity: 2, unit: "lb" });
    expect(scaleQuantity(3, null, 4 / 3, "linear")).toEqual({ quantity: 4, unit: null });
  });

  it("scales a seasoning by the factor to the 0.6 when scaling up", () => {
    expect(scaleQuantity(1, null, 2, "seasoning")).toEqual({ quantity: 1.516, unit: null });
    expect(scaleQuantity(1, "tsp", 2, "seasoning")).toEqual({ quantity: 1.5, unit: "tsp" });
  });

  it("scales leavening by the factor to the 0.8 when scaling up", () => {
    expect(scaleQuantity(1, null, 2, "leavening")).toEqual({ quantity: 1.741, unit: null });
    expect(scaleQuantity(1, "tsp", 2, "leavening")).toEqual({ quantity: 1.75, unit: "tsp" });
  });

  it("rounds a whole item to the nearest whole number when scaling up, halves rounding up", () => {
    expect(scaleQuantity(2, null, 1.3, "whole")).toEqual({ quantity: 3, unit: null });
    expect(scaleQuantity(3, "can", 1.5, "whole")).toEqual({ quantity: 5, unit: "can" });
    expect(scaleQuantity(1, "clove", 1.2, "whole")).toEqual({ quantity: 1, unit: "clove" });
  });

  it("never rounds a whole item below 1", () => {
    expect(scaleQuantity(0.25, null, 1.5, "whole")).toEqual({ quantity: 1, unit: null });
  });

  it("leaves a whole item stored at 0 at 0", () => {
    expect(scaleQuantity(0, null, 2, "whole")).toEqual({ quantity: 0, unit: null });
  });

  it("scales every kind linearly when scaling down", () => {
    for (const kind of ["seasoning", "leavening", "whole"] as const) {
      expect(scaleQuantity(3, null, 0.5, kind)).toEqual(scaleQuantity(3, null, 0.5, "linear"));
      expect(scaleQuantity(1, "tsp", 0.5, kind)).toEqual(scaleQuantity(1, "tsp", 0.5, "linear"));
    }
  });
});
