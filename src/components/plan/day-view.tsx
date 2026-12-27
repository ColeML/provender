import type { RecipeSummary } from "@server/services/recipes";
import type { WeekPlanDay } from "@server/services/week-plan";
import Link from "next/link";
import type { ReactNode } from "react";

import { RecipeThumbnail } from "@/components/recipes/recipe-photo";

export interface DayWeather {
  high: number | null;
  low: number | null;
  precipChance: number | null;
  conditions: string;
}

interface Props {
  planId: string;
  date: string;
  /** Every meal planned on this date, in the order they are eaten. Empty when nothing is. */
  slots: WeekPlanDay[];
  weather: DayWeather | null;
  /** Controls beside the heading that the shared day page must not have, such as sharing. */
  actions?: ReactNode;
}

const SLOT_LABELS: Record<string, string> = {
  breakfast: "Breakfast",
  lunch: "Lunch",
  dinner: "Dinner",
};

const WEEKDAY = new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone: "UTC" });
const FULL_DATE = new Intl.DateTimeFormat("en-US", {
  month: "long",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

function utc(date: string) {
  return new Date(`${date}T00:00:00Z`);
}

interface Dish {
  role: string;
  recipe: RecipeSummary;
}

function dishesOf(day: WeekPlanDay): Dish[] {
  const dishes: Dish[] = [];

  if (day.main !== null) {
    dishes.push({ role: "Main", recipe: day.main });
  }

  if (day.side !== null) {
    dishes.push({ role: "Side", recipe: day.side });
  }

  for (const extra of day.extras) {
    dishes.push({ role: "Extra", recipe: extra });
  }

  return dishes;
}

function summarizeWeather({ high, low, precipChance, conditions }: DayWeather) {
  const temperatures = [high, low]
    .filter((value) => value !== null)
    .map((value) => `${Math.round(value)}°`)
    .join(" / ");

  return [temperatures, conditions, precipChance === null ? null : `${precipChance}% rain`]
    .filter(Boolean)
    .join(" · ");
}

/** "4 servings · 45 min (2 of 3 timed)", leaving out every part with no value. */
function mealMeta(slot: WeekPlanDay, dishes: Dish[], potluck: boolean) {
  const timed = dishes.filter((dish) => dish.recipe.totalMin !== null);
  const totalMin = timed.reduce((total, dish) => total + (dish.recipe.totalMin ?? 0), 0);

  const servings =
    slot.servings === null ? null : `${slot.servings} serving${slot.servings === 1 ? "" : "s"}`;
  let time: string | null = null;
  if (timed.length === dishes.length && timed.length > 0) {
    time = `${totalMin} min`;
  } else if (timed.length > 0) {
    time = `${totalMin} min (${timed.length} of ${dishes.length} timed)`;
  }
  // Planned is every meal's default, and a potluck heading already says potluck.
  const status = slot.status.trim();
  const shownStatus =
    status === "" ||
    status.toLowerCase() === "planned" ||
    (potluck && status.toLowerCase() === "potluck")
      ? null
      : status;

  return [servings, time, shownStatus].filter((part) => part !== null).join(" · ");
}

export function DayView({ planId, date, slots, weather, actions }: Props) {
  if (slots.length === 0) {
    return (
      <main className="mx-auto max-w-2xl p-4 pb-16">
        <DayHeading planId={planId} date={date} weather={weather} actions={actions} />

        <p className="mt-8 text-base">
          Nothing is planned for this day.{" "}
          <Link href={`/plan?week=${planId}`} className="underline">
            Plan the week
          </Link>
          .
        </p>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-2xl p-4 pb-16">
      <DayHeading planId={planId} date={date} weather={weather} actions={actions} />

      {slots.map((slot) => (
        <Meal key={slot.mealSlot} slot={slot} />
      ))}
    </main>
  );
}

/** One meal on the day. Named even when it is the only one, so a second is not a surprise. */
function Meal({ slot }: { slot: WeekPlanDay }) {
  const dishes = dishesOf(slot);
  // A single dish and no main is a potluck whether it was stored as the side or as an extra.
  const potluck = slot.main === null && dishes.length > 0;
  const label = SLOT_LABELS[slot.mealSlot] ?? slot.mealSlot;
  const meta = mealMeta(slot, dishes, potluck);

  return (
    <section aria-label={label} className="mt-10">
      <h2 className="text-xl font-semibold">
        {label}
        {potluck ? <span className="text-muted-foreground font-normal">{" · potluck"}</span> : null}
      </h2>

      {meta === "" ? null : (
        <p className="text-muted-foreground mt-1 text-sm tabular-nums">{meta}</p>
      )}

      {potluck ? (
        <p className="mt-1 text-sm">No main — the meal is what you are bringing.</p>
      ) : null}

      {dishes.length === 0 ? (
        <p className="mt-4 text-base">This meal is planned, but no dishes are chosen yet.</p>
      ) : (
        <ul className="mt-4 space-y-6">
          {dishes.map((dish, position) => (
            // Keyed by position: nothing stops a meal from listing the same recipe as its side
            // and again as an extra, and the list is never reordered or edited in place.
            <li key={`${position}-${dish.recipe.recipeId}`}>
              <Link
                href={`/recipes/${dish.recipe.recipeId}`}
                className="focus-visible:ring-ring flex min-h-14 items-center gap-3 rounded-sm focus-visible:ring-3 focus-visible:outline-none"
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-lg leading-snug font-semibold">
                    {dish.recipe.title}
                  </span>{" "}
                  <span className="text-muted-foreground block text-sm tabular-nums">
                    {/* "Side" on a potluck contradicts the heading saying there is no main. */}
                    <span>{potluck ? "Bringing" : dish.role}</span>
                    {dish.recipe.totalMin === null ? null : ` · ${dish.recipe.totalMin} min`}
                  </span>
                </span>

                {dish.recipe.imageUrl === null ? null : (
                  <RecipeThumbnail src={dish.recipe.imageUrl} />
                )}
              </Link>
            </li>
          ))}
        </ul>
      )}

      {slot.notes === null || slot.notes.trim() === "" ? null : (
        <section className="mt-6">
          <h3 className="text-muted-foreground text-xs">Notes</h3>

          <p className="mt-1 text-base whitespace-pre-line">{slot.notes}</p>
        </section>
      )}
    </section>
  );
}

function DayHeading({
  planId,
  date,
  weather,
  actions,
}: {
  planId: string;
  date: string;
  weather: DayWeather | null;
  actions: ReactNode;
}) {
  return (
    <>
      <Link href={`/plan?week=${planId}`} className="text-muted-foreground text-sm underline">
        {planId}
      </Link>

      <div className="mt-2 flex items-center justify-between gap-3">
        <h1 className="font-display text-3xl font-semibold">{WEEKDAY.format(utc(date))}</h1>

        {actions}
      </div>

      <p className="text-muted-foreground mt-1 text-sm">
        {[FULL_DATE.format(utc(date)), weather === null ? "" : summarizeWeather(weather)]
          .filter(Boolean)
          .join(" · ")}
      </p>
    </>
  );
}
