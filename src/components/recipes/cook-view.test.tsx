// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { unlockChime } from "@/lib/chime";

import { CookView, type CookIngredient, type CookRecipe } from "./cook-view";

const scale = vi.fn();
const request = vi.fn();
const release = vi.fn();
const setNotes = vi.fn();

vi.mock("@/lib/chime", () => ({ unlockChime: vi.fn() }));

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

vi.mock("@/lib/trpc/client", () => ({
  useTRPC: () => ({
    recipes: {
      scale: {
        queryOptions: (input: { targetServings: number }) => ({
          queryKey: ["scale", input.targetServings],
          queryFn: () => scale(input),
        }),
      },
      setRating: { mutationOptions: () => ({ mutationFn: vi.fn() }) },
      setNotes: { mutationOptions: () => ({ mutationFn: setNotes }) },
      setPrepAhead: { mutationOptions: () => ({ mutationFn: vi.fn() }) },
    },
  }),
}));

const RECIPE: CookRecipe = {
  recipeId: "fajitas",
  title: "Chicken Fajitas",
  baseServings: 8,
  totalMin: 30,
  sourceUrl: "https://example.com/fajitas",
  imageUrl: null,
  rating: null,
  notes: [],
  prepAhead: [],
  instructions: ["Slice the peppers.", "Sear the chicken.", "Warm the tortillas."],
  ingredients: [
    {
      id: "a",
      name: "chicken breast",
      quantity: 1.5,
      unit: "lb",
      notes: "sliced",
      scaling: "linear",
      group: null,
    },
    {
      id: "b",
      name: "salt",
      quantity: null,
      unit: null,
      notes: "to taste",
      scaling: "seasoning",
      group: null,
    },
  ],
};

const GROUPED: CookIngredient[] = [
  { id: "a", name: "cod", quantity: 1, unit: "lb", notes: null, scaling: "linear", group: null },
  {
    id: "b",
    name: "cabbage",
    quantity: 2,
    unit: "cup",
    notes: null,
    scaling: "linear",
    group: "for the slaw",
  },
  {
    id: "c",
    name: "mayonnaise",
    quantity: 0.25,
    unit: "cup",
    notes: null,
    scaling: "linear",
    group: "for the slaw",
  },
  {
    id: "d",
    name: "lime",
    quantity: 1,
    unit: "ea",
    notes: null,
    scaling: "linear",
    group: "sauce",
  },
];

function renderCook(recipe: Partial<CookRecipe> = {}) {
  const user = userEvent.setup();

  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <CookView recipe={{ ...RECIPE, ...recipe }} />
    </QueryClientProvider>,
  );

  return user;
}

beforeEach(() => {
  scale.mockReset();
  request.mockReset().mockResolvedValue({ release });
  release.mockReset().mockResolvedValue(undefined);
  setNotes.mockReset().mockResolvedValue({});

  Object.defineProperty(navigator, "wakeLock", {
    value: { request },
    configurable: true,
    writable: true,
  });
});

afterEach(cleanup);

// The meta line has no role of its own, so it is read as the paragraph following the title.
function metaLine() {
  const sibling = screen.getByRole("heading", { level: 1 }).nextElementSibling;

  return sibling?.tagName === "P" ? sibling.textContent : null;
}

describe("the cook view meta line", () => {
  it("shows the recipe's photo", () => {
    renderCook({ imageUrl: "https://example.test/fajitas.jpg" });

    expect(screen.getByRole("img", { name: "Chicken Fajitas" })).toHaveAttribute(
      "src",
      "https://example.test/fajitas.jpg",
    );
  });

  it("separates the time from the source link when both are known", () => {
    renderCook();

    expect(metaLine()).toBe("30 min · source");
  });

  it("shows the time alone, with no dangling separator, when there is no source link", () => {
    renderCook({ sourceUrl: null });

    expect(metaLine()).toBe("30 min");
  });

  it("shows the source link alone, with no leading separator, when there is no time", () => {
    renderCook({ totalMin: null });

    expect(metaLine()).toBe("source");
  });

  it("shows nothing when there is neither a time nor a source link", () => {
    renderCook({ totalMin: null, sourceUrl: null });

    expect(metaLine()).toBeNull();
  });
});

