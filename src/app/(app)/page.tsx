import { householdForSession } from "@server/auth/household";
import { addDays, dateIn } from "@server/lib/dates";
import { weekOverview } from "@server/services/overview";
import { getPrepByDate } from "@server/services/prep";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { HomeScreen } from "@/components/home/home-screen";
import { HOME_VIEW_COOKIE, parseHomeView } from "@/components/home/home-view";
import { SaveWeekOffline } from "@/components/offline/service-worker";
import { Verse } from "@/components/ui/verse";

import { auth } from "../../../auth";

export const dynamic = "force-dynamic";

export default async function Home() {
  const session = await auth();

  if (!session?.user) {
    redirect("/login");
  }

  const householdId = householdForSession(session);
  const [overview, cookieStore] = await Promise.all([weekOverview(householdId), cookies()]);
  const { planId, timeZone, dates, recipeIds } = overview;
  const today = dateIn(timeZone, new Date());
  // By date rather than from the week shown: Sunday's prep is for a Monday in the next week, and
  // today can be outside the week shown. Tomorrow night's is for a copy opened offline a day later.
  const prep = await getPrepByDate(householdId, [
    ...new Set([...dates, today, addDays(today, 1)].map((date) => addDays(date, 1))),
  ]);
  const prepRecipeIds = Object.values(prep).flatMap((dishes) =>
    dishes.map((dish) => dish.recipeId),
  );

  return (
    <main className="mx-auto max-w-2xl p-4 pb-16">
      <HomeScreen
        overview={overview}
        prep={prep}
        serverToday={today}
        serverView={parseHomeView(cookieStore.get(HOME_VIEW_COOKIE)?.value)}
      />

      {planId === null ? null : (
        <SaveWeekOffline
          paths={[
            "/",
            ...dates.map((date) => `/plan/${date}`),
            ...[...new Set([...recipeIds, ...prepRecipeIds])].map((id) => `/recipes/${id}`),
          ]}
        />
      )}

      <footer className="mt-12">
        <Verse reference={planId === null ? "Psalm 145:15-16" : "Matthew 6:11"} />
      </footer>
    </main>
  );
}
