// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { type DraftHandle, NoteList, RecipeNotes, RecipePrepAhead } from "./recipe-notes";

const setNotes = vi.fn();
const setPrepAhead = vi.fn();
const refresh = vi.fn();

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/lib/trpc/client", () => ({
  useTRPC: () => ({
    recipes: {
      setNotes: { mutationOptions: () => ({ mutationFn: setNotes }) },
      setPrepAhead: { mutationOptions: () => ({ mutationFn: setPrepAhead }) },
    },
  }),
}));

const NOTES = ["Use a rotisserie chicken", "Double the sauce"];

function setup(notes: string[] = NOTES) {
  const user = userEvent.setup();
  const onSave = vi.fn<(next: string[]) => Promise<void>>().mockResolvedValue(undefined);
  const view = render(<NoteList notes={notes} editing onSave={onSave} />);

  return {
    user,
    onSave,
    rerender: (next: string[]) => view.rerender(<NoteList notes={next} editing onSave={onSave} />),
  };
}

function note(text: string) {
  return within(screen.getByRole("list", { name: "Notes" })).getByRole("button", { name: text });
}

afterEach(() => {
  cleanup();
});

describe("NoteList", () => {
  it("shows one row per note, keeping line breaks", () => {
    setup(["Use a rotisserie chicken", "Sear in batches.\nDon't crowd the pan."]);

    const rows = within(screen.getByRole("list", { name: "Notes" })).getAllByRole("listitem");

    expect(rows).toHaveLength(2);

    const multiline = within(rows[1]).getByRole("button", { name: /^Sear in batches/ });

    expect(multiline.textContent).toBe("Sear in batches.\nDon't crowd the pan.");
    expect(multiline).toHaveClass("whitespace-pre-line");
  });

  it("reads 'No notes' with no notes, and still offers + Add", () => {
    setup([]);

    expect(screen.getByText("No notes")).toHaveClass("text-muted-foreground");
    expect(screen.queryByRole("list", { name: "Notes" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add a note" })).toBeInTheDocument();
  });

  it("tells a screen reader how to edit a note", () => {
    setup();

    expect(note("Use a rotisserie chicken")).toHaveAccessibleDescription(
      "Tap or press Enter to edit.",
    );
  });

  it("adds a note from + Add, at the end, without splitting on commas", async () => {
    const { user, onSave } = setup();

    await user.click(screen.getByRole("button", { name: "Add a note" }));
    await user.type(screen.getByRole("textbox", { name: "New note" }), "Salt, then pepper");
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(onSave).toHaveBeenCalledExactlyOnceWith([...NOTES, "Salt, then pepper"]);
    await waitFor(() =>
      expect(screen.queryByRole("textbox", { name: "New note" })).not.toBeInTheDocument(),
    );
    expect(screen.getByRole("button", { name: "Add a note" })).toHaveFocus();
  });

  it("puts a line break in the note on Enter instead of saving", async () => {
    const { user, onSave } = setup();

    await user.click(screen.getByRole("button", { name: "Add a note" }));
    await user.type(
      screen.getByRole("textbox", { name: "New note" }),
      "Sear in batches.{Enter}Rest",
    );

    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByRole("textbox", { name: "New note" })).toHaveValue("Sear in batches.\nRest");
  });

  it("closes the add form without saving when the note is blank", async () => {
    const { user, onSave } = setup();

    await user.click(screen.getByRole("button", { name: "Add a note" }));
    await user.type(screen.getByRole("textbox", { name: "New note" }), "   ");
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(onSave).not.toHaveBeenCalled();
    expect(screen.queryByRole("textbox", { name: "New note" })).not.toBeInTheDocument();
  });

  it("keeps what was typed and shows an alert when adding fails", async () => {
    const { user, onSave } = setup();

    onSave.mockRejectedValueOnce(new Error("offline"));
    await user.click(screen.getByRole("button", { name: "Add a note" }));
    await user.type(screen.getByRole("textbox", { name: "New note" }), "Warm the tortillas");
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not save that note. Try again.",
    );
    expect(screen.getByRole("textbox", { name: "New note" })).toHaveValue("Warm the tortillas");
  });

  it("deletes a note and focuses the next row", async () => {
    const { user, onSave, rerender } = setup();

    await user.click(screen.getByRole("button", { name: "Remove note: Use a rotisserie chicken" }));

    expect(onSave).toHaveBeenCalledExactlyOnceWith(["Double the sauce"]);

    rerender(["Double the sauce"]);

    expect(note("Double the sauce")).toHaveFocus();
  });

  it("focuses the previous row when the bottom note is deleted, and + Add after the last", async () => {
    const { user, rerender } = setup();

    await user.click(screen.getByRole("button", { name: "Remove note: Double the sauce" }));
    rerender(["Use a rotisserie chicken"]);

    expect(note("Use a rotisserie chicken")).toHaveFocus();

    await user.click(screen.getByRole("button", { name: "Remove note: Use a rotisserie chicken" }));
    rerender([]);

    expect(screen.getByRole("button", { name: "Add a note" })).toHaveFocus();
  });

  it("names a long note by its first 40 characters on the delete button", () => {
    setup(["Brown the beef in two batches so it sears instead of steaming"]);

    expect(
      screen.getByRole("button", {
        name: "Remove note: Brown the beef in two batches so it sear…",
      }),
    ).toBeInTheDocument();
  });

  it("takes no second change while the first is still saving", async () => {
    const { user, onSave } = setup();
    let finish = () => {};

    onSave.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    await user.click(screen.getByRole("button", { name: "Remove note: Use a rotisserie chicken" }));
    await user.click(screen.getByRole("button", { name: "Remove note: Double the sauce" }));

    expect(onSave).toHaveBeenCalledOnce();

    await act(async () => {
      finish();
    });
    await user.click(screen.getByRole("button", { name: "Remove note: Double the sauce" }));

    expect(onSave).toHaveBeenCalledTimes(2);
  });

  it("closes an open edit when another note is deleted, since the rows shift", async () => {
    const { user, onSave, rerender } = setup(["First", "Second", "Third"]);

    await user.click(note("Third"));
    await user.click(screen.getByRole("button", { name: "Remove note: First" }));

    expect(onSave).toHaveBeenCalledExactlyOnceWith(["Second", "Third"]);
    expect(screen.queryByRole("textbox", { name: "Edit note" })).not.toBeInTheDocument();

    rerender(["Second", "Third"]);

    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });

  it("says 'Not deleted — try again' under the row when deleting fails", async () => {
    const { user, onSave } = setup();

    onSave.mockRejectedValueOnce(new Error("offline"));
    await user.click(screen.getByRole("button", { name: "Remove note: Use a rotisserie chicken" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Not deleted — try again");
    expect(note("Use a rotisserie chicken")).toBeInTheDocument();
  });

  it("opens a note for editing on a tap, with its text and the cursor at the end", async () => {
    const { user } = setup();

    await user.click(note("Double the sauce"));

    const field = screen.getByRole("textbox", { name: "Edit note" });

    expect(field).toHaveValue("Double the sauce");
    expect(field).toHaveFocus();
    expect(field).toHaveProperty("selectionStart", "Double the sauce".length);
  });

  it("opens a note for editing with Enter", async () => {
    const { user } = setup();

    note("Double the sauce").focus();
    await user.keyboard("{Enter}");

    expect(screen.getByRole("textbox", { name: "Edit note" })).toHaveValue("Double the sauce");
  });

  it("saves an edit in place", async () => {
    const { user, onSave } = setup();

    await user.click(note("Double the sauce"));
    await user.clear(screen.getByRole("textbox", { name: "Edit note" }));
    await user.type(screen.getByRole("textbox", { name: "Edit note" }), "Triple the sauce");
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(onSave).toHaveBeenCalledExactlyOnceWith([
      "Use a rotisserie chicken",
      "Triple the sauce",
    ]);
    await waitFor(() =>
      expect(screen.queryByRole("textbox", { name: "Edit note" })).not.toBeInTheDocument(),
    );
  });

  it("closes without saving when the edit is unchanged", async () => {
    const { user, onSave } = setup();

    await user.click(note("Double the sauce"));
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(onSave).not.toHaveBeenCalled();
    expect(screen.queryByRole("textbox", { name: "Edit note" })).not.toBeInTheDocument();
  });

  it("closes without saving, keeping the old text, when the edit is blank", async () => {
    const { user, onSave } = setup();

    await user.click(note("Double the sauce"));
    await user.clear(screen.getByRole("textbox", { name: "Edit note" }));
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(onSave).not.toHaveBeenCalled();
    expect(note("Double the sauce")).toBeInTheDocument();
  });

  it("closes on Escape without saving and returns focus to the note", async () => {
    const { user, onSave } = setup();

    note("Double the sauce").focus();
    await user.keyboard("{Enter}");
    await user.type(screen.getByRole("textbox", { name: "Edit note" }), " twice");
    await user.keyboard("{Escape}");

    expect(onSave).not.toHaveBeenCalled();
    expect(screen.queryByRole("textbox", { name: "Edit note" })).not.toBeInTheDocument();
    expect(note("Double the sauce")).toHaveFocus();
  });

  it("returns focus to the note on Cancel", async () => {
    const { user } = setup();

    await user.click(note("Double the sauce"));
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(note("Double the sauce")).toHaveFocus();
  });

  it("keeps the draft and shows an alert when the edit fails", async () => {
    const { user, onSave } = setup();

    onSave.mockRejectedValueOnce(new Error("offline"));
    await user.click(note("Double the sauce"));
    await user.type(screen.getByRole("textbox", { name: "Edit note" }), " twice");
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not save that note. Try again.",
    );
    expect(screen.getByRole("textbox", { name: "Edit note" })).toHaveValue(
      "Double the sauce twice",
    );
  });

  it("closes the add form when a note is opened, and the other way round", async () => {
    const { user } = setup();

    await user.click(screen.getByRole("button", { name: "Add a note" }));
    await user.type(screen.getByRole("textbox", { name: "New note" }), "Dropped");
    await user.click(note("Double the sauce"));

    expect(screen.queryByRole("textbox", { name: "New note" })).not.toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Edit note" })).toHaveValue("Double the sauce");

    await user.click(screen.getByRole("button", { name: "Add a note" }));

    expect(screen.queryByRole("textbox", { name: "Edit note" })).not.toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "New note" })).toHaveValue("");
  });

  it("opening one note closes another's edit", async () => {
    const { user } = setup();

    await user.click(note("Double the sauce"));
    await user.type(screen.getByRole("textbox", { name: "Edit note" }), " twice");
    await user.click(note("Use a rotisserie chicken"));

    expect(screen.getAllByRole("textbox")).toHaveLength(1);
    expect(screen.getByRole("textbox", { name: "Edit note" })).toHaveValue(
      "Use a rotisserie chicken",
    );
  });
});

