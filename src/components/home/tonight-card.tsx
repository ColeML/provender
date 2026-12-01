import type { DishPrep } from "@server/services/prep";
import Link from "next/link";

import { cn } from "@/lib/utils";

const SLOT_LABELS: Record<string, string> = {
  breakfast: "Breakfast",
  lunch: "Lunch",
};

const FOCUS = "focus-visible:ring-ring rounded-sm focus-visible:ring-3 focus-visible:outline-none";

interface Props {
  /** Tomorrow's dishes that need prep, in the order the day reads. Never empty: no prep, no card. */
  prep: DishPrep[];
}

/**
 * What to start tonight for tomorrow's meals, so a marinade is remembered without a notification.
 *
 * Names the slot only when it isn't dinner, since dinner is what is almost always planned.
 */
export function TonightCard({ prep }: Props) {
  return (
    <section aria-labelledby="tonight" className="mt-6">
      <h2 id="tonight" className="text-muted-foreground text-xs">
        Tonight, for tomorrow
      </h2>

      <ul className="divide-border border-border mt-1 divide-y border-y">
        {prep.map((dish) => (
          <li key={`${dish.slot}\u0000${dish.recipeId}`} className="pb-2.5">
            <div className="flex min-h-11 flex-wrap items-baseline gap-x-2 pt-2.5">
              <Link
                href={`/recipes/${dish.recipeId}`}
                className={cn("box-decoration-clone text-base font-semibold underline", FOCUS)}
              >
                {dish.title}
              </Link>
              {dish.slot === "dinner" ? null : (
                <span className="text-muted-foreground text-sm">
                  {SLOT_LABELS[dish.slot] ?? dish.slot}
                </span>
              )}
            </div>

            {/* Keyed on position: the list is never reordered, and two tasks may read the same. */}
            <ul className="list-disc space-y-1 pl-5 text-base">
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
