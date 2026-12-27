// @vitest-environment jsdom
import type { WeekOverview } from "@server/services/overview";
import type { DishPrep } from "@server/services/prep";
import { render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const W37 = [
  "2026-09-07",
  "2026-09-08",
  "2026-09-09",
  "2026-09-10",
  "2026-09-11",
  "2026-09-12",
  "2026-09-13",
];

const overview = vi.fn<() => Promise<WeekOverview>>();
const prepFor = vi.fn<(householdId: string, date: string) => Promise<DishPrep[]>>();

vi.mock("@server/services/overview", () => ({ weekOverview: () => overview() }));
vi.mock("@server/services/today", () => ({ householdTomorrow: async () => "2026-09-08" }));
vi.mock("@server/services/prep", () => ({
  getPrepFor: (householdId: string, date: string) => prepFor(householdId, date),
}));
vi.mock("@server/auth/household", () => ({ householdForSession: () => "loewer" }));
vi.mock("../../../auth", () => ({ auth: async () => ({ user: { name: "loewer" } }) }));

const { default: Home } = await import("./page");

type Day = WeekOverview["days"][number];

const day = (o: Partial<Day> & { date: string }): Day => ({
  mealSlot: "dinner",
  status: "planned",
  mainRecipeId: null,
  mainTitle: null,
  mainImageUrl: null,
  mainTotalMin: null,
  sides: [],
  ...o,
});

/** A Server Component is an async function returning JSX, so awaiting it gives something to render. */
async function renderHome(week: Partial<WeekOverview>) {
  overview.mockResolvedValue({
    planId: null,
    isCurrentWeek: false,
    timeZone: "America/Chicago",
    dates: W37,
    days: [],
    recipeIds: [],
    outstandingItems: 0,
    ...week,
  });

  render(await Home());
}

function dayRow(linkName: string) {
  const row = screen.getByRole("link", { name: linkName }).closest("li");

  if (!row) {
    throw new Error(`"${linkName}" is not inside a row`);
  }

  return row;
}

beforeEach(() => {
  overview.mockReset();
  prepFor.mockReset();
  prepFor.mockResolvedValue([]);
});

afterEach(() => {
  vi.clearAllMocks();
  vi.useRealTimers();
});

describe("the home screen", () => {
  it("names every meal by its slot, dinner included", async () => {
    await renderHome({
      planId: "2026-W37",
      isCurrentWeek: true,
      days: [
        day({ date: "2026-09-07", mealSlot: "breakfast", mainRecipeId: "oats", mainTitle: "Oats" }),
        day({ date: "2026-09-07", mealSlot: "lunch", mainRecipeId: "soup", mainTitle: "Soup" }),
        day({ date: "2026-09-07", mealSlot: "dinner", mainRecipeId: "ziti", mainTitle: "Ziti" }),
      ],
    });

    expect(screen.getByText("breakfast")).toBeInTheDocument();
    expect(screen.getByText("lunch")).toBeInTheDocument();
    expect(screen.getByText("dinner")).toBeInTheDocument();
  });

  it("lists only the meals that are planned, not every slot", async () => {
    await renderHome({
      planId: "2026-W37",
      isCurrentWeek: true,
      days: [day({ date: "2026-09-07", mainRecipeId: "ziti", mainTitle: "Ziti" })],
    });

    const monday = dayRow("Monday, Sep 7");

    expect(within(monday).getByText("dinner")).toBeInTheDocument();
    expect(within(monday).queryByText("breakfast")).toBeNull();
    expect(within(monday).queryByText("lunch")).toBeNull();
  });

  it("links a day's header to its plan page, even with no dinner", async () => {
    await renderHome({
      planId: "2026-W37",
      isCurrentWeek: true,
      days: [
        day({ date: "2026-09-07", mealSlot: "lunch", mainRecipeId: "soup", mainTitle: "Soup" }),
      ],
    });

    expect(screen.getByRole("link", { name: "Monday, Sep 7" })).toHaveAttribute(
      "href",
      "/plan/2026-09-07",
    );
  });

  it("treats an unplanned week as normal, and offers the way out", async () => {
    await renderHome({ planId: null });

    expect(screen.getByText(/No week is planned yet/)).toBeInTheDocument();
    expect(screen.getByText("Psalm 145:15-16 · CSB")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Plan one" })).toHaveAttribute("href", "/plan");
  });

  it("lists each day's main, linked to the recipe", async () => {
    await renderHome({
      planId: "2026-W37",
      isCurrentWeek: true,
      days: [
        day({ date: "2026-09-07", mainRecipeId: "fajitas", mainTitle: "Chicken Fajitas" }),
        day({ date: "2026-09-08", mainRecipeId: "ziti", mainTitle: "Baked Ziti" }),
      ],
    });

    expect(screen.getByRole("link", { name: "Monday, Sep 7" })).toHaveTextContent("Mon7");
    expect(screen.getByRole("link", { name: "Chicken Fajitas" })).toHaveAttribute(
      "href",
      "/recipes/fajitas",
    );
    expect(screen.getByRole("link", { name: "Baked Ziti" })).toBeInTheDocument();
  });

  it("shows a meal's time, photo, and sides linked to their recipes", async () => {
    await renderHome({
      planId: "2026-W37",
      isCurrentWeek: true,
      days: [
        day({
          date: "2026-09-07",
          mainRecipeId: "ziti",
          mainTitle: "Baked Ziti",
          mainImageUrl: "https://example.com/ziti.jpg",
          mainTotalMin: 60,
          sides: [{ recipeId: "bread", title: "Garlic Bread" }],
        }),
      ],
    });

    const monday = dayRow("Monday, Sep 7");

    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(within(monday).getByText(/60 min/)).toBeInTheDocument();
    expect(monday.querySelector("img")).toHaveAttribute("src", "https://example.com/ziti.jpg");
    expect(within(monday).getByRole("link", { name: "Garlic Bread" })).toHaveAttribute(
      "href",
      "/recipes/bread",
    );
  });

  it("counts what is left to buy, and links to the list", async () => {
    await renderHome({ planId: "2026-W37", isCurrentWeek: true, outstandingItems: 12 });

    expect(screen.getByRole("link", { name: "12 items to buy" })).toHaveAttribute("href", "/shop");
  });

  it("does not pluralize a single item", async () => {
    await renderHome({ planId: "2026-W37", isCurrentWeek: true, outstandingItems: 1 });

    expect(screen.getByRole("link", { name: "1 item to buy" })).toBeInTheDocument();
  });

  it("says so when the shopping is done", async () => {
    await renderHome({ planId: "2026-W37", isCurrentWeek: true, outstandingItems: 0 });

    expect(screen.getByText(/nothing left to buy/)).toBeInTheDocument();
  });

  it("says which week it is when the current one is not planned", async () => {
    await renderHome({ planId: "2026-W36", isCurrentWeek: false });

    expect(screen.getByText(/the most recent week planned/)).toBeInTheDocument();
  });

  it("names the status for a day with no main, so a potluck reads as one", async () => {
    await renderHome({
      planId: "2026-W37",
      isCurrentWeek: true,
      days: [
        day({
          date: "2026-09-07",
          status: "potluck",
          sides: [{ recipeId: "cake", title: "Cake" }],
        }),
      ],
    });

    expect(screen.getAllByText(/potluck/)).toHaveLength(1);
    expect(screen.getByRole("link", { name: "Cake" })).toBeInTheDocument();
  });

  it("adds an unusual status to a meal that has a main", async () => {
    await renderHome({
      planId: "2026-W37",
      isCurrentWeek: true,
      days: [
        day({
          date: "2026-09-07",
          status: "leftovers",
          mainRecipeId: "ziti",
          mainTitle: "Baked Ziti",
        }),
      ],
    });

    expect(within(dayRow("Monday, Sep 7")).getByText(/leftovers/)).toBeInTheDocument();
  });

  it("falls back to the recipe id when a title is missing", async () => {
    await renderHome({
      planId: "2026-W37",
      isCurrentWeek: true,
      days: [day({ date: "2026-09-07", mainRecipeId: "mystery", mainTitle: null })],
    });

    expect(screen.getByRole("link", { name: "mystery" })).toBeInTheDocument();
  });

  it("shows the week as a date range", async () => {
    await renderHome({ planId: "2026-W37", isCurrentWeek: true });

    expect(screen.getByText(/Sep 7 – Sep 13/)).toBeInTheDocument();
  });

  it("writes a week that crosses the year with each end's own month", async () => {
    await renderHome({
      planId: "2026-W53",
      isCurrentWeek: true,
      dates: [
        "2026-12-28",
        "2026-12-29",
        "2026-12-30",
        "2026-12-31",
        "2027-01-01",
        "2027-01-02",
        "2027-01-03",
      ],
    });

    expect(screen.getByText(/Dec 28 – Jan 3/)).toBeInTheDocument();
  });

  it("draws all seven days, and offers to plan the empty ones", async () => {
    await renderHome({
      planId: "2026-W37",
      isCurrentWeek: true,
      days: [day({ date: "2026-09-07", mainRecipeId: "ziti", mainTitle: "Ziti" })],
    });

    const empty = screen.getAllByRole("link", { name: "Nothing planned" });

    expect(empty).toHaveLength(6);
    expect(empty[0]).toHaveAttribute("href", "/plan/2026-09-08");
    expect(screen.getByRole("link", { name: "Sunday, Sep 13" })).toBeInTheDocument();
  });

  it("does not call a day with only a lunch unplanned", async () => {
    await renderHome({
      planId: "2026-W37",
      isCurrentWeek: true,
      days: [
        day({ date: "2026-09-07", mealSlot: "lunch", mainRecipeId: "soup", mainTitle: "Soup" }),
      ],
    });

    const monday = dayRow("Monday, Sep 7");

    expect(within(monday).getByRole("link", { name: "Soup" })).toBeInTheDocument();
    expect(within(monday).queryByText("Nothing planned")).toBeNull();
  });

  it("puts a date's meals in one row", async () => {
    await renderHome({
      planId: "2026-W37",
      isCurrentWeek: true,
      days: [
        day({ date: "2026-09-07", mealSlot: "breakfast", mainRecipeId: "oats", mainTitle: "Oats" }),
        day({ date: "2026-09-07", mealSlot: "dinner", mainRecipeId: "ziti", mainTitle: "Ziti" }),
      ],
    });

    const monday = dayRow("Monday, Sep 7");

    expect(within(monday).getByRole("link", { name: "Oats" })).toBeInTheDocument();
    expect(within(monday).getByRole("link", { name: "Ziti" })).toBeInTheDocument();
  });

  it("marks today, and fades the days already past", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-09-09T12:00:00Z"));

    await renderHome({ planId: "2026-W37", isCurrentWeek: true });

    expect(dayRow("Wednesday, Sep 9")).toHaveAttribute("aria-current", "date");
    expect(dayRow("Monday, Sep 7")).toHaveClass("text-muted-foreground");
    expect(dayRow("Thursday, Sep 10")).not.toHaveClass("text-muted-foreground");
  });

  it("keeps today on the household's date after UTC has rolled over", async () => {
    // The browser's own zone must not matter: the household's does.
    vi.stubEnv("TZ", "UTC");
    vi.useFakeTimers({ toFake: ["Date"] });
    // 8pm Wednesday in Chicago, already Thursday in UTC.
    vi.setSystemTime(new Date("2026-09-10T01:00:00Z"));

    await renderHome({ planId: "2026-W37", isCurrentWeek: true, timeZone: "America/Chicago" });

    expect(dayRow("Wednesday, Sep 9")).toHaveAttribute("aria-current", "date");
  });

  it("moves today with the household's zone", async () => {
    vi.stubEnv("TZ", "America/Chicago");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-09-10T01:00:00Z"));

    await renderHome({ planId: "2026-W37", isCurrentWeek: true, timeZone: "UTC" });

    expect(dayRow("Thursday, Sep 10")).toHaveAttribute("aria-current", "date");
    expect(dayRow("Wednesday, Sep 9")).toHaveClass("text-muted-foreground");
  });

  it("marks no day as today when the week shown is an earlier one", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-09-16T12:00:00Z"));

    await renderHome({ planId: "2026-W37", isCurrentWeek: false });

    expect(document.querySelector('[aria-current="date"]')).toBeNull();
    expect(screen.getByRole("link", { name: "Sunday, Sep 13" }).closest("li")).toHaveClass(
      "text-muted-foreground",
    );
  });

  it("closes a planned week with a verse", async () => {
    await renderHome({ planId: "2026-W37", isCurrentWeek: true });

    expect(screen.getByText("Matthew 6:11 · CSB")).toBeInTheDocument();
  });
});