describe("NoteList read-only", () => {
  it("shows the notes as plain rows, with no controls", () => {
    render(<NoteList notes={NOTES} editing={false} onSave={vi.fn()} />);

    expect(
      within(screen.getByRole("list", { name: "Notes" }))
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual(NOTES);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("renders nothing when there are no notes", () => {
    const { container } = render(<NoteList notes={[]} editing={false} onSave={vi.fn()} />);

    expect(container).toBeEmptyDOMElement();
  });
});

describe("saving a draft from outside the list", () => {
  function setupDraft(
    onSave = vi.fn<(next: string[]) => Promise<void>>().mockResolvedValue(undefined),
  ) {
    const user = userEvent.setup();
    const draft: { current: DraftHandle | null } = { current: null };

    render(<NoteList notes={NOTES} editing draft={draft} onSave={onSave} />);

    return { user, onSave, saveDraft: () => draft.current!.saveDraft() };
  }

  it("resolves true with nothing to save when no form is open", async () => {
    const { onSave, saveDraft } = setupDraft();

    await expect(saveDraft()).resolves.toBe(true);
    expect(onSave).not.toHaveBeenCalled();
  });

  it("saves an open add form's text", async () => {
    const { user, onSave, saveDraft } = setupDraft();

    await user.click(screen.getByRole("button", { name: "Add a note" }));
    await user.type(screen.getByRole("textbox", { name: "New note" }), "Warm the tortillas");

    await expect(saveDraft()).resolves.toBe(true);
    expect(onSave).toHaveBeenCalledWith([...NOTES, "Warm the tortillas"]);
  });

  it("saves an open edit", async () => {
    const { user, onSave, saveDraft } = setupDraft();

    await user.click(note("Double the sauce"));
    await user.clear(screen.getByRole("textbox", { name: "Edit note" }));
    await user.type(screen.getByRole("textbox", { name: "Edit note" }), "Triple the sauce");

    await expect(saveDraft()).resolves.toBe(true);
    expect(onSave).toHaveBeenCalledWith(["Use a rotisserie chicken", "Triple the sauce"]);
  });

  it("resolves false and keeps the draft and the error when the save fails", async () => {
    const { user, saveDraft } = setupDraft(
      vi.fn<(next: string[]) => Promise<void>>().mockRejectedValue(new Error("offline")),
    );

    await user.click(screen.getByRole("button", { name: "Add a note" }));
    await user.type(screen.getByRole("textbox", { name: "New note" }), "Warm the tortillas");

    await expect(saveDraft()).resolves.toBe(false);
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not save that note.");
    expect(screen.getByRole("textbox", { name: "New note" })).toHaveValue("Warm the tortillas");
  });

  it("waits on a save already in flight and reports how it went", async () => {
    let finish: () => void = () => {};
    const { user, onSave, saveDraft } = setupDraft(
      vi.fn<(next: string[]) => Promise<void>>().mockReturnValue(
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
      ),
    );

    await user.click(screen.getByRole("button", { name: "Add a note" }));
    await user.type(screen.getByRole("textbox", { name: "New note" }), "Warm the tortillas");
    await user.click(screen.getByRole("button", { name: "Save" }));

    const saved = saveDraft();

    finish();

    await expect(saved).resolves.toBe(true);
    expect(onSave).toHaveBeenCalledOnce();
  });
});

describe("saving a draft while a delete is in flight", () => {
  it("keeps an open add form, and resolves false, once the delete lands", async () => {
    const user = userEvent.setup();
    const draft: { current: DraftHandle | null } = { current: null };
    let finish: () => void = () => {};
    const onSave = vi.fn<(next: string[]) => Promise<void>>().mockReturnValue(
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
    );

    render(<NoteList notes={NOTES} editing draft={draft} onSave={onSave} />);
    await user.click(screen.getByRole("button", { name: "Add a note" }));
    await user.type(screen.getByRole("textbox", { name: "New note" }), "Warm the tortillas");
    await user.click(screen.getByRole("button", { name: "Remove note: Double the sauce" }));

    const saved = draft.current!.saveDraft();

    await act(async () => {
      finish();
    });

    await expect(saved).resolves.toBe(false);
    expect(onSave).toHaveBeenCalledOnce();
    expect(screen.getByRole("textbox", { name: "New note" })).toHaveValue("Warm the tortillas");
  });
});

describe("RecipeNotes", () => {
  it("saves the whole list for its recipe, then refreshes the page", async () => {
    const user = userEvent.setup();

    setNotes.mockReset().mockResolvedValue({});
    refresh.mockReset();
    render(
      <QueryClientProvider client={new QueryClient()}>
        <RecipeNotes recipeId="fajitas" notes={["Warm the tortillas"]} editing />
      </QueryClientProvider>,
    );

    await user.click(screen.getByRole("button", { name: "Add a note" }));
    await user.type(screen.getByRole("textbox", { name: "New note" }), "Double the sauce");
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    expect(setNotes.mock.calls[0][0]).toEqual({
      recipeId: "fajitas",
      notes: ["Warm the tortillas", "Double the sauce"],
    });
  });
});

describe("RecipePrepAhead", () => {
  function renderPrep(prepAhead: string[]) {
    const user = userEvent.setup();

    setPrepAhead.mockReset().mockResolvedValue({});
    refresh.mockReset();
    const view = render(
      <QueryClientProvider client={new QueryClient()}>
        <RecipePrepAhead recipeId="fajitas" prepAhead={prepAhead} editing />
      </QueryClientProvider>,
    );

    return { user, container: view.container };
  }

  it("shows only an add control, with no empty heading, when there are no tasks", () => {
    const { container } = renderPrep([]);

    expect(screen.queryByRole("heading")).toBeNull();
    expect(screen.queryByRole("list")).toBeNull();
    expect(container).not.toHaveTextContent(/no tasks/i);
    expect(screen.getByRole("button", { name: "Add prep ahead" })).toHaveTextContent(
      "+ Add prep ahead",
    );
  });

  it("shows its tasks under a Prep ahead heading", () => {
    renderPrep(["Marinate the chicken overnight.", "Soak the beans."]);

    expect(screen.getByRole("heading", { name: "Prep ahead" })).toBeInTheDocument();
    expect(
      within(screen.getByRole("list", { name: "Prep ahead" }))
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual(["Marinate the chicken overnight.", "Soak the beans."]);
    expect(screen.getByRole("button", { name: "Add prep ahead" })).toHaveTextContent("+ Add");
  });

  it("adds the first task, saving the list for its recipe, then refreshes the page", async () => {
    const { user } = renderPrep([]);

    await user.click(screen.getByRole("button", { name: "Add prep ahead" }));

    expect(screen.getByRole("heading", { name: "Prep ahead" })).toBeInTheDocument();

    await user.type(
      screen.getByRole("textbox", { name: "New task" }),
      "Marinate the chicken overnight.",
    );
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    expect(setPrepAhead.mock.calls[0][0]).toEqual({
      recipeId: "fajitas",
      prepAhead: ["Marinate the chicken overnight."],
    });
  });

  it("edits a task in place with Enter", async () => {
    const { user } = renderPrep(["Soak the beans."]);

    within(screen.getByRole("list", { name: "Prep ahead" }))
      .getByRole("button", { name: "Soak the beans." })
      .focus();
    await user.keyboard("{Enter}");

    const field = screen.getByRole("textbox", { name: "Edit task" });

    await user.clear(field);
    await user.type(field, "Soak the beans overnight.");
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(setPrepAhead).toHaveBeenCalledOnce());
    expect(setPrepAhead.mock.calls[0][0]).toEqual({
      recipeId: "fajitas",
      prepAhead: ["Soak the beans overnight."],
    });
  });

  it("removes a task by its name", async () => {
    const { user } = renderPrep(["Marinate the chicken overnight.", "Soak the beans."]);

    await user.click(screen.getByRole("button", { name: "Remove task: Soak the beans." }));

    await waitFor(() => expect(setPrepAhead).toHaveBeenCalledOnce());
    expect(setPrepAhead.mock.calls[0][0]).toEqual({
      recipeId: "fajitas",
      prepAhead: ["Marinate the chicken overnight."],
    });
  });

  it("keeps the heading from the save until the refreshed list arrives", async () => {
    const { user } = renderPrep([]);

    await user.click(screen.getByRole("button", { name: "Add prep ahead" }));
    await user.type(screen.getByRole("textbox", { name: "New task" }), "Thaw the shrimp.");
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(screen.queryByRole("textbox")).toBeNull());
    expect(screen.getByRole("heading", { name: "Prep ahead" })).toBeInTheDocument();
  });

  it("hides the heading and focuses the add control once the last task is removed", async () => {
    const user = userEvent.setup();
    const onSave = vi.fn<(next: string[]) => Promise<void>>().mockResolvedValue(undefined);
    const copy = {
      heading: "Prep ahead",
      noun: "task",
      empty: null,
      addEmpty: "+ Add prep ahead",
      addLabel: "Add prep ahead",
      callout: true,
    };
    const view = render(
      <NoteList notes={["Soak the beans."]} copy={copy} editing onSave={onSave} />,
    );

    await user.click(screen.getByRole("button", { name: "Remove task: Soak the beans." }));
    await waitFor(() => expect(onSave).toHaveBeenCalledWith([]));
    view.rerender(<NoteList notes={[]} copy={copy} editing onSave={onSave} />);

    expect(screen.queryByRole("heading")).toBeNull();
    expect(screen.getByRole("button", { name: "Add prep ahead" })).toHaveFocus();
  });

  it("returns focus to the add control when an empty list's add is cancelled", async () => {
    const { user } = renderPrep([]);

    await user.click(screen.getByRole("button", { name: "Add prep ahead" }));
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(screen.queryByRole("heading")).toBeNull();
    expect(screen.getByRole("button", { name: "Add prep ahead" })).toHaveFocus();
  });

  it("says the task, not a note, could not be saved", async () => {
    const { user } = renderPrep([]);

    setPrepAhead.mockRejectedValue(new Error("offline"));
    await user.click(screen.getByRole("button", { name: "Add prep ahead" }));
    await user.type(screen.getByRole("textbox", { name: "New task" }), "Thaw the shrimp.");
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not save that task. Try again.",
    );
  });
});