function follows(earlier: HTMLElement, later: HTMLElement) {
  return Boolean(earlier.compareDocumentPosition(later) & Node.DOCUMENT_POSITION_FOLLOWING);
}

describe("view mode", () => {
  it("opens with no rating, notes or prep-ahead controls, and no empty sections", () => {
    renderCook();

    expect(screen.queryByRole("button", { name: /star/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Add(?! timer$)/ })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Notes" })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Prep ahead" })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Rating" })).toBeNull();
  });

  it("shows the rating as read-only stars between the time and the source", () => {
    renderCook({ rating: 4 });

    const meta = screen.getByRole("heading", { level: 1 }).nextElementSibling as HTMLElement;

    expect(meta.textContent).toBe("30 min · Rated 4 of 5 · source");
  });

  it("puts the prep-ahead tasks above the ingredients and the notes after the method", () => {
    renderCook({ prepAhead: ["Marinate overnight."], notes: ["Double the sauce"] });

    const prep = screen.getByRole("list", { name: "Prep ahead" });
    const ingredients = screen.getByRole("heading", { name: "Ingredients" });
    const method = screen.getByRole("list", { name: "Method" });
    const notes = screen.getByRole("list", { name: "Notes" });

    expect(follows(prep, ingredients)).toBe(true);
    expect(follows(method, notes)).toBe(true);
    expect(within(notes).queryByRole("button")).toBeNull();
  });
});

