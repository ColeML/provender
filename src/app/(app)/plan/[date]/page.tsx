import { addDays } from "@server/lib/dates";
import { isCalendarDate, isoWeekFor } from "@server/lib/iso-week";
import { getDayShare } from "@server/services/day-shares";
import { InvalidPlanIdError, PlanNotFoundError } from "@server/services/plans";
import { getForecast } from "@server/services/weather";
import { daySlots } from "@server/services/week-plan";
import { notFound } from "next/navigation";

import { dayName } from "@/components/plan/day-link";
import { DayView, type DayWeather } from "@/components/plan/day-view";
import { ShareDay } from "@/components/plan/share-day";

import { requestOrigin, requireHousehold } from "../../request";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ date: string }> }) {
  const { date } = await params;

  return { title: `${isCalendarDate(date) ? dayName(date) : "Day"} — Provender` };
}

/** How far ahead Open-Meteo will forecast, and the most `getForecast` will return. */
const FORECAST_DAYS = 16;

/**
 * Never fails the page: a forecast is context for the day, not the point of it.
 *
 * A date the forecast cannot cover skips the request: Open-Meteo answers for today onward, and a
 * geocode and a forecast call can each take 15s to time out.
 *
 * The window starts yesterday because Open-Meteo is asked with `timezone: "auto"` and so answers
 * in the household's local days, while this process only knows UTC. Oklahoma is six hours behind,
 * so from 19:00 there the local day is UTC's yesterday — and 19:00 is when this screen is read.
 * One request that finds nothing costs less than dropping tonight's forecast. The far edge is
 * uncertain the same way, and is left permissive for the same reason.
 */
async function weatherOrNothing(householdId: string, date: string): Promise<DayWeather | null> {
  const today = new Date().toISOString().slice(0, 10);

  if (date < addDays(today, -1) || date > addDays(today, FORECAST_DAYS - 1)) {
    return null;
  }

  try {
    const { days } = await getForecast(householdId, { days: FORECAST_DAYS });

    return days.find((day) => day.date === date) ?? null;
  } catch {
    return null;
  }
}

export default async function Day({ params }: { params: Promise<{ date: string }> }) {
  const householdId = await requireHousehold();
  const { date } = await params;

  if (!isCalendarDate(date)) {
    notFound();
  }

  const [slots, weather, share, origin] = await Promise.all([
    // A week nobody has planned is not an error here — the day simply reads as unplanned.
    daySlots(householdId, date).catch((error: unknown) => {
      if (error instanceof PlanNotFoundError || error instanceof InvalidPlanIdError) {
        return [];
      }

      throw error;
    }),
    weatherOrNothing(householdId, date),
    getDayShare(householdId, date),
    requestOrigin(),
  ]);

  return (
    <DayView
      planId={isoWeekFor(date)}
      date={date}
      slots={slots}
      weather={weather}
      actions={
        <ShareDay
          date={date}
          origin={origin}
          share={share && { token: share.token, expireTime: share.expireTime.toISOString() }}
        />
      }
    />
  );
}
