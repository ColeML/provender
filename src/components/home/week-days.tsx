import type { OverviewDay } from "@server/services/overview";
import Link from "next/link";

import { DayLink } from "@/components/plan/day-link";
import { RecipeThumbnail } from "@/components/recipes/recipe-photo";
import { CHIP } from "@/components/ui/chip";
import { cn } from "@/lib/utils";

function Meal({ meal }: { meal: OverviewDay }) {
  const facts = [
    // With no main, the status is already the row's title.
    meal.mainRecipeId === null || meal.status === "planned" ? null : meal.status,
    meal.mainTotalMin ? `${meal.mainTotalMin} min` : null,
  ].filter((fact) => fact !== null);

  return (
    <li>
      <div className="relative flex min-h-14 items-center gap-3">
        <div className="min-w-0 flex-1">
          {meal.mainRecipeId === null ? (
            <span className="text-muted-foreground block text-base first-letter:uppercase">
              {meal.status === "planned" ? "No main" : meal.status}
            </span>
          ) : (
            /* The overlay stretches the link's hit area over the whole row, photo included. */
            <Link
              href={`/recipes/${meal.mainRecipeId}`}
              className="focus-visible:after:ring-ring block text-lg leading-snug font-semibold after:absolute after:inset-0 after:rounded-sm focus-visible:outline-none focus-visible:after:ring-3"
            >
              {meal.mainTitle ?? meal.mainRecipeId}
            </Link>
          )}
          <p className="text-muted-foreground text-sm tabular-nums">
            <span className="capitalize">{meal.mealSlot}</span>
            {facts.map((fact) => ` · ${fact}`)}
          </p>
        </div>

        {meal.mainImageUrl === null ? null : <RecipeThumbnail src={meal.mainImageUrl} />}
      </div>

      {meal.sides.length === 0 ? null : (
        <div className="mt-2 flex flex-wrap gap-2">
          {meal.sides.map((side) => (
            <Link key={side.recipeId} href={`/recipes/${side.recipeId}`} className={CHIP}>
              {side.title}
            </Link>
          ))}
        </div>
      )}
    </li>
  );
}

interface Props {
  /** The dates to draw a row for. */
  dates: string[];
  days: OverviewDay[];
  today: string;
}

export function WeekDays({ dates, days, today }: Props) {
  return (
    <ul aria-label="Meals" className="mt-6 space-y-6">
      {dates.map((date) => {
        const isToday = date === today;
        const isPast = date < today;
        const meals = days.filter((day) => day.date === date);

        return (
          <li
            key={date}
            aria-current={isToday ? "date" : undefined}
            className={cn("flex gap-3", isPast && "text-muted-foreground")}
          >
            <DayLink date={date} isToday={isToday} />

            {meals.length === 0 ? (
              <Link
                href={`/plan/${date}`}
                className="text-muted-foreground focus-visible:ring-ring flex min-h-14 flex-1 items-center rounded-sm text-base focus-visible:ring-3 focus-visible:outline-none"
              >
                Nothing planned
              </Link>
            ) : (
              <ul className="min-w-0 flex-1 space-y-3">
                {meals.map((meal) => (
                  <Meal key={meal.mealSlot} meal={meal} />
                ))}
              </ul>
            )}
          </li>
        );
      })}
    </ul>
  );
}
