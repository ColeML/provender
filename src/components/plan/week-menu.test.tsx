// @vitest-environment jsdom

import type { WeekPlan, WeekPlanDay } from "@server/services/week-plan";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { WeekMenu } from "./week-menu";

const setDay = vi.fn();
const clearDay = vi.fn();
const moveDay = vi.fn();
const refresh = vi.fn();

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

vi.mock("@/lib/trpc/client", () => ({
  useTRPC: () => ({
    plans: {
      setDay: { mutationOptions: () => ({ mutationFn: setDay }) },
      clearDay: { mutationOptions: () => ({ mutationFn: clearDay }) },
      moveDay: { mutationOptions: () => ({ mutationFn: moveDay }) },
    },
  }),
}));

const recipe = (recipeId: string, title: string, costEstimate = 10) => ({
  recipeId,
  title,
  imageUrl: null,
  costEstimate,
  totalMin: 30,
});

const choice = { tags: [], lastPlanned: null };

function day(date: string, overrides: Partial<WeekPlanDay> = {}): WeekPlanDay {
  return {
    date,
    mealSlot: "dinner",
    planned: false,
    servings: null,
    status: "unplanned",
    notes: null,
    main: null,
    side: null,
    extras: [],
    ...overrides,
  };
}

const DATES = [
  "2026-08-31",
  "2026-09-01",
  "2026-09-02",
  "2026-09-03",
  "2026-09-04",
  "2026-09-05",
  "2026-09-06",
];

function renderWeek(week: Partial<WeekPlan> = {}, atDefault = true) {
  const user = userEvent.setup();

  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { mutations: { retry: false } } })}
    >
      <WeekMenu
        week={{
          planId: "2026-W36",
          budgetTarget: 120,
          estimatedCost: 0,
          days: DATES.map((date) => day(date)),
          ...week,
        }}
        recipes={[
          {
            ...recipe("fajitas", "Chicken Fajitas"),
            ...choice,
            tags: ["quick"],
            lastPlanned: "2026-08-03",
          },
          { ...recipe("ziti", "Baked Ziti"), ...choice },
        ]}
        forecast={[{ date: "2026-08-31", high: 91.4, low: 70, conditions: "sunny" }]}
        defaultServings={8}
        today="2026-09-01"
        atDefault={atDefault}
      />
    </QueryClientProvider>,
  );

  return user;
}

beforeEach(() => {
  setDay.mockReset();
  clearDay.mockReset();
  moveDay.mockReset();
  refresh.mockReset();
});

// React holds every optimistic value until all async transitions finish, across tests too, so a
// save left hanging would keep the next test's from reverting.
let release = () => {};

afterEach(() => {
  release();
  cleanup();
  vi.unstubAllGlobals();
});

/** Monday planned with a main, a side and an extra; Tuesday with a main; the rest free. */
const PLANNED = [
  day("2026-08-31", {
    planned: true,
    servings: 6,
    status: "planned",
    notes: "Rain, so the oven.",
    main: recipe("ziti", "Baked Ziti"),
    side: recipe("rice", "Rice"),
    extras: [recipe("cake", "Cake")],
  }),
  day("2026-09-01", {
    planned: true,
    servings: 8,
    status: "planned",
    main: recipe("tacos", "Tacos"),
  }),
  ...DATES.slice(2).map((date) => day(date)),
];

const row = (index: number) =>
  within(within(screen.getByRole("list", { name: "Dinners" })).getAllByRole("listitem")[index]);

