import { householdForSession } from "@server/auth/household";
import { isoWeekFor, parseIsoWeek, shiftIsoWeek, weekDates } from "@server/lib/iso-week";
import { householdToday } from "@server/services/today";
import { listWeekNotes, type WeekNote } from "@server/services/week-notes";
import { redirect } from "next/navigation";

import { AddNote } from "@/components/notes/add-note";
import { WeekNoteItem } from "@/components/notes/note-item";
import { DayLink, dayName } from "@/components/plan/day-link";
import { EmptyState } from "@/components/ui/empty-state";
import { Verse } from "@/components/ui/verse";
import { WeekNav } from "@/components/ui/week-nav";
import { loginUrl } from "@/lib/login-url";
import { cn } from "@/lib/utils";
import { weekRange } from "@/lib/week-range";

import { auth } from "../../../../auth";

/** Live data, and read at request time — see the note on the home page. */
export const dynamic = "force-dynamic";

export const metadata = { title: "Notes — Provender" };

export default async function Notes({
  searchParams,
}: {
  searchParams: Promise<{ week?: string }>;
}) {
  const session = await auth();

  if (!session?.user) {
    redirect(await loginUrl());
  }

  const householdId = householdForSession(session);
  const { week } = await searchParams;
  // The same UTC clock `/plan` reads, so the two tabs move to a new week at the same moment.
  const today = new Date();
  const currentWeek = isoWeekFor(today.toISOString().slice(0, 10));
  const nextWeek = shiftIsoWeek(currentWeek, 1) ?? currentWeek;
  // `?week=` is user-editable, so a typo falls back to the default view rather than an error.
  const weekId = week !== undefined && parseIsoWeek(week) !== undefined ? week : nextWeek;
  const parsedWeek = parseIsoWeek(weekId);
  const dates = parsedWeek === undefined ? [] : weekDates(parsedWeek);
  const isNextWeek = weekId === nextWeek;

  const [notes, householdDate] = await Promise.all([
    listWeekNotes(householdId, weekId),
    householdToday(householdId),
  ]);

  return (
    <main className="mx-auto max-w-2xl p-4 pb-16">
      {isNextWeek ? <p className="text-accent text-sm font-medium">Next week</p> : null}

      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <h1 className="font-display text-2xl font-semibold">
          Notes for {weekRange(dates, today.getUTCFullYear())}
        </h1>
        <WeekNav
          basePath="/notes"
          planId={weekId}
          atDefault={isNextWeek}
          showWeek={false}
          resetLabel="Next week"
        />
      </div>

      {/* Keyed on the week so a day picked on one week is not carried to the next. */}
      <AddNote key={weekId} weekId={weekId} dates={dates} />

      {notes.length === 0 ? (
        <EmptyState footer={<Verse reference="Psalm 23:1" />}>
          Nothing noted for this week.
        </EmptyState>
      ) : (
        <NoteGroups weekId={weekId} notes={notes} dates={dates} today={householdDate} />
      )}
    </main>
  );
}

function NoteGroups({
  weekId,
  notes,
  dates,
  today,
}: {
  weekId: string;
  notes: WeekNote[];
  dates: string[];
  /** Today in the household's time zone, as `YYYY-MM-DD`. */
  today: string;
}) {
  const groups = [null, ...dates]
    .map((date) => ({ date, notes: notes.filter((note) => note.date === date) }))
    .filter((group) => group.notes.length > 0);

  return (
    <div className="mt-6 space-y-6">
      {groups.map((group) => (
        <section
          key={group.date ?? "any"}
          aria-current={group.date === today ? "date" : undefined}
          aria-label={group.date === null ? "Any day" : dayName(group.date)}
          className={cn(
            "flex gap-3",
            group.date !== null && group.date < today && "text-muted-foreground",
          )}
        >
          {group.date === null ? (
            <h2 className="flex h-14 w-12 shrink-0 items-center justify-center text-center text-xs">
              Any day
            </h2>
          ) : (
            <DayLink date={group.date} isToday={group.date === today} />
          )}

          <ul className="min-w-0 flex-1 space-y-3">
            {group.notes.map((note) => (
              <li key={note.id}>
                <WeekNoteItem weekId={weekId} dates={dates} note={note} />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
