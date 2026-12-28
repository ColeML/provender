import { useId } from "react";

import { cn } from "@/lib/utils";

interface Props {
  heading: string;
  items: string[];
  /** Draws the list as the page's one gold callout rather than a plain section. */
  callout?: boolean;
}

/** A recipe's notes or prep-ahead tasks as read at the stove, or nothing when there are none. */
export function ReadOnlyList({ heading, items, callout = false }: Props) {
  const headingId = useId();

  if (items.length === 0) {
    return null;
  }

  return (
    <section
      aria-labelledby={headingId}
      className={cn("mt-6", callout && "border-l-accent border-l-4 pl-3")}
    >
      <h2
        id={headingId}
        className={cn("text-xs", callout ? "text-accent font-medium" : "text-muted-foreground")}
      >
        {heading}
      </h2>

      <ul
        aria-labelledby={headingId}
        className={cn("mt-1", !callout && "divide-border border-border divide-y border-y")}
      >
        {/* Keyed on position: the list is never reordered, and two entries may read the same. */}
        {items.map((item, index) => (
          <li key={index} className="py-2.5 text-base break-words whitespace-pre-line">
            {item}
          </li>
        ))}
      </ul>
    </section>
  );
}
