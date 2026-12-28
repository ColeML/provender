import type { StepPart } from "@server/lib/step-quantities";

import { Fragment, type ReactNode } from "react";

import { formatQuantity } from "@/lib/quantity";

interface Props {
  number: number;
  parts: StepPart[];
  /** Draws the text between amounts. */
  renderText?: (text: string, index: number) => ReactNode;
}

/** A numbered step, with its marked amounts set in the mono that quantities use everywhere else. */
export function Step({ number, parts, renderText = (text) => text }: Props) {
  return (
    <li className="flex gap-3">
      <span
        aria-hidden
        className="text-muted-foreground w-6 shrink-0 pt-0.5 text-right font-mono text-base"
      >
        {number}
      </span>

      <span className="text-xl leading-snug">
        {parts.map((part, index) =>
          typeof part === "string" ? (
            <Fragment key={index}>{renderText(part, index)}</Fragment>
          ) : (
            // A mono space is as wide as a digit, so "1 cup" reads as double-spaced in a sentence.
            <span key={index} className="font-mono [word-spacing:-0.3em]">
              {formatQuantity(part.quantity, part.unit)}
            </span>
          ),
        )}
      </span>
    </li>
  );
}