describe("saving the week for offline", () => {
  const postMessage = vi.fn();

  beforeEach(() => {
    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      value: { ready: Promise.resolve({ active: { postMessage } }) },
    });
  });

  afterEach(() => {
    Reflect.deleteProperty(navigator, "serviceWorker");
  });

  it("asks the service worker for the home page, each day, and every recipe the week links to", async () => {
    await renderHome({ planId: "2026-W37", isCurrentWeek: true, recipeIds: ["ziti", "rice"] });

    await waitFor(() =>
      expect(postMessage).toHaveBeenCalledWith({
        type: "save-week",
        paths: ["/", ...W37.map((date) => `/plan/${date}`), "/recipes/ziti", "/recipes/rice"],
      }),
    );
  });

  it("also saves the recipes on the Tonight card, once each", async () => {
    prepFor.mockResolvedValue([
      { slot: "dinner", recipeId: "ziti", title: "Ziti", tasks: ["Thaw the sausage."] },
      { slot: "breakfast", recipeId: "oats", title: "Oats", tasks: ["Soak the oats."] },
    ]);
    await renderHome({ planId: "2026-W37", isCurrentWeek: true, recipeIds: ["ziti"] });

    await waitFor(() =>
      expect(postMessage).toHaveBeenCalledWith({
        type: "save-week",
        paths: ["/", ...W37.map((date) => `/plan/${date}`), "/recipes/ziti", "/recipes/oats"],
      }),
    );
  });

  it("saves nothing when no week is planned", async () => {
    await renderHome({ planId: null });
    await Promise.resolve();

    expect(postMessage).not.toHaveBeenCalled();
  });
});

