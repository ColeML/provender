/**
 * Amounts in a recipe step that follow the serving count.
 *
 * The agent marks them in braces when it adds a recipe — `Whisk {1/3 cup} mayonnaise` — because
 * which numbers scale is judgment: a step's oven temperature, time, pan size and per-piece portion
 * stay put, and a pattern over free text cannot tell them from an ingredient amount.
 *
 * A brace may name its ingredient after a `|`, as in `{1 tsp|cumin}`, so the amount scales on that
 * ingredient's curve rather than linearly.
 */

export type StepPart = string | { quantity: number; unit: string | null; ingredient?: string };

const MARKED = /\{([^{}]*)\}/g;

// Mixed number, fraction, or whole or decimal number, then an optional unit.
const AMOUNT = /^(?:(\d+) )?(?:(\d+)\/(\d+)|(\d+(?:\.\d+)?))(?:\s+(\S.*))?$/;

function parseAmount(inner: string) {
  const [amount, ...link] = inner.split("|");
  const ingredient = link.join("|").trim();

  if (link.length > 0 && ingredient === "") {
    return null;
  }

  const match = AMOUNT.exec(amount.trim());

  if (!match) {
    return null;
  }

  const [, whole, numerator, denominator, plain, unit] = match;

  // "1 8" is not a mixed number, so a leading whole number needs a fraction after it.
  if (whole !== undefined && plain !== undefined) {
    return null;
  }

  const quantity =
    plain === undefined
      ? Number(whole ?? 0) + Number(numerator) / Number(denominator)
      : Number(plain);

  if (!Number.isFinite(quantity) || quantity <= 0) {
    return null;
  }

  return {
    quantity,
    unit: unit?.toLowerCase() ?? null,
    ...(link.length > 0 && { ingredient }),
  };
}

/** A step as its text and marked amounts. A brace that holds no amount stays in the text. */
export function parseStep(step: string): StepPart[] {
  const parts: StepPart[] = [];
  let text = "";
  let last = 0;

  for (const match of step.matchAll(MARKED)) {
    const amount = parseAmount(match[1]);

    text += step.slice(last, match.index);
    last = match.index + match[0].length;

    if (amount === null) {
      text += match[0];
      continue;
    }

    if (text !== "") {
      parts.push(text);
    }

    parts.push(amount);
    text = "";
  }

  text += step.slice(last);

  if (text !== "") {
    parts.push(text);
  }

  return parts;
}

/** The inverse of `parseStep`: the parts as a step a recipe write accepts. */
export function formatStep(parts: readonly StepPart[]): string {
  return parts
    .map((part) => {
      if (typeof part === "string") {
        return part;
      }

      const { quantity, unit, ingredient } = part;
      // `scaleQuantity` rounds to three places, and a brace may not hold 0.
      const positive = Math.max(quantity, 0.001);
      // "3 14 oz cans" would read as a mixed number, so a whole amount before a digit keeps a decimal.
      const decimal = Number.isInteger(positive) && /^\d/.test(unit ?? "");
      const number = decimal ? positive.toFixed(1) : `${positive}`;
      const amount = unit === null ? number : `${number} ${unit}`;

      return ingredient === undefined ? `{${amount}}` : `{${amount}|${ingredient}}`;
    })
    .join("");
}

/** The first brace in a step that is not a well-formed amount, or null when there is none. */
export function malformedQuantity(step: string): string | null {
  for (const match of step.matchAll(MARKED)) {
    if (parseAmount(match[1]) === null) {
      return match[0];
    }
  }

  return /\{[^{}]*|\}/.exec(step.replace(MARKED, ""))?.[0] ?? null;
}

/** How a step link and an ingredient name are compared: trimmed, ignoring case. */
export function ingredientKey(name: string) {
  return name.trim().toLowerCase();
}

/** The first brace whose link names none of `ingredientKeys`, or null when there is none. */
export function unknownLink(step: string, ingredientKeys: ReadonlySet<string>): string | null {
  for (const match of step.matchAll(MARKED)) {
    const ingredient = parseAmount(match[1])?.ingredient;

    if (ingredient !== undefined && !ingredientKeys.has(ingredientKey(ingredient))) {
      return match[0];
    }
  }

  return null;
}
