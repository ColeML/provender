"use client";

import type { RecipeSummary } from "@server/services/recipes";
import type { WeekPlan, WeekPlanDay } from "@server/services/week-plan";
import { useMutation } from "@tanstack/react-query";
import { Ellipsis, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { startTransition, useOptimistic, useState } from "react";

import { Dialog, DialogClose, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { RecipeThumbnail } from "@/components/recipes/recipe-photo";
import { WeekNav } from "@/components/ui/week-nav";
import { useTRPC } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";
import { weekRange } from "@/lib/week-range";

import { CHIP, DishPicker, SHEET, SHEET_ROW, SheetHeader, type RecipeChoice } from "./dish-picker";

export interface DayForecast {
  date: string;
  high: number | null;
  low: number | null;
  conditions: string;
}

interface Props {
  week: WeekPlan;
  recipes: RecipeChoice[];
  forecast: DayForecast[];
  /** Used when a pick turns an unplanned day into a planned one, since a day must have servings. */
  defaultServings: number;
  /** Today in the household's time zone, as `YYYY-MM-DD`. */
  today: string;
  /** True when `/plan` with no query string already shows this week. */
  atDefault: boolean;
}

const WEEKDAY = new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone: "UTC" });
const SHORT_WEEKDAY = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "UTC" });
const DATE = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/** Writes run one at a time, so a move cannot land before an earlier edit to the day it moves onto. */
const IN_ORDER = { id: "plan-week" };

const FOCUS = "focus-visible:ring-ring rounded-sm focus-visible:ring-3 focus-visible:outline-none";

function money(amount: number) {
  return `$${amount.toFixed(2)}`;
}

function utc(date: string) {
  return new Date(`${date}T00:00:00Z`);
}

function dayName(date: string) {
  return `${WEEKDAY.format(utc(date))}, ${DATE.format(utc(date))}`;
}

function dishesOf(day: WeekPlanDay) {
  return [day.main, day.side, ...day.extras].filter((recipe) => recipe !== null);
}

export function WeekMenu({ week, recipes, forecast, defaultServings, today, atDefault }: Props) {
  const trpc = useTRPC();
  const router = useRouter();
  const [failed, setFailed] = useState(false);
  // A changed day is a new object until the refreshed week arrives, which is how a row knows it is
  // still saving.
  const [days, showDays] = useOptimistic(week.days, (current, changed: WeekPlanDay[]) =>
    current.map((day) => changed.find((each) => each.date === day.date) ?? day),
  );
  const setDay = useMutation({ ...trpc.plans.setDay.mutationOptions(), scope: IN_ORDER });
  const clearDay = useMutation({ ...trpc.plans.clearDay.mutationOptions(), scope: IN_ORDER });
  const moveDay = useMutation({ ...trpc.plans.moveDay.mutationOptions(), scope: IN_ORDER });

  function save(changed: WeekPlanDay[], write: () => Promise<unknown>) {
    setFailed(false);
    startTransition(async () => {
      showDays(changed);

      try {
        await write();
      } catch {
        setFailed(true);

        // The write may have landed with only its reply lost, and repeating a move would trade the
        // days back, so show what is stored. Asked first because a refresh with no connection
        // replaces the page with the browser's error screen.
        try {
          await fetch(window.location.href, { method: "HEAD", cache: "no-store" });
        } catch {
          return;
        }
      }

      startTransition(() => router.refresh());
    });
  }

  function change(
    day: WeekPlanDay,
    dishes: Partial<Pick<WeekPlanDay, "main" | "side" | "extras">>,
  ) {
    const servings = day.servings ?? defaultServings;
    const status = day.planned ? day.status : "planned";
    const next = { ...day, ...dishes, planned: true, servings, status };

    save([next], () =>
      setDay.mutateAsync({
        planId: week.planId,
        date: day.date,
        servings,
        status,
        notes: day.notes,
        main: next.main?.recipeId ?? null,
        side: next.side?.recipeId ?? null,
        extras: next.extras.map((extra) => extra.recipeId),
      }),
    );
  }

  function clear(day: WeekPlanDay) {
    const cleared = {
      ...day,
      planned: false,
      servings: null,
      status: "unplanned",
      notes: null,
      main: null,
      side: null,
      extras: [],
    };

    save([cleared], () => clearDay.mutateAsync({ planId: week.planId, date: day.date }));
  }

  function move(from: WeekPlanDay, to: WeekPlanDay) {
    save(
      [
        { ...from, date: to.date },
        { ...to, date: from.date },
      ],
      () => moveDay.mutateAsync({ planId: week.planId, from: from.date, to: to.date }),
    );
  }

  const over = week.budgetTarget !== null && week.estimatedCost > week.budgetTarget;

  return (
    <main className="mx-auto max-w-2xl p-4 pb-16">
      <header>
        <div className="flex items-center justify-between gap-x-3">
          <h1 className="font-display text-2xl font-semibold">
            {weekRange(
              week.days.map((day) => day.date),
              Number(today.slice(0, 4)),
            )}
          </h1>
          <WeekNav basePath="/plan" planId={week.planId} atDefault={atDefault} showWeek={false} />
        </div>

        <p className="mt-1 text-sm tabular-nums">
          <span className={cn("font-medium", over && "text-destructive")}>
            {money(week.estimatedCost)}
          </span>
          {week.budgetTarget === null ? null : (
            <span className="text-muted-foreground"> of {money(week.budgetTarget)}</span>
          )}
        </p>

        {week.budgetTarget === null ? null : (
          <progress
            aria-label="Budget used"
            value={Math.min(week.estimatedCost, week.budgetTarget)}
            max={week.budgetTarget}
            className={cn(
              "[&::-webkit-progress-bar]:bg-muted bg-muted mt-2 block h-1.5 w-full appearance-none overflow-hidden rounded-full",
              over
                ? "[&::-moz-progress-bar]:bg-destructive [&::-webkit-progress-value]:bg-destructive"
                : "[&::-moz-progress-bar]:bg-primary [&::-webkit-progress-value]:bg-primary",
            )}
          />
        )}
      </header>

      {failed ? (
        <p role="alert" className="text-destructive mt-3 text-sm">
          That change did not save. Try again.
        </p>
      ) : null}

      <ul aria-label="Dinners" className="mt-6 space-y-6">
        {days.map((day) => (
          <DayRow
            key={day.date}
            day={day}
            week={days}
            recipes={recipes}
            weather={forecast.find((each) => each.date === day.date)}
            defaultServings={defaultServings}
            today={today}
            saving={!week.days.includes(day)}
            onChange={(dishes) => change(day, dishes)}
            onClear={() => clear(day)}
            onMove={(to) => move(day, to)}
          />
        ))}
      </ul>
    </main>
  );
}

