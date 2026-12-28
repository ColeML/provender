export interface StepTime {
  text: string;
  seconds: number;
}

const MIN_SECONDS = 30;
const MAX_SECONDS = 4 * 60 * 60;

const WORDS = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const FRACTIONS: Record<string, number> = {
  "⅛": 1 / 8,
  "¼": 1 / 4,
  "⅓": 1 / 3,
  "⅜": 3 / 8,
  "½": 1 / 2,
  "⅝": 5 / 8,
  "⅔": 2 / 3,
  "¾": 3 / 4,
  "⅞": 7 / 8,
};

const GLYPH = `[${Object.keys(FRACTIONS).join("")}]`;
const NUMBER = String.raw`(?:(?:\d+(?: and |[ -]))?\d+\/\d+|(?:\d+(?: and |[ -])?)?${GLYPH}|\d+(?:\.\d+)?|(?:${WORDS.join("|")})\b)`;
const GAP = String.raw`(?:\s*-\s*|\s*)(?:(?:more|additional|extra|full)\s+)?`;
const SECONDS = String.raw`(?:seconds?|secs?)\b`;
const MINUTES = String.raw`(?:minutes?|mins?)\b`;
const HOURS = String.raw`(?:hours?|hrs?)\b`;
const UNIT = `(?:${SECONDS}|${MINUTES}|${HOURS})`;
const JOIN = String.raw`(?:,|(?<=hrs?|mins?)\.)?\s+(?:and\s+)?`;
const TO = String.raw`\s*(?:-|–|—|(?:-\s*)?to\b(?:\s*-)?)\s*`;
const BETWEEN = String.raw`\s*(?<=between\s+\S+(?:\s+\S+)?\s+)and\b\s*`;

const DURATION =
  `${NUMBER}${GAP}(?:${HOURS}${JOIN}${NUMBER}${GAP}${MINUTES}|` +
  `${MINUTES}${JOIN}${NUMBER}${GAP}${SECONDS}|${UNIT})`;

const TIME = new RegExp(
  // Not from inside a longer number: "1/2", "2.5", "twenty-five", "twenty five".
  String.raw`(?<![\w./]|[a-z]-|(?:twen|thir|for|fif|six|seven|eigh|nine)ty\s+(?=[a-z]))(?<low>${NUMBER})(?:` +
    [
      // 1 hour 30 minutes
      `${GAP}(?<hours>${HOURS})${JOIN}(?<minutes>${NUMBER})${GAP}${MINUTES}`,
      // 1 minute 30 seconds
      `${GAP}(?<wholeMinutes>${MINUTES})${JOIN}(?<seconds>${NUMBER})${GAP}${SECONDS}`,
      // 20 minutes, 20–25 minutes
      `(?:(?:${TO}|${BETWEEN}|\\s*or\\b\\s*)${NUMBER})?${GAP}(?<unit>${UNIT})`,
    ].join("|") +
    // 45 minutes to 1 hour
    `)(?:(?:${TO}|${BETWEEN})${DURATION})?`,
  "gi",
);

const MIXED = new RegExp(String.raw`^(.*?)(?: and |[ -])?(${GLYPH}|\d+\/\d+)?$`);

function toNumber(text: string) {
  const word = WORDS.indexOf(text.toLowerCase());

  if (word !== -1) {
    return word + 1;
  }

  const [, whole, fraction] = MIXED.exec(text) ?? [];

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
    const {
      low,
      hours,
      wholeMinutes,
      unit,
      minutes = "0",
      seconds: rest = "0",
    } = match.groups ?? {};
    const seconds = Math.round(
      toNumber(low) * secondsPer(hours ?? wholeMinutes ?? unit) +
        toNumber(minutes) * 60 +
        toNumber(rest),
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