describe("the week menu", () => {
  it("gives every date a row that links to its day", () => {
    renderWeek();

    expect(
      within(screen.getByRole("list", { name: "Dinners" }))
        .getAllByRole("link")
        .map((link) => link.getAttribute("href")),
    ).toEqual(DATES.map((date) => `/plan/${date}`));
  });

  it("shows a day's dishes, forecast, servings and notes, and marks today", () => {
    renderWeek({ days: PLANNED });

    expect(
      row(0)
        .getAllByRole("button")
        .map((button) => button.textContent)
        .filter(Boolean),
    ).toEqual(["Baked Ziti 6 servings · 30 min · $30.00 · 91° sunny", "Rice", "Cake"]);
    expect(row(0).getByText("Rain, so the oven.")).toBeInTheDocument();
    expect(screen.getByRole("listitem", { current: "date" })).toHaveTextContent("Tacos");
  });

  it("swaps a dish found by tag, keeping the rest of the day", async () => {
    const user = renderWeek({ days: PLANNED });

    await user.click(row(0).getByRole("button", { name: /^Baked Ziti/ }));
    await user.type(screen.getByRole("searchbox"), "quick");

    const choices = within(screen.getByRole("list", { name: "Recipes" })).getAllByRole("button");

    expect(choices).toHaveLength(1);
    expect(choices[0]).toHaveTextContent("30 min · $10.00 · last planned Aug 3");

    await user.click(choices[0]);

    // TanStack passes its own context as a second argument, so assert on the payload alone.
    expect(setDay.mock.calls[0][0]).toEqual({
      planId: "2026-W36",
      date: "2026-08-31",
      servings: 6,
      status: "planned",
      notes: "Rain, so the oven.",
      main: "fajitas",
      side: "rice",
      extras: ["cake"],
    });
  });

  it("starts each search blank", async () => {
    const user = renderWeek({ days: PLANNED });

    await user.click(row(0).getByRole("button", { name: "Rice" }));
    await user.type(screen.getByRole("searchbox"), "sushi");
    await user.click(screen.getByRole("button", { name: "Close" }));
    await user.click(row(0).getByRole("button", { name: "Rice" }));

    expect(screen.getByRole("searchbox")).toHaveValue("");
  });

  it("sends a move only after an earlier edit has saved, then refreshes", async () => {
    setDay.mockImplementation(() => new Promise<void>((resolve) => (release = resolve)));
    moveDay.mockResolvedValue(undefined);

    const user = renderWeek({ days: PLANNED });

    await user.click(row(1).getByRole("button", { name: /^Tacos/ }));
    await user.click(screen.getByRole("button", { name: /Chicken Fajitas/ }));
    await user.click(row(0).getByRole("button", { name: /Move or clear/ }));
    await user.click(screen.getByRole("button", { name: /Swap with Chicken Fajitas/ }));

    expect(moveDay).not.toHaveBeenCalled();

    release();

    await waitFor(() => expect(moveDay).toHaveBeenCalled());
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(2));
  });

  it("does not offer a dish already on the day, which the server would refuse", async () => {
    const user = renderWeek({ days: PLANNED });

    await user.click(row(0).getByRole("button", { name: "Rice" }));

    expect(screen.getByRole("button", { name: /Chicken Fajitas/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Baked Ziti/ })).not.toBeInTheDocument();
  });

  it("links the current dish to its recipe, and removes it", async () => {
    const user = renderWeek({ days: PLANNED });

    await user.click(row(0).getByRole("button", { name: "Cake" }));

    expect(screen.getByRole("link", { name: "Open recipe" })).toHaveAttribute(
      "href",
      "/recipes/cake",
    );

    await user.click(screen.getByRole("button", { name: "Remove" }));

    expect(setDay.mock.calls[0][0]).toMatchObject({ main: "ziti", side: "rice", extras: [] });
  });

  it.each([
    {
      missing: "main",
      index: 2,
      label: /^Add dinner/,
      expected: { main: "fajitas", servings: 8, status: "planned" },
    },
    { missing: "side", index: 1, label: /^Add a side/, expected: { side: "fajitas" } },
    {
      missing: "nothing",
      index: 0,
      label: /^Add a dish/,
      expected: { extras: ["cake", "fajitas"] },
    },
  ])("fills the next role on a day missing $missing", async ({ index, label, expected }) => {
    const user = renderWeek({ days: PLANNED });

    await user.click(row(index).getByRole("button", { name: label }));
    await user.click(screen.getByRole("button", { name: /Chicken Fajitas/ }));

    expect(setDay.mock.calls[0][0]).toMatchObject({ date: DATES[index], ...expected });
  });

  it("trades two dinners at once while the move saves, holding only those rows", async () => {
    moveDay.mockImplementation(() => new Promise<void>((resolve) => (release = resolve)));

    const user = renderWeek({ days: PLANNED });

    await user.click(row(0).getByRole("button", { name: "Move or clear Monday, Aug 31" }));
    await user.click(screen.getByRole("button", { name: /Tuesday, Sep 1.*Swap with Tacos/ }));

    expect(moveDay.mock.calls[0][0]).toEqual({
      planId: "2026-W36",
      from: "2026-08-31",
      to: "2026-09-01",
    });
    expect(row(0).getByRole("button", { name: /^Tacos/ })).toBeDisabled();
    expect(row(1).getByRole("button", { name: /^Baked Ziti/ })).toBeDisabled();
    expect(row(2).getByRole("button", { name: /^Add dinner/ })).toBeEnabled();
  });

  it("clears a day, and offers that only where there is one to clear", async () => {
    clearDay.mockImplementation(() => new Promise<void>((resolve) => (release = resolve)));

    const user = renderWeek({ days: PLANNED });

    expect(screen.getAllByRole("button", { name: /Move or clear/ })).toHaveLength(2);

    await user.click(row(1).getByRole("button", { name: /Move or clear/ }));
    await user.click(screen.getByRole("button", { name: "Clear this dinner" }));

    expect(clearDay.mock.calls[0][0]).toEqual({ planId: "2026-W36", date: "2026-09-01" });
    expect(row(1).queryByText("Tacos")).not.toBeInTheDocument();
  });

  it.each([
    { server: "answers", reply: () => Promise.resolve(new Response()), refreshes: 1 },
    { server: "is unreachable", reply: () => Promise.reject(new Error("offline")), refreshes: 0 },
  ])("puts the stored dish back when a save fails and the server $server", async (scenario) => {
    setDay.mockRejectedValue(new Error("failed"));
    vi.stubGlobal("fetch", vi.fn(scenario.reply));

    const user = renderWeek({ days: PLANNED });

    await user.click(row(1).getByRole("button", { name: /^Tacos/ }));
    await user.click(screen.getByRole("button", { name: /Chicken Fajitas/ }));

    expect(await screen.findByRole("alert")).toHaveTextContent("did not save");
    expect(await row(1).findByRole("button", { name: /^Tacos/ })).toBeEnabled();
    expect(refresh).toHaveBeenCalledTimes(scenario.refreshes);
  });

  it("flags going over the budget the week was planned with", () => {
    renderWeek({ estimatedCost: 133.5, budgetTarget: 120 });

    expect(screen.getByText("$133.50")).toHaveClass("text-destructive");
  });

  it("does not flag a week that is inside its budget", () => {
    renderWeek({ estimatedCost: 90, budgetTarget: 120 });

    expect(screen.getByText("$90.00")).not.toHaveClass("text-destructive");
  });
});

describe("week navigation", () => {
  it("steps to the weeks either side", () => {
    renderWeek({ planId: "2026-W39" });

    expect(screen.getByRole("link", { name: /next week/i })).toHaveAttribute(
      "href",
      "/plan?week=2026-W40",
    );
    expect(screen.getByRole("link", { name: /previous week/i })).toHaveAttribute(
      "href",
      "/plan?week=2026-W38",
    );
  });

  it("offers a way back once the reader is off the default view", () => {
    renderWeek({ planId: "2026-W41" }, false);

    expect(screen.getByRole("link", { name: /this week/i })).toHaveAttribute("href", "/plan");
  });

  it("names the week by its dates", () => {
    renderWeek();

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Aug 31–Sep 6");
  });
});
