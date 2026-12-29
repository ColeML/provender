import "server-only";

import { db as defaultDb, schema, type Database } from "@server/db";
import { utc } from "@server/lib/dates";
import { weekDates } from "@server/lib/iso-week";
import { resolveNoRepeatDays } from "@server/services/history";
import { requireIsoWeek } from "@server/services/plans";
import { householdToday } from "@server/services/today";
import { and, count, eq, max } from "drizzle-orm";

/**
 * The cookbook, ranked for planning.
 *
 * This reports and never enforces. A dish inside its window is still plannable — history records
 * what was planned, not what was eaten, so a skip is a suggestion the household can overrule.
 */
type RotationTier = "unplanned" | "eligible" | "blocked";

export interface RotationEntry {
  recipeId: string;
  title: string;
  imageUrl: string | null;
  tags: string[];
  totalMin: number | null;
  costEstimate: number | null;
  baseServings: number;
  tier: RotationTier;
  lastPlanned: string | null;
  timesPlanned: number;
  daysUntilEligible: number | null;
  rating: number | null;
  notes: string[];
}

const TIER_ORDER: Record<RotationTier, number> = { unplanned: 0, eligible: 1, blocked: 2 };

/** Days count from the Monday of `week`, or from the household's today when that is later or `week` is omitted. */
export async function planningRotation(
  householdId: string,
  week?: string,
  db: Database = defaultDb,
): Promise<RotationEntry[]> {
  const monday = week === undefined ? "" : weekDates(requireIsoWeek(week))[0];

  const [recipes, noRepeatDays, today] = await Promise.all([
    db
      .select({
        recipeId: schema.recipes.id,
        title: schema.recipes.title,
        imageUrl: schema.recipes.imageUrl,
        tags: schema.recipes.tags,
        totalMin: schema.recipes.totalMin,
        costEstimate: schema.recipes.costEstimate,
        baseServings: schema.recipes.baseServings,
        rating: schema.recipes.rating,
        notes: schema.recipes.notes,
        lastPlanned: max(schema.mealHistory.date),
        timesPlanned: count(schema.mealHistory.id),
      })
      .from(schema.recipes)
      .leftJoin(
        schema.mealHistory,
        and(
          eq(schema.mealHistory.householdId, schema.recipes.householdId),
          eq(schema.mealHistory.recipeId, schema.recipes.id),
        ),
      )
      .where(eq(schema.recipes.householdId, householdId))
      .groupBy(schema.recipes.householdId, schema.recipes.id),
    resolveNoRepeatDays(householdId, db),
    householdToday(householdId, db),
  ]);

  const from = utc(monday > today ? monday : today).getTime();

  const rows = recipes.map((recipe): RotationEntry => {
    const costEstimate = recipe.costEstimate === null ? null : Number(recipe.costEstimate);

    if (recipe.lastPlanned === null) {
      return { ...recipe, costEstimate, tier: "unplanned", daysUntilEligible: null };
    }

    const elapsed = (from - Date.parse(recipe.lastPlanned)) / 86_400_000;
    const blocked = elapsed < noRepeatDays;

    return {
      ...recipe,
      costEstimate,
      tier: blocked ? "blocked" : "eligible",
      daysUntilEligible: blocked ? noRepeatDays - elapsed : null,
    };
  });

  return rows.sort(
    (a, b) =>
      TIER_ORDER[a.tier] - TIER_ORDER[b.tier] ||
      (a.lastPlanned ?? "").localeCompare(b.lastPlanned ?? "") ||
      a.title.localeCompare(b.title),
  );
}
