import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { Database } from "@server/db";
import { createTestDb } from "@server/db/testing";
import { listWeekNotes } from "@server/services/week-notes";

import { callerFor } from "../testing";

let db: Database;
let close: () => Promise<void>;

beforeEach(async () => {
  ({ db, close } = await createTestDb());
});

afterEach(async () => {
  await close();
});

describe("weekNotes", () => {
  it("adds a note and lists it back", async () => {
    await callerFor(db).weekNotes.add({ weekId: "2026-W42", date: "2026-10-15", body: "Soccer" });

    await expect(listWeekNotes("loewer", "2026-W42", db)).resolves.toMatchObject([
      { date: "2026-10-15", body: "Soccer" },
    ]);
  });

  // A thrown service error is a 500 by default, which would log a caller's typo as an outage.
  it.each([
    { weekId: "2026-W42", body: "   " },
    { weekId: "2026-W42", date: "2026-10-19", body: "Outside the week" },
    { weekId: "2026-W99", body: "No such week" },
  ])("answers a bad note with BAD_REQUEST: %o", async (input) => {
    await expect(callerFor(db).weekNotes.add(input)).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("edits a note and lists the change", async () => {
    const note = await callerFor(db).weekNotes.add({ weekId: "2026-W42", body: "Socer" });

    await callerFor(db).weekNotes.update({
      weekId: "2026-W42",
      noteId: note.id,
      date: "2026-10-15",
      body: "Soccer",
    });

    await expect(listWeekNotes("loewer", "2026-W42", db)).resolves.toMatchObject([
      { id: note.id, date: "2026-10-15", body: "Soccer" },
    ]);
  });

  it("removes a note", async () => {
    const note = await callerFor(db).weekNotes.add({ weekId: "2026-W42", body: "Canceled" });

    await callerFor(db).weekNotes.remove({ weekId: "2026-W42", noteId: note.id });

    await expect(listWeekNotes("loewer", "2026-W42", db)).resolves.toEqual([]);
  });

  it.each([{ body: "   " }, { date: "2026-10-19" }])(
    "answers a bad edit with BAD_REQUEST: %o",
    async (update) => {
      const note = await callerFor(db).weekNotes.add({ weekId: "2026-W42", body: "Pot roast" });

      await expect(
        callerFor(db).weekNotes.update({ weekId: "2026-W42", noteId: note.id, ...update }),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    },
  );

  it("answers an edit or removal of a missing note with NOT_FOUND", async () => {
    await expect(
      callerFor(db).weekNotes.update({ weekId: "2026-W42", noteId: "missing", body: "Nope" }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      callerFor(db).weekNotes.remove({ weekId: "2026-W42", noteId: "missing" }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});
