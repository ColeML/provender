export interface StepTime {
  text: string;
  seconds: number;
}

/** Below this a tap costs more than counting, and above it the page will not still be open. */
const MIN_SECONDS = 30;
const MAX_SECONDS = 4 * 60 * 60;

const WORDS = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const FRACTIONS: Record<string, number> = { "¼": 1 / 4, "½": 1 / 2, "¾": 3 / 4 };

const NUMBER = String.raw`(?:\d+ \d+\/\d+|\d+\/\d+|(?:\d+ ?)?[¼½¾]|\d+(?:\.\d+)?|(?:${WORDS.join("|")})\b)`;
const GAP = String.raw`(?:\s*-\s*|\s*)(?:(?:more|additional|extra|full)\s+)?`;
const MINUTES = String.raw`(?:minutes?|mins?)\b`;
const HOURS = String.raw`(?:hours?|hrs?)\b`;
const UNIT = String.raw`(?:seconds?\b|secs?\b|${MINUTES}|${HOURS})`;

const TIME = new RegExp(
  String.raw`(?<![\w./])(?<low>${NUMBER})(?:` +
    [
      // 1 hour 30 minutes
      String.raw`${GAP}${HOURS}\s+(?:and\s+)?(?<minutes>${NUMBER})${GAP}${MINUTES}`,
      // 45 minutes to 1 hour
      String.raw`${GAP}(?<lowUnit>${UNIT})\s*(?:-|–|—|to\b)\s*${NUMBER}${GAP}${UNIT}`,
      // 20 minutes, 20–25 minutes
      String.raw`(?:\s*(?:-|–|—|to\b|or\b)\s*${NUMBER})?${GAP}(?<unit>${UNIT})`,
    ].join("|") +
    ")",
  "gi",
);

function toNumber(text: string) {
  const word = WORDS.indexOf(text.toLowerCase());

  if (word !== -1) {
    return word + 1;
  }

  const [, whole, fraction] = /^(.*?)\s*([¼½¾]|\d+\/\d+)?$/.exec(text) ?? [];

  if (fraction === undefined) {
    return Number(whole);
  }

  const [top, bottom] = fraction.split("/").map(Number);

  return Number(whole) + (FRACTIONS[fraction] ?? top / bottom);
}

function secondsPer(unit: string) {
  if (/^h/i.test(unit)) {
    return 3600;
  }

  return /^m/i.test(unit) ? 60 : 1;
}

/** A step's text split at the times worth a timer. A range counts from its low end. */
export function splitTimes(text: string): (string | StepTime)[] {
  const parts: (string | StepTime)[] = [];
  let last = 0;

  for (const match of text.matchAll(TIME)) {
    const { low, lowUnit, unit, minutes } = match.groups ?? {};
    const seconds = Math.round(
      toNumber(low) * secondsPer(lowUnit ?? unit ?? "hour") +
        (minutes === undefined ? 0 : toNumber(minutes) * 60),
    );

    if (seconds < MIN_SECONDS || seconds > MAX_SECONDS) {
      continue;
    }

    if (match.index > last) {
      parts.push(text.slice(last, match.index));
    }

    parts.push({ text: match[0], seconds });
    last = match.index + match[0].length;
  }

  if (last < text.length) {
    parts.push(text.slice(last));
  }

  return parts;
}
