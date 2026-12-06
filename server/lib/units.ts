/**
 * Kitchen unit conversion.
 *
 * A local table rather than a library. v1 used `pint`, whose dimensional analysis covers all of
 * physics; what this needs is about twenty constants for volume and mass. A table keeps the
 * factors visible and testable, and adds no dependency for the sake of arithmetic.
 *
 * Volumes are US customary, matching v1 — a "cup" is 236.5882365 ml, not the 240 ml legal cup.
 */

/** Millilitres per unit. The ladder ratios are exact by definition: a cup is 16 tbsp, or 48 tsp. */
const VOLUME_ML: Record<string, number> = {
  ml: 1,
  milliliter: 1,
  millilitre: 1,
  l: 1000,
  liter: 1000,
  litre: 1000,
  tsp: 4.92892159375,
  teaspoon: 4.92892159375,
  tbsp: 14.78676478125,
  tablespoon: 14.78676478125,
  "fl oz": 29.5735295625,
  cup: 236.5882365,
  pint: 473.176473,
  pt: 473.176473,
  quart: 946.352946,
  qt: 946.352946,
  gallon: 3785.411784,
  gal: 3785.411784,
};

/** Grams per unit. */
const MASS_G: Record<string, number> = {
  g: 1,
  gram: 1,
  grams: 1,
  kg: 1000,
  kilogram: 1000,
  oz: 28.349523125,
  ounce: 28.349523125,
  lb: 453.59237,
  lbs: 453.59237,
  pound: 453.59237,
};

export class UnknownUnitError extends Error {
  constructor(readonly unit: string) {
    super(`${unit} is not a unit this converts`);
  }
}

export class IncompatibleUnitsError extends Error {
  constructor(
    readonly from: string,
    readonly to: string,
  ) {
    super(`Cannot convert ${from} to ${to} — one measures volume and the other mass`);
  }
}

function normalize(unit: string) {
  return unit.trim().toLowerCase();
}

/** Which table a unit belongs to, or undefined if it is not one this knows. */
function dimension(unit: string) {
  const key = normalize(unit);

  if (key in VOLUME_ML) {
    return { table: VOLUME_ML, name: "volume" as const };
  }

  if (key in MASS_G) {
    return { table: MASS_G, name: "mass" as const };
  }

  return undefined;
}

export function isKnownUnit(unit: string) {
  return dimension(unit) !== undefined;
}

export function convert(quantity: number, from: string, to: string): number {
  const source = dimension(from);
  const target = dimension(to);

  if (!source) {
    throw new UnknownUnitError(from);
  }

  if (!target) {
    throw new UnknownUnitError(to);
  }

  if (source.name !== target.name) {
    // A cup of flour and a gram of flour are only relatable through a density this does not know.
    throw new IncompatibleUnitsError(from, to);
  }

  return (quantity * source.table[normalize(from)]) / target.table[normalize(to)];
}

/** US volume units, largest to smallest, that scaling moves between to find a measurable amount. */
export const VOLUME_LADDER = ["cup", "tbsp", "tsp"] as const;

type LadderUnit = (typeof VOLUME_LADDER)[number];

/**
 * What a standard set of measuring cups and spoons can hold, per unit: the fractions on top of a
 * whole number, and the least it can measure.
 *
 * No cup measures an eighth, so ⅛ cup is 2 tbsp. Half a tablespoon is a common spoon, but any
 * less is teaspoons, and below ⅛ tsp there is no spoon at all. `below` is where a spoon stops
 * making sense: a cup or more is never counted out in tablespoons, nor ¼ cup or more in teaspoons.
 */
const MEASURABLE: Record<
  LadderUnit,
  { fractions: readonly number[]; least: number; below?: number }
> = {
  cup: { fractions: [0, 0.25, 1 / 3, 0.5, 2 / 3, 0.75], least: 0.25 },
  tbsp: { fractions: [0, 0.5], least: 1, below: 16 },
  tsp: { fractions: [0, 0.125, 0.25, 0.5, 0.75], least: 0.125, below: 12 },
};

/** How far, in the unit itself, an amount may sit from a measurable one and still count as it. */
const EXACT_TOLERANCE = 0.02;

/** How far off, relative to the amount, rounding may go when nothing measures it exactly. */
const ROUNDING_TOLERANCE = 0.05;

/**
 * The fractions a kitchen can measure in a unit off the ladder: eighths, plus thirds. Only for
 * `snapToKitchenUnit`'s callers that pass such a unit; scaling keeps those amounts as computed.
 */
const KITCHEN_FRACTIONS = [0.125, 0.25, 1 / 3, 0.375, 0.5, 0.625, 2 / 3, 0.75, 0.875, 1] as const;

function nearestOf(fraction: number, fractions: readonly number[]) {
  return fractions.reduce((best, candidate) =>
    Math.abs(fraction - candidate) < Math.abs(fraction - best) ? candidate : best,
  );
}

function isVolumeLadderUnit(unit: string): unit is LadderUnit {
  return (VOLUME_LADDER as readonly string[]).includes(normalize(unit));
}

/** The measurable amount in `unit` nearest to `quantity`, never under the unit's least. */
function nearestMeasurable(quantity: number, unit: LadderUnit) {
  const { fractions, least } = MEASURABLE[unit];
  const whole = Math.floor(quantity);
  // The next whole number up is a candidate too: 1.9 tbsp is nearer 2 than 1½.
  const nearest = whole + nearestOf(quantity - whole, [...fractions, 1]);

  return Math.max(nearest, least);
}

