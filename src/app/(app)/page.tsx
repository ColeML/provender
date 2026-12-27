import { householdForSession } from "@server/auth/household";
import { weekOverview } from "@server/services/overview";
import { getPrepFor } from "@server/services/prep";
import { householdTomorrow } from "@server/services/today";
import Link from "next/link";
import { redirect } from "next/navigation";

import { TonightCard } from "@/components/home/tonight-card";
import { WeekDays } from "@/components/home/week-days";
import { SaveWeekOffline } from "@/components/offline/service-worker";
import { Verse } from "@/components/ui/verse";

import { auth } from "../../../auth";

/**
 * Read at request time, not build time.
 *
 * The week is live data, and prerendering would both freeze it into the build and make a reachable
 * database a requirement for building — which fails in CI and on a preview deploy before the
 * database is wired up.
 */
export const dynamic = "force-dynamic";

const DAY = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

const formatDay = (date: string) => DAY.format(new Date(`${date}T00:00:00Z`));

export default async function Home() {
  const session = await auth();

  if (!session?.user) {
    redirect("/login");
  }

  const householdId = householdForSession(session);
  const [overview, prep] = await Promise.all([
    weekOverview(householdId),
    // Tomorrow can fall in a week with no plan of its own, such as a Sunday before an unplanned
    // Monday, so the card is read by date rather than from the week shown.
    householdTomorrow(householdId).then((tomorrow) => getPrepFor(householdId, tomorrow)),
  ]);
  const { planId, isCurrentWeek, timeZone, dates, days, recipeIds, outstandingItems } = overview;
  const tonight = prep.length === 0 ? null : <TonightCard prep={prep} />;

  return (
    <main className="mx-auto max-w-2xl p-4 pb-16">
      <h1 className="font-display text-2xl font-semibold">This week</h1>

      {planId === null ? (
        <>
          <p className="text-muted-foreground mt-2 text-sm">
            No week is planned yet.{" "}
            <Link href="/plan" className="text-foreground underline">
              Plan one
            </Link>
            .
          </p>

          {tonight}
        </>
      ) : (
        <>
          <p className="text-muted-foreground mt-1 text-sm">
            {formatDay(dates[0])} – {formatDay(dates[6])}
            {isCurrentWeek ? null : " — the most recent week planned"}
            {outstandingItems > 0 ? (
              <>
                {" · "}
                <Link href="/shop" className="text-foreground underline">
                  {outstandingItems === 1 ? "1 item to buy" : `${outstandingItems} items to buy`}
                </Link>
              </>
            ) : (
              " · nothing left to buy"
            )}
          </p>

          {tonight}

          <WeekDays dates={dates} days={days} timeZone={timeZone} />
          <SaveWeekOffline
            paths={[
              "/",
              ...dates.map((date) => `/plan/${date}`),
              // Tomorrow can be in next week, so the card's recipes are saved too.
              ...[...new Set([...recipeIds, ...prep.map((dish) => dish.recipeId)])].map(
                (id) => `/recipes/${id}`,
              ),
            ]}
          />
        </>
      )}

      <footer className="mt-12">
        <Verse reference={planId === null ? "Psalm 145:15-16" : "Matthew 6:11"} />
      </footer>
    </main>
  );
}