interface DayRowProps {
  day: WeekPlanDay;
  week: WeekPlanDay[];
  recipes: RecipeChoice[];
  weather: DayForecast | undefined;
  defaultServings: number;
  today: string;
  saving: boolean;
  onChange: (dishes: Partial<Pick<WeekPlanDay, "main" | "side" | "extras">>) => void;
  onClear: () => void;
  onMove: (to: WeekPlanDay) => void;
}

function DayRow({
  day,
  week,
  recipes,
  weather,
  defaultServings,
  today,
  saving,
  onChange,
  onClear,
  onMove,
}: DayRowProps) {
  const isToday = day.date === today;
  const dishes = dishesOf(day);
  const cost = dishes.reduce((total, dish) => total + (dish.costEstimate ?? 0), 0);
  const photo = recipes.find((recipe) => recipe.recipeId === day.main?.recipeId)?.imageUrl ?? null;
  // A recipe can hold only one role on a day, so the ones already on it are not offered again.
  const choices = recipes.filter(
    (recipe) => !dishes.some((dish) => dish.recipeId === recipe.recipeId),
  );
  const facts = [
    !day.planned || day.status === "planned" ? null : day.status,
    day.servings === null || day.servings === defaultServings ? null : `${day.servings} servings`,
    day.main?.totalMin ? `${day.main.totalMin} min` : null,
    cost === 0 ? null : money(cost),
    weather === undefined
      ? null
      : `${weather.high === null ? "?" : Math.round(weather.high)}° ${weather.conditions}`,
  ]
    .filter((fact) => fact !== null)
    .join(" · ");

  return (
    <li
      aria-current={isToday ? "date" : undefined}
      aria-busy={saving}
      className={cn(
        "flex gap-3",
        day.date < today && "text-muted-foreground",
        saving && "opacity-60",
      )}
    >
      <h2 className="shrink-0">
        <Link
          href={`/plan/${day.date}`}
          aria-label={dayName(day.date)}
          className={cn(
            "flex h-14 w-12 flex-col items-center justify-center rounded-lg",
            FOCUS,
            isToday ? "bg-primary text-primary-foreground" : "hover:bg-muted",
          )}
        >
          <span className="text-xs">{SHORT_WEEKDAY.format(utc(day.date))}</span>
          <span className="text-xl leading-6 font-semibold tabular-nums">
            {utc(day.date).getUTCDate()}
          </span>
        </Link>
      </h2>

      <div className="min-w-0 flex-1">
        <div className="flex min-h-14 items-center gap-3">
          <Dialog>
            <DialogTrigger
              disabled={saving}
              className={cn("min-h-11 min-w-0 flex-1 text-left", FOCUS)}
            >
              {day.main === null ? (
                <span className="text-muted-foreground flex items-center gap-1.5 text-base">
                  <Plus aria-hidden className="size-4" />
                  {day.planned ? "Add a main" : "Add dinner"}
                </span>
              ) : (
                <span className="block text-lg leading-snug font-semibold">{day.main.title}</span>
              )}{" "}
              <span className="text-muted-foreground block text-sm tabular-nums">{facts}</span>
            </DialogTrigger>

            <DishPicker
              title={`Dinner, ${dayName(day.date)}`}
              current={day.main}
              recipes={choices}
              onPick={(main) => onChange({ main })}
              onRemove={() => onChange({ main: null })}
            />
          </Dialog>

          {photo === null ? null : <RecipeThumbnail src={photo} />}

          {day.planned ? (
            <DayActions day={day} week={week} saving={saving} onClear={onClear} onMove={onMove} />
          ) : null}
        </div>

        {day.planned ? (
          <div className="mt-2 flex flex-wrap gap-2">
            {day.side === null ? null : (
              <DishChip
                title={`Side, ${dayName(day.date)}`}
                dish={day.side}
                recipes={choices}
                saving={saving}
                onPick={(side) => onChange({ side })}
                onRemove={() => onChange({ side: null })}
              />
            )}

            {day.extras.map((extra, position) => (
              <DishChip
                key={extra.recipeId}
                title={`Extra, ${dayName(day.date)}`}
                dish={extra}
                recipes={choices}
                saving={saving}
                onPick={(recipe) => onChange({ extras: day.extras.with(position, recipe) })}
                onRemove={() => onChange({ extras: day.extras.toSpliced(position, 1) })}
              />
            ))}

            <DishChip
              title={`Add a ${day.side === null ? "side" : "dish"}, ${dayName(day.date)}`}
              dish={null}
              addLabel={day.side === null ? "Side" : undefined}
              recipes={choices}
              saving={saving}
              onPick={(recipe) =>
                onChange(day.side === null ? { side: recipe } : { extras: [...day.extras, recipe] })
              }
            />
          </div>
        ) : null}

        {day.notes === null || day.notes.trim() === "" ? null : (
          <p className="text-muted-foreground mt-2 line-clamp-2 text-sm">{day.notes}</p>
        )}
      </div>
    </li>
  );
}

