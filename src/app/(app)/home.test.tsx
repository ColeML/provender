// @vitest-environment jsdom
import { weekDates } from "@server/lib/iso-week";
import type { WeekOverview } from "@server/services/overview";
import type { DishPrep } from "@server/services/prep";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const W37 = weekDates({ year: 2026, week: 37 });

const overview = vi.fn<() => Promise<WeekOverview>>();
const prepByDate =
  vi.fn<(householdId: string, dates: string[]) => Promise<Record<string, DishPrep[]>>>();

vi.mock("@server/services/overview", () => ({ weekOverview: () => overview() }));
vi.mock("@server/services/prep", () => ({
  getPrepByDate: (householdId: string, dates: string[]) => prepByDate(householdId, dates),
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => {
      const value = new RegExp(`(?:^|; )${name}=([^;]*)`).exec(document.cookie)?.[1];

      return value === undefined ? undefined : { name, value };
    },
  }),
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

/** The current week, 2026-W37, with nothing planned on it, except where `week` says otherwise. */
async function renderHome(week: Partial<WeekOverview> = {}, beforeOpening = () => {}) {
  overview.mockResolvedValue({
    planId: "2026-W37",
    timeZone: "America/Chicago",
    dates: W37,
    days: [],
    recipeIds: [],
    outstandingItems: 0,
    ...week,
  });

  const page = await Home();

  beforeOpening();
  render(page);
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
  prepByDate.mockReset();
  prepByDate.mockResolvedValue({});
  document.cookie = "home-view=; max-age=0; path=/";
});

afterEach(() => {
  vi.clearAllMocks();
  vi.useRealTimers();
});