describe("the Tonight card", () => {
  const TONIGHT = { name: "Tonight, for tomorrow" };

  it("reads the prep for the household's tomorrow", async () => {
    await renderHome({ planId: "2026-W37", isCurrentWeek: true });

    expect(prepFor).toHaveBeenCalledWith("loewer", "2026-09-08");
  });

  it("lists tomorrow's prep under the week's heading", async () => {
    prepFor.mockResolvedValue([
      { slot: "dinner", recipeId: "fajitas", title: "Fajitas", tasks: ["Marinate the chicken."] },
    ]);
    await renderHome({ planId: "2026-W37", isCurrentWeek: true });

    const card = screen.getByRole("region", TONIGHT);

    expect(within(card).getByRole("link", { name: "Fajitas" })).toHaveAttribute(
      "href",
      "/recipes/fajitas",
    );
    expect(within(card).getByText("Marinate the chicken.")).toBeInTheDocument();
  });

  it("shows no card when nothing tomorrow needs prep", async () => {
    await renderHome({ planId: "2026-W37", isCurrentWeek: true });

    expect(screen.queryByRole("region", TONIGHT)).not.toBeInTheDocument();
  });

  // A Sunday before a Monday in a week planned on its own: the week shown is unplanned, but
  // tomorrow has prep.
  it("shows the card even when no week is planned", async () => {
    prepFor.mockResolvedValue([
      { slot: "dinner", recipeId: "fajitas", title: "Fajitas", tasks: ["Marinate the chicken."] },
    ]);
    await renderHome({ planId: null });

    expect(screen.getByText(/No week is planned yet/)).toBeInTheDocument();
    expect(screen.getByRole("region", TONIGHT)).toBeInTheDocument();
  });
});
