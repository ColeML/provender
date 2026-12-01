export interface GroupRun<T> {
  group: string | null;
  /** The run's first row in the whole list, so a row keeps one index however the list is split. */
  start: number;
  items: T[];
}

/**
 * Consecutive runs of the same group, in stored order. The API keeps a group's ingredients
 * together and ungrouped ones first, so this never reorders.
 */
export function groupRuns<T extends { group: string | null }>(items: readonly T[]): GroupRun<T>[] {
  const runs: GroupRun<T>[] = [];

  items.forEach((item, index) => {
    const last = runs.at(-1);

    if (last !== undefined && last.group === item.group) {
      last.items.push(item);
    } else {
      runs.push({ group: item.group, start: index, items: [item] });
    }
  });

  return runs;
}

const MINOR_WORDS = new Set([
  "a",
  "an",
  "and",
  "at",
  "by",
  "for",
  "in",
  "of",
  "on",
  "or",
  "the",
  "to",
  "with",
]);

/** Groups are stored lowercased; this is how one reads as a heading. */
export function groupLabel(group: string) {
  return group
    .split(" ")
    .map((word, index) =>
      index > 0 && MINOR_WORDS.has(word) ? word : word.charAt(0).toUpperCase() + word.slice(1),
    )
    .join(" ");
}