describe("the home screen", () => {
  it("names every meal by its slot, dinner included", async () => {
    await renderHome({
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
      days: [day({ date: "2026-09-07", mainRecipeId: "ziti", mainTitle: "Ziti" })],
    });

    const monday = dayRow("Monday, Sep 7");

    expect(within(monday).getByText("dinner")).toBeInTheDocument();
    expect(within(monday).queryByText("breakfast")).toBeNull();
    expect(within(monday).queryByText("lunch")).toBeNull();
  });

  it("links a day's header to its plan page, even with no dinner", async () => {
    await renderHome({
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

    expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual([
      "Day",
      "Week",
    ]);
    expect(within(monday).getByText(/60 min/)).toBeInTheDocument();
    expect(monday.querySelector("img")).toHaveAttribute("src", "https://example.com/ziti.jpg");
    expect(within(monday).getByRole("link", { name: "Garlic Bread" })).toHaveAttribute(
      "href",
      "/recipes/bread",
    );
  });

  it("counts what is left to buy, and links to the list", async () => {
    await renderHome({ outstandingItems: 12 });

    expect(screen.getByRole("link", { name: "12 items to buy" })).toHaveAttribute("href", "/shop");
  });

  it("does not pluralize a single item", async () => {
    await renderHome({ outstandingItems: 1 });

    expect(screen.getByRole("link", { name: "1 item to buy" })).toBeInTheDocument();
  });

  it("says so when the shopping is done", async () => {
    await renderHome({ outstandingItems: 0 });

    expect(screen.getByText(/nothing left to buy/)).toBeInTheDocument();
  });

  it("says which week it is when the current one is not planned", async () => {
    await renderHome({ planId: "2026-W36", dates: weekDates({ year: 2026, week: 36 }) });

    expect(screen.getByText(/the most recent week planned/)).toBeInTheDocument();
  });

  it("names the status for a day with no main, so a potluck reads as one", async () => {
    await renderHome({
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
      days: [day({ date: "2026-09-07", mainRecipeId: "mystery", mainTitle: null })],
    });

    expect(screen.getByRole("link", { name: "mystery" })).toBeInTheDocument();
  });

  it("writes a week that crosses the year with each end's own month", async () => {
    await renderHome({
      planId: "2026-W53",
      dates: weekDates({ year: 2026, week: 53 }),
    });

    expect(screen.getByText(/Dec 28 – Jan 3/)).toBeInTheDocument();
  });

  it("draws all seven days, and offers to plan the empty ones", async () => {
    await renderHome({
      days: [day({ date: "2026-09-07", mainRecipeId: "ziti", mainTitle: "Ziti" })],
    });

    const empty = screen.getAllByRole("link", { name: "Nothing planned" });

    expect(empty).toHaveLength(6);
    expect(empty[0]).toHaveAttribute("href", "/plan/2026-09-08");
    expect(screen.getByRole("link", { name: "Sunday, Sep 13" })).toBeInTheDocument();
  });

  it("does not call a day with only a lunch unplanned", async () => {
    await renderHome({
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

    await renderHome();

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

    await renderHome({ timeZone: "America/Chicago" });

    expect(dayRow("Wednesday, Sep 9")).toHaveAttribute("aria-current", "date");
  });

  it("moves today with the household's zone", async () => {
    vi.stubEnv("TZ", "America/Chicago");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-09-10T01:00:00Z"));

    await renderHome({ timeZone: "UTC" });

    expect(dayRow("Thursday, Sep 10")).toHaveAttribute("aria-current", "date");
    expect(dayRow("Wednesday, Sep 9")).toHaveClass("text-muted-foreground");
  });

  it("marks no day as today when the week shown is an earlier one", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-09-16T12:00:00Z"));

    await renderHome();

    expect(document.querySelector('[aria-current="date"]')).toBeNull();
    expect(screen.getByRole("link", { name: "Sunday, Sep 13" }).closest("li")).toHaveClass(
      "text-muted-foreground",
    );
  });

  it("closes a planned week with a verse", async () => {
    await renderHome();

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
    await renderHome({ recipeIds: ["ziti", "rice"] });

    await waitFor(() =>
      expect(postMessage).toHaveBeenCalledWith({
        type: "save-week",
        paths: ["/", ...W37.map((date) => `/plan/${date}`), "/recipes/ziti", "/recipes/rice"],
      }),
    );
  });

  it("also saves the recipes the prep cards link to, once each", async () => {
    prepByDate.mockResolvedValue({
      "2026-09-08": [
        { slot: "dinner", recipeId: "ziti", title: "Ziti", tasks: ["Thaw the sausage."] },
      ],
      "2026-09-14": [
        { slot: "breakfast", recipeId: "oats", title: "Oats", tasks: ["Soak the oats."] },
      ],
    });
    await renderHome({ recipeIds: ["ziti"] });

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

const prep = (recipeId: string, title: string): DishPrep[] => [
  { slot: "dinner", recipeId, title, tasks: [`Start the ${title}.`] },
];

/** Noon in Chicago on `date`, for the server and the browser. */
function setToday(date: string) {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${date}T17:00:00Z`));
}

describe("the Tonight card", () => {
  const TONIGHT = { name: "Tonight, for tomorrow" };

  beforeEach(() => setToday("2026-09-07"));

  it("reads the prep for the night of every day shown", async () => {
    await renderHome();

    expect(prepByDate).toHaveBeenCalledWith("loewer", [...W37.slice(1), "2026-09-14"]);
  });

  it("also reads tonight's when today is outside the week shown", async () => {
    setToday("2026-09-16");
    await renderHome();

    expect(prepByDate.mock.calls[0][1]).toContain("2026-09-17");
  });

  it("lists tomorrow's prep under the week's heading", async () => {
    prepByDate.mockResolvedValue({ "2026-09-08": prep("fajitas", "Fajitas") });
    await renderHome();

    const card = screen.getByRole("region", TONIGHT);

    expect(within(card).getByRole("link", { name: "Fajitas" })).toHaveAttribute(
      "href",
      "/recipes/fajitas",
    );
    expect(within(card).getByText("Start the Fajitas.")).toBeInTheDocument();
  });

  it("shows no card when only another night has prep", async () => {
    prepByDate.mockResolvedValue({ "2026-09-10": prep("fajitas", "Fajitas") });
    await renderHome();

    expect(screen.queryByRole("region", TONIGHT)).not.toBeInTheDocument();
  });

  it.each([
    { saved: "2026-09-07", opened: "2026-09-08", title: "Beans" },
    // Sunday's copy, opened on a Monday outside the week it holds.
    { saved: "2026-09-13", opened: "2026-09-14", title: "Oats" },
  ])("moves to the next night in a copy saved $saved and opened $opened", async (copy) => {
    const byDate: Record<string, DishPrep[]> = {
      "2026-09-08": prep("fajitas", "Fajitas"),
      "2026-09-09": prep("beans", "Beans"),
      "2026-09-14": prep("ziti", "Ziti"),
      "2026-09-15": prep("oats", "Oats"),
    };

    prepByDate.mockImplementation(async (_, dates) =>
      Object.fromEntries(Object.entries(byDate).filter(([date]) => dates.includes(date))),
    );
    setToday(copy.saved);
    await renderHome({}, () => setToday(copy.opened));

    const card = screen.getByRole("region", TONIGHT);

    expect(
      within(card)
        .getAllByRole("link")
        .map((link) => link.textContent),
    ).toEqual([copy.title]);
  });

  // A Sunday before a Monday in a week planned on its own: the week shown is unplanned, but
  // tomorrow has prep.
  it("shows the card even when no week is planned", async () => {
    prepByDate.mockResolvedValue({ "2026-09-08": prep("fajitas", "Fajitas") });
    await renderHome({ planId: null, dates: [] });

    expect(screen.getByText(/No week is planned yet/)).toBeInTheDocument();
    expect(screen.getByRole("region", TONIGHT)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Day" })).not.toBeInTheDocument();
  });
});

describe("the day view", () => {
  const WEEK = {
    days: [
      day({ date: "2026-09-09", mainRecipeId: "gnocchi", mainTitle: "Gnocchi" }),
      day({ date: "2026-09-10", mainRecipeId: "fajitas", mainTitle: "Fajitas" }),
    ],
    outstandingItems: 4,
  };

  beforeEach(() => setToday("2026-09-09"));

  async function openDay(week: Partial<WeekOverview> = WEEK) {
    const user = userEvent.setup();

    await renderHome(week);
    await user.click(screen.getByRole("button", { name: "Day" }));

    return user;
  }

  it("opens on the week until a view is chosen", async () => {
    await renderHome();

    expect(screen.getByRole("heading", { level: 1, name: "This week" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Week" })).toHaveAttribute("aria-pressed", "true");
  });

  it("shows only today, with the week's shopping link", async () => {
    await openDay();

    expect(screen.getByRole("heading", { level: 1, name: "Wednesday" })).toBeInTheDocument();
    expect(dayRow("Wednesday, Sep 9")).toHaveAttribute("aria-current", "date");
    expect(screen.getByRole("link", { name: "Gnocchi" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Fajitas" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "4 items to buy" })).toHaveAttribute("href", "/shop");
  });

  it("remembers the choice on the next visit, in both directions", async () => {
    const user = await openDay();

    cleanup();
    await renderHome(WEEK);
    expect(screen.getByRole("heading", { level: 1, name: "Wednesday" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Week" }));
    cleanup();
    await renderHome(WEEK);
    expect(screen.getByRole("heading", { level: 1, name: "This week" })).toBeInTheDocument();
  });

  it("paints the remembered view on the server", async () => {
    document.cookie = "home-view=day; path=/";
    overview.mockResolvedValue({
      planId: "2026-W37",
      timeZone: "America/Chicago",
      dates: W37,
      recipeIds: [],
      ...WEEK,
    });

    expect(renderToString(await Home())).toContain("Wednesday</h1>");
  });

  it("steps to other days, with that night's prep", async () => {
    prepByDate.mockResolvedValue({
      "2026-09-10": prep("marinade", "Marinade"),
      "2026-09-11": prep("beans", "Beans"),
    });
    const user = await openDay();

    expect(screen.getByRole("region", { name: "Tonight, for tomorrow" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Next day" }));

    expect(screen.getByRole("heading", { level: 1, name: "Thursday" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Fajitas" })).toBeInTheDocument();
    expect(
      within(screen.getByRole("region", { name: "Thursday night, for Friday" })).getByRole("link", {
        name: "Beans",
      }),
    ).toBeInTheDocument();
  });

  it("steps back to Monday and no further", async () => {
    setToday("2026-09-08");
    const user = await openDay();

    await user.click(screen.getByRole("button", { name: "Previous day" }));
    await user.click(screen.getByRole("button", { name: "Previous day" }));

    expect(screen.getByRole("heading", { level: 1, name: "Monday" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Previous day" })).toHaveFocus();
  });

  it("stops at Sunday, and still shows Sunday's prep", async () => {
    setToday("2026-09-13");
    prepByDate.mockResolvedValue({ "2026-09-14": prep("beans", "Beans") });
    await openDay();

    expect(screen.getByRole("button", { name: "Next day" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    expect(screen.getByRole("link", { name: "Beans" })).toBeInTheDocument();
  });

  it("comes back to today after stepping away and switching views", async () => {
    const user = await openDay();

    await user.click(screen.getByRole("button", { name: "Next day" }));
    await user.click(screen.getByRole("button", { name: "Week" }));
    await user.click(screen.getByRole("button", { name: "Day" }));

    expect(screen.getByRole("heading", { level: 1, name: "Wednesday" })).toBeInTheDocument();
  });

  it("offers to plan an empty day", async () => {
    await openDay({});

    expect(screen.getByRole("link", { name: "Nothing planned" })).toHaveAttribute(
      "href",
      "/plan/2026-09-09",
    );
  });

  it("says so when today is outside the week shown, and keeps tonight's prep", async () => {
    setToday("2026-09-16");
    prepByDate.mockResolvedValue({ "2026-09-17": prep("beans", "Beans") });
    await openDay();

    expect(screen.getByText(/Today isn’t in the planned week \(Sep 7–13\)/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Plan this week" })).toHaveAttribute(
      "href",
      "/plan?week=2026-W38",
    );
    expect(screen.getByRole("region", { name: "Tonight, for tomorrow" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Next day" })).not.toBeInTheDocument();
  });

  it("moves to the new day when reopened the next morning, even after stepping away and back", async () => {
    const user = await openDay();

    await user.click(screen.getByRole("button", { name: "Next day" }));
    await user.click(screen.getByRole("button", { name: "Previous day" }));
    vi.setSystemTime(new Date("2026-09-10T12:00:00Z"));
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });

    expect(screen.getByRole("heading", { level: 1, name: "Thursday" })).toBeInTheDocument();
  });

  it("renews the remembered choice on every visit, before the browser drops it", async () => {
    document.cookie = "home-view=day; path=/";
    const write = vi.spyOn(document, "cookie", "set");

    await renderHome(WEEK);

    expect(write).toHaveBeenCalledWith(expect.stringMatching(/^home-view=day;.*max-age=31536000/));
    write.mockRestore();
  });

  it("does not call last week this week in a copy opened after it ended", async () => {
    await renderHome(WEEK, () => setToday("2026-09-16"));

    expect(screen.getByText(/the most recent week planned/)).toBeInTheDocument();
  });
});
