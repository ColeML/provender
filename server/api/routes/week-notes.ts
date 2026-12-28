import type { ApiEnv } from "@server/api/middleware/bearer";
import { DELETED, jsonBody, ok } from "@server/api/schemas";
import { maskFields } from "@server/api/update-mask";
import {
  addWeekNote,
  deleteWeekNote,
  listWeekNotes,
  updateWeekNote,
  type WeekNote,
  type WeekNoteUpdate,
} from "@server/services/week-notes";
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";

function toResource(note: WeekNote) {
  return {
    name: `weeks/${note.weekId}/notes/${note.id}`,
    noteId: note.id,
    weekId: note.weekId,
    date: note.date,
    body: note.body,
    createTime: note.createTime.toISOString(),
    updateTime: note.updateTime.toISOString(),
  };
}

const WeekNoteSchema = z
  .object({
    name: z.string().openapi({ example: "weeks/2026-W42/notes/0b9c6f0e-..." }),
    noteId: z.string(),
    weekId: z.string().openapi({ example: "2026-W42" }),
    // Null means any day of the week.
    date: z.string().nullable().openapi({ example: "2026-10-15" }),
    body: z.string().openapi({ example: "Soccer until 7" }),
    createTime: z.string(),
    updateTime: z.string(),
  })
  .openapi("WeekNote");

const WeekParam = z.object({
  week: z.string().min(1).openapi({ example: "2026-W42" }),
});

const NoteParam = WeekParam.extend({
  note: z.string().min(1),
});

const NotePatchSchema = z.object({
  date: z.string().nullish(),
  body: z.string().optional(),
});

export const weekNotesRoutes = new OpenAPIHono<ApiEnv>();

// No `pageSize`/`pageToken`: a week holds a handful of notes, so there is never a second page.
weekNotesRoutes.openapi(
  createRoute({
    method: "get",
    path: "/weeks/{week}/notes",
    summary: "List the household's notes for a week",
    description:
      "A week here is an ISO week, and need not have a plan — notes are usually written before " +
      "the week is planned. Any-day notes come first, then Monday to Sunday, oldest first.",
    request: { params: WeekParam },
    responses: {
      200: ok("The week's notes, or an empty list", z.object({ notes: z.array(WeekNoteSchema) })),
      400: { description: "The week is not an ISO week id" },
    },
  }),
  async (c) => {
    const notes = await listWeekNotes(c.get("householdId"), c.req.valid("param").week);

    return c.json({ notes: notes.map(toResource) }, 200);
  },
);

weekNotesRoutes.openapi(
  createRoute({
    method: "post",
    path: "/weeks/{week}/notes",
    summary: "Add a note to a week",
    description:
      "The server assigns the id, so a retried request can add the note twice. The duplicate is " +
      "visible in the list and can be deleted.",
    request: {
      params: WeekParam,
      body: jsonBody(
        z
          .object({
            date: z.string().nullish().openapi({ description: "Omit for any day" }),
            body: z.string(),
          })
          .openapi("WeekNoteInput", {
            example: { date: "2026-10-15", body: "Soccer until 7" },
          }),
      ),
    },
    responses: {
      200: ok("The note", WeekNoteSchema),
      400: { description: "The week is invalid, the date is outside it, or the body is blank" },
    },
  }),
  async (c) => {
    const { week } = c.req.valid("param");
    const note = await addWeekNote(c.get("householdId"), week, c.req.valid("json"));

    return c.json(toResource(note), 200);
  },
);

weekNotesRoutes.openapi(
  createRoute({
    method: "patch",
    path: "/weeks/{week}/notes/{note}",
    summary: "Edit a note's text or day",
    description:
      "A note's week is fixed, so there is no week field. To move a note, delete it and add it " +
      "to the other week. A masked `date` left out of the body clears it to any day.",
    request: {
      params: NoteParam,
      query: z.object({
        updateMask: z
          .string()
          .min(1)
          .openapi({ example: "body,date", description: "Comma-separated field names" }),
      }),
      body: jsonBody(NotePatchSchema),
    },
    responses: {
      200: ok("The note", WeekNoteSchema),
      400: { description: "The mask, week, date or body is invalid" },
      404: { description: "No such note in this week" },
    },
  }),
  async (c) => {
    const { week, note } = c.req.valid("param");
    const { updateMask } = c.req.valid("query");
    const patch = c.req.valid("json");
    const fields = maskFields(updateMask, NotePatchSchema);
    const update: WeekNoteUpdate = {};

    if (fields.includes("date")) {
      update.date = patch.date ?? null;
    }

    if (fields.includes("body")) {
      update.body = patch.body ?? "";
    }

    return c.json(toResource(await updateWeekNote(c.get("householdId"), week, note, update)), 200);
  },
);

weekNotesRoutes.openapi(
  createRoute({
    method: "delete",
    path: "/weeks/{week}/notes/{note}",
    summary: "Delete a note",
    request: { params: NoteParam },
    responses: {
      200: DELETED,
      400: { description: "The week is not an ISO week id" },
      404: { description: "No such note in this week" },
    },
  }),
  async (c) => {
    const { week, note } = c.req.valid("param");

    await deleteWeekNote(c.get("householdId"), week, note);

    return c.json({}, 200);
  },
);