function DishChip({
  title,
  dish,
  addLabel,
  recipes,
  saving,
  onPick,
  onRemove,
}: {
  title: string;
  /** Null for the chip that adds one. */
  dish: RecipeSummary | null;
  addLabel?: string;
  recipes: RecipeChoice[];
  saving: boolean;
  onPick: (recipe: RecipeSummary) => void;
  onRemove?: () => void;
}) {
  return (
    <Dialog>
      <DialogTrigger
        disabled={saving}
        aria-label={dish === null ? title : undefined}
        className={cn(CHIP, dish === null && "text-muted-foreground px-3.5")}
      >
        {dish === null ? (
          <>
            <Plus aria-hidden className="size-4" />
            {addLabel}
          </>
        ) : (
          dish.title
        )}
      </DialogTrigger>

      <DishPicker
        title={title}
        current={dish}
        recipes={recipes}
        onPick={onPick}
        onRemove={onRemove}
      />
    </Dialog>
  );
}

function DayActions({
  day,
  week,
  saving,
  onClear,
  onMove,
}: Pick<DayRowProps, "day" | "week" | "saving" | "onClear" | "onMove">) {
  return (
    <Dialog>
      <DialogTrigger
        disabled={saving}
        aria-label={`Move or clear ${dayName(day.date)}`}
        className={cn(
          "text-muted-foreground hover:text-foreground -mr-3 inline-flex size-11 shrink-0 items-center justify-center",
          FOCUS,
        )}
      >
        <Ellipsis aria-hidden className="size-5" />
      </DialogTrigger>

      <DialogContent showCloseButton={false} className={SHEET}>
        <SheetHeader>{`Move ${dayName(day.date)} to`}</SheetHeader>

        <ul className="-mx-2 overflow-y-auto">
          {week
            .filter((other) => other.date !== day.date)
            .map((other) => (
              <li key={other.date}>
                <DialogClose onClick={() => onMove(other)} className={SHEET_ROW}>
                  <span className="flex-1 text-base font-medium">{dayName(other.date)}</span>{" "}
                  <span className="text-muted-foreground max-w-1/2 text-right text-sm">
                    {other.planned
                      ? `Swap with ${dishesOf(other)[0]?.title ?? "an empty dinner"}`
                      : "Free"}
                  </span>
                </DialogClose>
              </li>
            ))}
        </ul>

        <DialogClose onClick={onClear} className={cn(CHIP, "text-destructive justify-center")}>
          Clear this dinner
        </DialogClose>
      </DialogContent>
    </Dialog>
  );
}