/**
 * Round a scaled volume to what a set of measuring cups and spoons can hold.
 *
 * Looks across cup, tbsp and tsp, largest first, for a unit that measures the amount exactly, so
 * `¼ cup` halved is `2 tbsp` and `12 tsp` is `¼ cup`. Failing that, it takes the largest unit
 * whose nearest measurable amount is within 5%, so `4/9 cup` is `7 tbsp`; failing that, the
 * nearest amount in the smallest unit that suits its size, so `1.1 cup` is `1 cup`. Raw
 * arithmetic would otherwise give quantities like `0.444 cup`.
 *
 * A unit off the ladder snaps in place to the nearest eighth or third.
 */
export function snapToKitchenUnit(
  quantity: number,
  unit: string,
): { quantity: number; unit: string } {
  const normalized = normalize(unit);

  if (!isVolumeLadderUnit(normalized)) {
    const whole = Math.floor(quantity);

    return {
      quantity: Number((whole + nearestOf(quantity - whole, [0, ...KITCHEN_FRACTIONS])).toFixed(4)),
      unit: normalized,
    };
  }

  if (quantity <= 0) {
    return { quantity: 0, unit: normalized };
  }

  const candidates = VOLUME_LADDER.map((candidateUnit) => {
    const amount = convert(quantity, normalized, candidateUnit);
    const measurable = nearestMeasurable(amount, candidateUnit);

    return { amount, measurable, unit: candidateUnit };
  }).filter(({ measurable, unit: candidateUnit }) => {
    const { below } = MEASURABLE[candidateUnit];

    return below === undefined || measurable < below;
  });

  const chosen =
    candidates.find(({ amount, measurable }) => Math.abs(amount - measurable) < EXACT_TOLERANCE) ??
    candidates.find(
      ({ amount, measurable }) => Math.abs(amount - measurable) / amount < ROUNDING_TOLERANCE,
    ) ??
    candidates[candidates.length - 1];

  return { quantity: Number(chosen.measurable.toFixed(4)), unit: chosen.unit };
}

// Without these, "2 tablespoons" would scale linearly beside a "2 tbsp" that snaps.
const LADDER_SPELLINGS: Record<string, LadderUnit> = {
  cups: "cup",
  tablespoon: "tbsp",
  tablespoons: "tbsp",
  tbsps: "tbsp",
  teaspoon: "tsp",
  teaspoons: "tsp",
  tsps: "tsp",
};

/**
 * A stored third as the exact third it stands for.
 *
 * JSON has no 1/3, so `1/3 cup` is stored as `0.333` or `0.33`. Scaled as written it misses the
 * snapping tolerance and lands on a different unit than the exact `{1/3 cup}` in a step.
 */
function exactThirds(quantity: number) {
  const whole = Math.floor(quantity);

  for (const third of [1 / 3, 2 / 3]) {
    if (Math.abs(quantity - whole - third) < 0.01) {
      return whole + third;
    }
  }

  return quantity;
}

export const SCALING_KINDS = ["linear", "seasoning", "leavening", "whole"] as const;

export type ScalingKind = (typeof SCALING_KINDS)[number];

/** Kitchen rules of thumb, not measured values: doubling a recipe gets 1.5x the cayenne. */
const SCALING_EXPONENT: Record<ScalingKind, number> = {
  linear: 1,
  seasoning: 0.6,
  leavening: 0.8,
  whole: 1,
};

// Below a factor of 1 every kind is linear, so a half batch is never over-seasoned.
function curved(quantity: number, factor: number, scaling: ScalingKind) {
  if (factor <= 1) {
    return quantity * factor;
  }

  const raw = quantity * factor ** SCALING_EXPONENT[scaling];

  return scaling === "whole" && quantity > 0 ? Math.max(Math.round(raw), 1) : raw;
}

/**
 * One amount at a scale factor, on its kind's curve: cup, tbsp and tsp then snap to a measurable
 * fraction, which may change the unit, and anything else is kept as computed.
 */
export function scaleQuantity(
  quantity: number,
  unit: string | null,
  factor: number,
  scaling: ScalingKind,
): { quantity: number; unit: string | null } {
  const key = unit === null ? null : normalize(unit).replace(/\.$/, "");
  const ladderUnit = key === null ? null : (LADDER_SPELLINGS[key] ?? key);
  const onLadder = ladderUnit !== null && isVolumeLadderUnit(ladderUnit);

  // Nothing was scaled, so the amount stays as the recipe states it: snapping would turn a stored
  // 3 tsp into 1 tbsp. Only the spelling is normalised, as at any other factor.
  if (factor === 1) {
    return onLadder
      ? { quantity: Number(exactThirds(quantity).toFixed(4)), unit: ladderUnit }
      : { quantity: Number(quantity.toFixed(3)), unit };
  }

  const raw = curved(exactThirds(quantity), factor, scaling);

  // A count like "3 cloves" has no fraction worth cleaning up, and snapping a mass would round
  // away a real difference.
  if (!onLadder) {
    return { quantity: Number(raw.toFixed(3)), unit };
  }

  return snapToKitchenUnit(raw, ladderUnit);
}

/**
 * The multiplier from one serving count to another.
 *
 * Unknown base servings give 1, so the caller can surface the ambiguity rather than silently
 * mis-scaling a recipe by an invented factor.
 */
export function scaleFactor(baseServings: number | null | undefined, targetServings: number) {
  if (!baseServings || baseServings <= 0) {
    return 1;
  }

  return targetServings / baseServings;
}