describe("the edit toggle", () => {
  it("switches to edit mode and becomes Done", async () => {
    const user = renderCook();

    await user.click(screen.getByRole("button", { name: "Edit" }));

    expect(screen.getByRole("button", { name: "Done" })).toHaveFocus();
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
  });

  it("shows Rating, Prep ahead and Notes, in that order, above the ingredients", async () => {
    const user = renderCook({ prepAhead: ["Marinate overnight."] });

    await user.click(screen.getByRole("button", { name: "Edit" }));

    const rating = screen.getByRole("heading", { name: "Rating" });
    const prep = screen.getByRole("heading", { name: "Prep ahead" });
    const notes = screen.getByRole("heading", { name: "Notes" });
    const ingredients = screen.getByRole("heading", { name: "Ingredients" });

    expect(follows(rating, prep)).toBe(true);
    expect(follows(prep, notes)).toBe(true);
    expect(follows(notes, ingredients)).toBe(true);
    expect(screen.getAllByRole("button", { name: /star/ })).toHaveLength(5);
    expect(screen.getByRole("button", { name: "Add a note" })).toBeInTheDocument();
  });

  it("hides the read-only stars from the meta line while editing", async () => {
    const user = renderCook({ rating: 4 });

    await user.click(screen.getByRole("button", { name: "Edit" }));

    expect(screen.queryByText("Rated 4 of 5")).toBeNull();
  });

  it("goes back to view mode on Done", async () => {
    const user = renderCook();

    await user.click(screen.getByRole("button", { name: "Edit" }));
    await user.click(screen.getByRole("button", { name: "Done" }));

    expect(screen.getByRole("button", { name: "Edit" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Rating" })).toBeNull();
    expect(setNotes).not.toHaveBeenCalled();
  });

  it("saves a draft left open when Done is tapped", async () => {
    const user = renderCook({ notes: ["Double the sauce"] });

    await user.click(screen.getByRole("button", { name: "Edit" }));
    await user.click(screen.getByRole("button", { name: "Add a note" }));
    await user.type(screen.getByRole("textbox", { name: "New note" }), "Warm the tortillas");
    await user.click(screen.getByRole("button", { name: "Done" }));

    expect(await screen.findByRole("button", { name: "Edit" })).toBeInTheDocument();
    expect(setNotes.mock.calls[0][0]).toEqual({
      recipeId: "fajitas",
      notes: ["Double the sauce", "Warm the tortillas"],
    });
  });

  it("stays in edit mode, with the error and the draft, when that save fails", async () => {
    setNotes.mockRejectedValue(new Error("offline"));
    const user = renderCook();

    await user.click(screen.getByRole("button", { name: "Edit" }));
    await user.click(screen.getByRole("button", { name: "Add a note" }));
    await user.type(screen.getByRole("textbox", { name: "New note" }), "Warm the tortillas");
    await user.click(screen.getByRole("button", { name: "Done" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Could not save that note.");
    expect(screen.getByRole("button", { name: "Done" })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "New note" })).toHaveValue("Warm the tortillas");
  });

  it("is a 44px target in both modes", async () => {
    const user = renderCook();

    expect(screen.getByRole("button", { name: "Edit" })).toHaveClass("min-h-11", "min-w-11");
    await user.click(screen.getByRole("button", { name: "Edit" }));
    expect(screen.getByRole("button", { name: "Done" })).toHaveClass("min-h-11", "min-w-11");
  });

  it("opens in view mode again on the next visit", async () => {
    const user = renderCook();

    await user.click(screen.getByRole("button", { name: "Edit" }));
    cleanup();
    renderCook();

    expect(screen.getByRole("button", { name: "Edit" })).toBeInTheDocument();
  });
});

describe("the cook view", () => {
  it("renders quantities as fractions", () => {
    renderCook();

    expect(screen.getByText("1½ lb")).toBeInTheDocument();
  });

  it("shows every step at once, numbered in order", () => {
    renderCook();

    const method = screen.getByRole("list", { name: "Method" });

    expect(
      within(method)
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual(["1Slice the peppers.", "2Sear the chicken.", "3Warm the tortillas."]);
  });

  it("renders a repeated step twice, without colliding keys", () => {
    // `pizza` in the real library says "Rest" twice. Keying on the text renders identically, so
    // React's duplicate-key warning is the only observable difference — without asserting on it,
    // this test passes against the bug it exists to catch.
    const warn = vi.spyOn(console, "error").mockImplementation(() => {});

    renderCook({ instructions: ["Rest", "Shape the dough.", "Rest"] });

    const method = screen.getByRole("list", { name: "Method" });

    expect(
      within(method)
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual(["1Rest", "2Shape the dough.", "3Rest"]);

    const warnings = warn.mock.calls.map((call) => String(call[0])).join(" ");

    warn.mockRestore();

    expect(warnings).not.toContain("same key");
  });

  it("shows a marked step amount as a fraction, without its braces", () => {
    renderCook({ instructions: ["Rub {1 1/2 tbsp} chili powder over the chicken."] });

    expect(screen.getByRole("list", { name: "Method" })).toHaveTextContent(
      "1Rub 1½ tbsp chili powder over the chicken.",
    );
  });

  it("shows a linked step amount without its link", () => {
    renderCook({ instructions: ["Rub {1 1/2 tbsp|chili powder} over the chicken."] });

    expect(screen.getByRole("list", { name: "Method" })).toHaveTextContent(
      "1Rub 1½ tbsp over the chicken.",
    );
  });

  it("scales a marked step amount along with the ingredients", async () => {
    scale.mockResolvedValue({
      ingredients: [{ name: "chicken breast", quantity: 3, unit: "lb", notes: null, group: null }],
      instructions: [["Rub ", { quantity: 3, unit: "tbsp" }, " chili powder over the chicken."]],
    });

    const user = renderCook({ instructions: ["Rub {1 1/2 tbsp} chili powder over the chicken."] });

    await user.click(screen.getByRole("button", { name: "Scale up" }));

    await waitFor(() => {
      expect(screen.getByRole("list", { name: "Method" })).toHaveTextContent(
        "1Rub 3 tbsp chili powder over the chicken.",
      );
    });
  });

  it("marks the steps stale while it scales, as it does the ingredients", async () => {
    scale.mockImplementation(() => new Promise(() => {}));

    const user = renderCook({ instructions: ["Rub {1 1/2 tbsp} chili powder over the chicken."] });

    await user.click(screen.getByRole("button", { name: "Scale up" }));

    expect(screen.getByRole("list", { name: "Method" })).toHaveAttribute("aria-busy", "true");
  });

  it("leaves steps with nothing to scale undimmed while it scales", async () => {
    scale.mockImplementation(() => new Promise(() => {}));

    const user = renderCook();

    await user.click(screen.getByRole("button", { name: "Scale up" }));

    expect(screen.getByRole("list", { name: "Method" })).toHaveAttribute("aria-busy", "false");
  });

  it("does not call the API while the servings are the stored ones", () => {
    renderCook();

    expect(scale).not.toHaveBeenCalled();
  });

  it("scales through the API once a different count is asked for", async () => {
    scale.mockResolvedValue({
      ingredients: [
        { name: "chicken breast", quantity: 1.6875, unit: "lb", notes: "sliced", group: null },
      ],
    });

    const user = renderCook();

    await user.click(screen.getByRole("button", { name: "Scale up" }));

    await waitFor(() => {
      expect(scale).toHaveBeenCalledWith({ recipeId: "fajitas", targetServings: 12 });
    });
  });

  it("says the amounts are stale while it scales, rather than showing them as the new count", async () => {
    // Never settles, so this is the screen mid-scale.
    scale.mockImplementation(() => new Promise(() => {}));

    const user = renderCook();

    await user.click(screen.getByRole("button", { name: "Scale up" }));

    expect(screen.getByText(/still for 8, scaling/)).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Ingredients" })).toHaveAttribute("aria-busy", "true");
  });

  it("drops the warning once the scaled amounts arrive", async () => {
    scale.mockResolvedValue({
      ingredients: [
        { name: "chicken breast", quantity: 1.6875, unit: "lb", notes: null, group: null },
      ],
    });

    const user = renderCook();

    await user.click(screen.getByRole("button", { name: "Scale up" }));

    await waitFor(() => {
      expect(screen.queryByText(/still for 8, scaling/)).toBeNull();
    });

    expect(screen.getByRole("list", { name: "Ingredients" })).toHaveAttribute("aria-busy", "false");
  });

  it("keeps the stored amounts when scaling fails, and says so", async () => {
    scale.mockRejectedValue(new Error("nope"));

    const user = renderCook();

    await user.click(screen.getByRole("button", { name: "Scale up" }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(/Could not scale/);
    });

    expect(screen.getByText("1½ lb")).toBeInTheDocument();
  });

  it("drops the stale warning and the dimming once scaling fails", async () => {
    scale.mockRejectedValue(new Error("nope"));

    const user = renderCook();

    await user.click(screen.getByRole("button", { name: "Scale up" }));
    await screen.findByRole("alert");

    expect(screen.queryByText(/still for 8, scaling/)).toBeNull();
    expect(screen.getByRole("list", { name: "Ingredients" })).toHaveAttribute("aria-busy", "false");
  });

  it("starts at the stored count and 1× scale, with no scale line", () => {
    renderCook();

    expect(screen.getByRole("status")).toHaveTextContent("8 servings, 1× scale");
    expect(screen.queryByText(/× ·/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Reset scale" })).toBeNull();
  });

  it("puts the stepper in the Ingredients heading row, with no separate Servings section", () => {
    renderCook();

    const row = screen.getByRole("heading", { name: "Ingredients" }).parentElement as HTMLElement;

    expect(within(row).getByRole("group", { name: "Servings" })).toBeInTheDocument();
    expect(within(row).getByRole("button", { name: "Scale up" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Servings" })).toBeNull();
  });

  it("shows the scale and a reset only while scaled", async () => {
    scale.mockResolvedValue({ ingredients: [], instructions: [] });

    const user = renderCook();

    await user.click(screen.getByRole("button", { name: "Scale up" }));

    expect(screen.getByText("1½× ·")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Reset scale" }));

    expect(screen.queryByText(/× ·/)).toBeNull();
  });

  it("steps by half the recipe in both directions", async () => {
    scale.mockResolvedValue({ ingredients: [], instructions: [] });

    const user = renderCook();

    await user.click(screen.getByRole("button", { name: "Scale up" }));

    expect(screen.getByRole("status")).toHaveTextContent("12 servings, 1½× scale");

    await user.click(screen.getByRole("button", { name: "Scale up" }));

    expect(screen.getByRole("status")).toHaveTextContent("16 servings, 2× scale");

    await user.click(screen.getByRole("button", { name: "Scale down" }));
    await user.click(screen.getByRole("button", { name: "Scale down" }));
    await user.click(screen.getByRole("button", { name: "Scale down" }));

    expect(screen.getByRole("status")).toHaveTextContent("4 servings, ½× scale");
  });

  it("halves an odd count to a half serving", async () => {
    scale.mockResolvedValue({ ingredients: [], instructions: [] });

    const user = renderCook({ baseServings: 5 });

    await user.click(screen.getByRole("button", { name: "Scale down" }));

    expect(screen.getByRole("status")).toHaveTextContent("2½ servings, ½× scale");

    await waitFor(() => {
      expect(scale).toHaveBeenCalledWith({ recipeId: "fajitas", targetServings: 2.5 });
    });
  });

  it("will not go below ½×, and says serving for half of one", async () => {
    scale.mockResolvedValue({ ingredients: [], instructions: [] });

    const user = renderCook({ baseServings: 1 });

    await user.click(screen.getByRole("button", { name: "Scale down" }));

    expect(screen.getByRole("status")).toHaveTextContent("½ serving, ½× scale");
    expect(screen.getByRole("button", { name: "Scale down" })).toBeDisabled();
  });

  it("stops before the 500-serving cap", async () => {
    scale.mockResolvedValue({ ingredients: [], instructions: [] });

    const user = renderCook({ baseServings: 200 });

    expect(screen.getByRole("button", { name: "Scale up" })).toBeEnabled();

    await user.click(screen.getByRole("button", { name: "Scale up" }));
    await user.click(screen.getByRole("button", { name: "Scale up" }));
    await user.click(screen.getByRole("button", { name: "Scale up" }));

    expect(screen.getByRole("status")).toHaveTextContent("500 servings");
    expect(screen.getByRole("button", { name: "Scale up" })).toBeDisabled();
  });

  it("will not scale a recipe stored past the cap down to a count still past it", () => {
    renderCook({ baseServings: 1200 });

    expect(screen.getByRole("button", { name: "Scale down" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Scale up" })).toBeDisabled();
  });

  it("goes back to the stored amounts on reset, without another request", async () => {
    scale.mockResolvedValue({
      ingredients: [{ name: "chicken breast", quantity: 3, unit: "lb", notes: null, group: null }],
    });

    const user = renderCook();

    await user.click(screen.getByRole("button", { name: "Scale up" }));
    await screen.findByText("3 lb");
    await user.click(screen.getByRole("button", { name: "Reset scale" }));

    expect(screen.getByText("1½ lb")).toBeInTheDocument();
    expect(scale).toHaveBeenCalledTimes(1);
  });

  it("holds a wake lock while it is open, and releases it on the way out", async () => {
    const { unmount } = render(
      <QueryClientProvider client={new QueryClient()}>
        <CookView recipe={RECIPE} />
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(request).toHaveBeenCalledWith("screen");
    });

    unmount();

    await waitFor(() => {
      expect(release).toHaveBeenCalled();
    });
  });

  it("renders on a browser with no wake lock support", () => {
    // Deleted, not set to undefined: the guard tests `"wakeLock" in navigator`, and an undefined
    // value still satisfies that. Safari only shipped this in 16.4.
    // @ts-expect-error -- removing an optional platform API is the point of the test.
    delete navigator.wakeLock;

    expect("wakeLock" in navigator).toBe(false);
    expect(() => renderCook()).not.toThrow();
    expect(screen.getByText("Chicken Fajitas")).toBeInTheDocument();
  });

  it("shows the prep-ahead tasks above the steps", () => {
    renderCook({ prepAhead: ["Marinate the chicken overnight."] });

    const prep = screen.getByRole("list", { name: "Prep ahead" });
    const method = screen.getByRole("list", { name: "Method" });

    expect(prep).toHaveTextContent("Marinate the chicken overnight.");
    expect(prep.compareDocumentPosition(method) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("renders a recipe with no steps at all", () => {
    renderCook({ instructions: [] });

    expect(screen.queryByRole("list", { name: "Method" })).toBeNull();
    expect(screen.getByText("chicken breast")).toBeInTheDocument();
  });
});

describe("the curve note while scaled", () => {
  const NOTE = "Spices and leavening scale by less than the servings";
  const cumin = {
    id: "c",
    name: "cumin",
    quantity: 1,
    unit: "tsp",
    notes: null,
    scaling: "seasoning" as const,
    group: null,
  };

  async function scaleBy(user: ReturnType<typeof renderCook>, button: string) {
    await user.click(screen.getByRole("button", { name: button }));
    await waitFor(() => {
      expect(screen.queryByText(/scaling…/)).toBeNull();
    });
  }

  beforeEach(() => {
    scale.mockResolvedValue({ ingredients: [], instructions: [] });
  });

  it("is hidden at the stored servings", () => {
    renderCook({ ingredients: [...RECIPE.ingredients, cumin] });

    expect(screen.queryByText(NOTE)).not.toBeInTheDocument();
  });

  it.each(["seasoning", "leavening"] as const)(
    "shows once scaled up when a %s ingredient has a quantity",
    async (scaling) => {
      const user = renderCook({ ingredients: [...RECIPE.ingredients, { ...cumin, scaling }] });

      await scaleBy(user, "Scale up");

      expect(screen.getByText(NOTE)).toBeInTheDocument();
    },
  );

  it("is hidden until the scaled amounts arrive", async () => {
    scale.mockImplementation(() => new Promise(() => {}));

    const user = renderCook({ ingredients: [...RECIPE.ingredients, cumin] });

    await user.click(screen.getByRole("button", { name: "Scale up" }));

    expect(screen.queryByText(NOTE)).not.toBeInTheDocument();
  });

  it("is hidden when scaling fails and the stored amounts stay", async () => {
    scale.mockRejectedValue(new Error("nope"));

    const user = renderCook({ ingredients: [...RECIPE.ingredients, cumin] });

    await user.click(screen.getByRole("button", { name: "Scale up" }));
    await screen.findByRole("alert");

    expect(screen.queryByText(NOTE)).not.toBeInTheDocument();
  });

  it("is hidden when scaled down, where every kind is linear", async () => {
    const user = renderCook({ ingredients: [...RECIPE.ingredients, cumin] });

    await scaleBy(user, "Scale down");

    expect(screen.queryByText(NOTE)).not.toBeInTheDocument();
  });

  it("is hidden when the only seasoning is to taste", async () => {
    const user = renderCook();

    await scaleBy(user, "Scale up");

    expect(screen.queryByText(NOTE)).not.toBeInTheDocument();
  });

  it("is hidden when nothing scaled up is a seasoning or leavening", async () => {
    const user = renderCook({ ingredients: [{ ...cumin, scaling: "whole" }] });

    await scaleBy(user, "Scale up");

    expect(screen.queryByText(NOTE)).not.toBeInTheDocument();
  });
});

describe("crossing off ingredients", () => {
  it("exposes each ingredient row as a checkbox labeled by the ingredient name", () => {
    renderCook();

    const list = screen.getByRole("list", { name: "Ingredients" });

    expect(within(list).getByRole("checkbox", { name: /^chicken breast/ })).not.toBeChecked();
    expect(within(list).getByRole("checkbox", { name: /^salt/ })).not.toBeChecked();
  });

  it("toggles a row from a tap anywhere on it, and strikes through its name and quantity", async () => {
    const user = renderCook();

    await user.click(screen.getByText("1½ lb"));

    expect(screen.getByRole("checkbox", { name: /^chicken breast/ })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: /^salt/ })).not.toBeChecked();
    expect(screen.getByText("chicken breast")).toHaveClass("line-through", "text-muted-foreground");
    expect(screen.getByText("1½ lb")).toHaveClass("line-through", "text-muted-foreground");

    await user.click(screen.getByText("chicken breast"));

    expect(screen.getByRole("checkbox", { name: /^chicken breast/ })).not.toBeChecked();
    expect(screen.getByText("1½ lb")).not.toHaveClass("line-through");
  });

  it("keeps a row checked when the serving count changes", async () => {
    // Scaled rows get new ids, so state keyed on the id would be lost here.
    scale.mockResolvedValue({
      ingredients: [
        { name: "chicken breast", quantity: 1.6875, unit: "lb", notes: "sliced", group: null },
        { name: "salt", quantity: null, unit: null, notes: "to taste", group: null },
      ],
    });

    const user = renderCook();

    await user.click(screen.getByRole("checkbox", { name: /^salt/ }));
    await user.click(screen.getByRole("button", { name: "Scale up" }));

    await waitFor(() => {
      expect(screen.queryByText("1½ lb")).toBeNull();
    });

    expect(screen.getByRole("checkbox", { name: /^salt/ })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: /^chicken breast/ })).not.toBeChecked();
  });

  it("shows every row unchecked after navigating away and back", async () => {
    const user = renderCook();

    await user.click(screen.getByRole("checkbox", { name: /^salt/ }));
    cleanup();
    renderCook();

    expect(screen.getByRole("checkbox", { name: /^salt/ })).not.toBeChecked();
  });

  it("makes no network request on toggle", async () => {
    const fetch = vi.spyOn(globalThis, "fetch");
    const user = renderCook();

    await user.click(screen.getByRole("checkbox", { name: /^chicken breast/ }));

    expect(fetch).not.toHaveBeenCalled();
    expect(scale).not.toHaveBeenCalled();

    fetch.mockRestore();
  });
});

describe("ingredient groups", () => {
  it("shows a recipe with no groups as one list with no group headings", () => {
    renderCook();

    const section = screen.getByRole("region", { name: "Ingredients" });

    expect(within(section).getAllByRole("list")).toHaveLength(1);
    expect(within(section).queryAllByRole("heading", { level: 3 })).toHaveLength(0);
  });

  it("shows ungrouped ingredients first with no heading, then each group under its name", () => {
    renderCook({ ingredients: GROUPED });

    const section = screen.getByRole("region", { name: "Ingredients" });

    expect(
      within(section)
        .getAllByRole("heading", { level: 3 })
        .map((heading) => heading.textContent),
    ).toEqual(["For the Slaw", "Sauce"]);
    expect(within(section).getByRole("list", { name: "Ingredients" })).toHaveTextContent("cod");
    expect(within(section).getByRole("list", { name: "Ingredients" })).not.toHaveTextContent(
      "cabbage",
    );

    const slaw = within(section).getByRole("list", { name: "For the Slaw" });

    expect(within(slaw).getAllByRole("checkbox")).toHaveLength(2);
    expect(slaw).toHaveTextContent("cabbage");
    expect(slaw).toHaveTextContent("mayonnaise");
    expect(within(section).getByRole("list", { name: "Sauce" })).toHaveTextContent("lime");
  });

  it("drops the ungrouped list when every ingredient has a group", () => {
    renderCook({ ingredients: GROUPED.slice(1) });

    expect(screen.queryByRole("list", { name: "Ingredients" })).toBeNull();
    expect(screen.getByRole("list", { name: "For the Slaw" })).toBeInTheDocument();
  });

  it("crosses off one ingredient at a time across groups", async () => {
    const user = renderCook({ ingredients: GROUPED });

    await user.click(screen.getByRole("checkbox", { name: /^mayonnaise/ }));

    expect(screen.getByRole("checkbox", { name: /^mayonnaise/ })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: /^cabbage/ })).not.toBeChecked();
    expect(screen.getByRole("checkbox", { name: /^cod/ })).not.toBeChecked();
    expect(screen.getByRole("checkbox", { name: /^lime/ })).not.toBeChecked();
  });

  it("keeps each scaled ingredient under its group, and its row checked", async () => {
    scale.mockResolvedValue({
      ingredients: GROUPED.map(({ id: _id, ...ingredient }) => ({
        ...ingredient,
        quantity: ingredient.quantity === null ? null : ingredient.quantity * 1.5,
      })),
      instructions: [],
    });

    const user = renderCook({ baseServings: 4, ingredients: GROUPED });

    await user.click(screen.getByRole("checkbox", { name: /^lime/ }));
    await user.click(screen.getByRole("button", { name: "Scale up" }));

    await waitFor(() => {
      expect(screen.getByRole("list", { name: "Sauce" })).toHaveTextContent("1½ ea");
    });

    expect(screen.getByRole("list", { name: "For the Slaw" })).toHaveTextContent("3 cup");
    expect(screen.getByRole("list", { name: "Ingredients" })).toHaveTextContent("cod");
    expect(screen.getByRole("checkbox", { name: /^lime/ })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: /^cabbage/ })).not.toBeChecked();
  });
});

describe("timers", () => {
  afterEach(() => window.localStorage.clear());

  function stored() {
    return JSON.parse(window.localStorage.getItem("timers") ?? "[]");
  }

  it("starts a timer from a time in a step, named for the step and the recipe", async () => {
    const user = renderCook({ instructions: ["Slice.", "Bake 20–25 minutes until golden."] });
    const before = Date.now();

    await user.click(screen.getByRole("button", { name: "Start timer: 20–25 minutes" }));

    const [timer] = stored();

    expect(timer.label).toBe("Step 2 · Chicken Fajitas");
    expect(timer.endsAt).toBeGreaterThanOrEqual(before + 1_200_000);
    expect(timer.endsAt).toBeLessThanOrEqual(Date.now() + 1_200_000);
    expect(screen.getByRole("button", { name: "Timer running: 20–25 minutes" })).toBeVisible();
  });

  it("unlocks sound on the tap that starts a timer", async () => {
    vi.mocked(unlockChime).mockClear();
    const user = renderCook({ instructions: ["Bake 20 minutes."] });

    await user.click(screen.getByRole("button", { name: "Start timer: 20 minutes" }));

    expect(unlockChime).toHaveBeenCalledOnce();
  });

  it("gives the same time in one step its own timer each", async () => {
    const user = renderCook({ instructions: ["Sear 3 minutes, flip, sear 3 minutes."] });

    await user.click(screen.getAllByRole("button", { name: "Start timer: 3 minutes" })[0]);
    await user.click(screen.getByRole("button", { name: "Start timer: 3 minutes" }));

    expect(stored()).toHaveLength(2);
  });

  it("keeps a step's timer running through a change of servings", async () => {
    scale.mockResolvedValue({
      ingredients: [],
      instructions: [["Add ", { quantity: 3, unit: "lb" }, " beef and cook 5 minutes."]],
    });
    const user = renderCook({ instructions: ["Add {2 lb} beef and cook 5 minutes."] });

    await user.click(screen.getByRole("button", { name: "Start timer: 5 minutes" }));
    await user.click(screen.getByRole("button", { name: "Scale up" }));

    expect(await screen.findByText("3 lb")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Timer running: 5 minutes" })).toBeVisible();
    expect(stored()).toHaveLength(1);
  });

  it("adds a named timer by hand", async () => {
    const user = renderCook();
    const before = Date.now();

    await user.click(screen.getByRole("button", { name: "Add timer" }));
    await user.type(screen.getByRole("spinbutton", { name: "Minutes" }), "18");
    await user.type(screen.getByRole("textbox", { name: "Name (optional)" }), "Rice");
    await user.click(screen.getByRole("button", { name: "Start" }));

    expect(stored()).toMatchObject([{ label: "Rice" }]);
    expect(stored()[0].endsAt).toBeGreaterThanOrEqual(before + 18 * 60_000);
    expect(stored()[0].endsAt).toBeLessThanOrEqual(Date.now() + 18 * 60_000);
    expect(screen.queryByRole("spinbutton", { name: "Minutes" })).toBeNull();
  });

  it("calls a timer added without a name Timer", async () => {
    const user = renderCook();

    await user.click(screen.getByRole("button", { name: "Add timer" }));
    await user.type(screen.getByRole("spinbutton", { name: "Minutes" }), "5{Enter}");

    expect(stored()).toMatchObject([{ label: "Timer" }]);
  });
});
