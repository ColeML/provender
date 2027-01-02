import type { DishPrep } from "@server/services/prep";
import Link from "next/link";

import { SLOT_LABELS } from "@/components/plan/meals";

interface Props {
  /** Which night this is and the day it is for, such as "Tonight, for tomorrow". */
  heading: string;
  /** The next day's dishes that need prep, in the order the day reads. Never empty: no prep, no card. */
  prep: DishPrep[];
}

/**
 * What to start the night before a day's meals, so a marinade is remembered without a notification.
 *
 * Names the slot only when it isn't dinner, since dinner is what is almost always planned.
 */
export function TonightCard({ heading, prep }: Props) {
  return (
    <section aria-labelledby="tonight" className="mt-6">
      <h2 id="tonight" className="text-muted-foreground text-xs">
        {heading}
      </h2>

      <ul className="mt-2 space-y-3">
        {prep.map((dish) => (
          <li key={`${dish.slot}\u0000${dish.recipeId}`}>
            {/* The overlay stretches the link's hit area over the whole row. */}
            <div className="relative flex min-h-11 flex-col justify-end">
              <Link
                href={`/recipes/${dish.recipeId}`}
                className="focus-visible:after:ring-ring text-lg leading-snug font-semibold after:absolute after:inset-0 after:rounded-sm focus-visible:outline-none focus-visible:after:ring-3"
              >
                {dish.title}
              </Link>
              {dish.slot === "dinner" ? null : (
                <span className="text-muted-foreground text-sm">{SLOT_LABELS[dish.slot]}</span>
              )}
            </div>

            {/* Keyed on position: the list is never reordered, and two tasks may read the same. */}
            <ul className="mt-1 list-disc space-y-1 pl-5 text-base">
              {dish.tasks.map((task, index) => (
                <li key={index} className="break-words whitespace-pre-line">
                  {task}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </section>
  );
}
