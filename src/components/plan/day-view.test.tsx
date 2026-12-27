// @vitest-environment jsdom

import type { WeekPlanDay } from "@server/services/week-plan";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { DayView, type DayWeather } from "./day-view";

const recipe = (recipeId: string, title: string, totalMin: number | null = 30) => ({
  recipeId,
  title,
  imageUrl: null,
  costEstimate: 10,
  totalMin,
});

function day(overrides: Partial<WeekPlanDay> = {}): WeekPlanDay {
  return {
    date: "2026-09-10",
    mealSlot: "dinner",
    planned: true,
    servings: 8,
    status: "planned",
    notes: null,
    main: null,
    side: null,
    extras: [],
    ...overrides,
  };
}

const weather: DayWeather = {
  high: 88,
  low: 61,
  precipChance: 20,
  conditions: "Mainly clear",
};

function renderDay(overrides: Partial<WeekPlanDay> = {}, forecast: DayWeather | null = null) {
  render(
    <DayView planId="2026-W37" date="2026-09-10" slots={[day(overrides)]} weather={forecast} />,
  );
}

/** A date with no rows at all, which is how an unplanned day reaches the view. */
function renderEmptyDay(forecast: DayWeather | null = null) {
  render(<DayView planId="2026-W37" date="2026-09-10" slots={[]} weather={forecast} />);
}

describe("the day view", () => {
  it("names every meal, in the order they are eaten", () => {
    render(
      <DayView
        planId="2026-W37"
        date="2026-09-10"
        weather={null}
        slots={[
          day({ mealSlot: "breakfast", main: recipe("oatmeal", "Baked oatmeal") }),
          day({ mealSlot: "lunch", main: recipe("leftovers", "Leftover fajitas") }),
          day({ mealSlot: "dinner", main: recipe("pot-roast", "Pot roast") }),
        ]}
      />,
    );

    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual([
      "Breakfast",
      "Lunch",
      "Dinner",
    ]);
  });

  it("names the meal even when it is the only one, so a second is not a surprise", () => {
    renderDay({ main: recipe("pot-roast", "Pot roast") });

    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("Dinner");
  });

  it("names the day and links back to its week", () => {
    renderDay();

    expect(screen.getByRole("heading", { level: 1, name: "Thursday" })).toBeInTheDocument();
    expect(screen.getByText("September 10, 2026")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "2026-W37" })).toHaveAttribute(
      "href",
      "/plan?week=2026-W37",
    );
  });

  it("links the main, the side and every extra into its cook view", () => {
    renderDay({
      main: recipe("chicken-fajitas", "Chicken fajitas"),
      side: recipe("cilantro-rice", "Cilantro rice"),
      extras: [recipe("key-lime-pie", "Key lime pie")],
    });

    const menu = screen.getByRole("list");

    expect(within(menu).getByRole("link", { name: /Chicken fajitas/ })).toHaveAttribute(
      "href",
      "/recipes/chicken-fajitas",
    );
    expect(within(menu).getByRole("link", { name: /Cilantro rice/ })).toHaveAttribute(
      "href",
      "/recipes/cilantro-rice",
    );
    expect(within(menu).getByRole("link", { name: /Key lime pie/ })).toHaveAttribute(
      "href",
      "/recipes/key-lime-pie",
    );
    expect(within(menu).getByRole("link", { name: /Chicken fajitas/ })).toHaveTextContent(
      "Main · 30 min",
    );
    expect(within(menu).getByText("Side")).toBeInTheDocument();
    expect(within(menu).getByText("Extra")).toBeInTheDocument();
  });

  it("shows a photo only for a dish that has one", () => {
    renderDay({
      main: {
        ...recipe("chicken-fajitas", "Chicken fajitas"),
        imageUrl: "https://example.test/fajitas.jpg",
      },
      side: recipe("cilantro-rice", "Cilantro rice"),
    });

    expect(
      screen.getAllByRole("listitem").map((dish) => dish.querySelector("img")?.getAttribute("src")),
    ).toEqual(["https://example.test/fajitas.jpg", undefined]);
  });

  it("shows the servings, an unusual status and the notes that explain the day", () => {
    renderDay({
      servings: 27,
      status: "cooked",
      notes: "Potluck at the Harts. 100° out, so nothing goes in the oven.",
      main: recipe("chicken-fajitas", "Chicken fajitas"),
    });

    expect(screen.getByText("27 servings · 30 min · cooked")).toBeInTheDocument();
    expect(
      screen.getByText("Potluck at the Harts. 100° out, so nothing goes in the oven."),
    ).toBeInTheDocument();
  });

  it.each(["planned", "Planned", "", " "])(
    "leaves the %j status out of the meal's line",
    (status) => {
      renderDay({ status, main: recipe("chili", "Chili", 45) });

      expect(screen.getByText("8 servings · 45 min")).toBeInTheDocument();
    },
  );

  it("leaves the potluck status out when the heading already says potluck", () => {
    renderDay({ status: "potluck", side: recipe("baked-beans", "Baked beans", 45) });

    expect(screen.getByText("8 servings · 45 min")).toBeInTheDocument();
  });

  it("keeps the potluck status when the meal has a main, since the heading cannot say it", () => {
    renderDay({ status: "potluck", main: recipe("chili", "Chili", 45) });

    expect(screen.getByText("8 servings · 45 min · potluck")).toBeInTheDocument();
  });

  it("says one serving, not one servings", () => {
    renderDay({ servings: 1, main: recipe("chili", "Chili", 45) });

    expect(screen.getByText("1 serving · 45 min")).toBeInTheDocument();
  });

  it("puts the meal's line under its heading, then the dishes, then the notes", () => {
    renderDay({ notes: "Thaw the roast Tuesday.", main: recipe("pot-roast", "Pot roast", 45) });

    const meal = screen.getByRole("region", { name: "Dinner" });
    const order = [
      within(meal).getByRole("heading", { level: 2 }),
      within(meal).getByText("8 servings · 45 min"),
      within(meal).getByRole("list"),
      within(meal).getByText("Thaw the roast Tuesday."),
    ];

    for (let i = 1; i < order.length; i++) {
      expect(order[i - 1].compareDocumentPosition(order[i])).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    }
  });

  it("shows the forecast on the date line, since it is why the menu is what it is", () => {
    renderDay({ main: recipe("grilled-chicken", "Grilled chicken") }, weather);

    expect(
      screen.getByText("September 10, 2026 · 88° / 61° · Mainly clear · 20% rain"),
    ).toBeInTheDocument();
    expect(screen.queryByText("Forecast")).not.toBeInTheDocument();
  });

  it("shows the date alone when no forecast reached the page", () => {
    renderDay({ main: recipe("chili", "Chili") }, null);

    expect(screen.getByText("September 10, 2026")).toBeInTheDocument();
    expect(screen.queryByText("Forecast")).not.toBeInTheDocument();
  });

  it("totals the time across every dish", () => {
    renderDay({
      main: recipe("chicken-fajitas", "Chicken fajitas", 45),
      side: recipe("cilantro-rice", "Cilantro rice", 20),
    });

    expect(screen.getByText("8 servings · 65 min")).toBeInTheDocument();
  });

  it("says how many dishes are timed rather than under-reporting the total", () => {
    renderDay({
      main: recipe("chicken-fajitas", "Chicken fajitas", 45),
      side: recipe("cilantro-rice", "Cilantro rice", null),
      extras: [recipe("key-lime-pie", "Key lime pie", 20)],
    });

    expect(screen.getByText("8 servings · 65 min (2 of 3 timed)")).toBeInTheDocument();
    expect(screen.queryByText(/no time recorded/)).not.toBeInTheDocument();
  });

  it("leaves out the meal's line when it has nothing to say", () => {
    renderDay({ servings: null, main: recipe("chili", "Chili", null) });

    expect(screen.queryByText(/serving|min/)).not.toBeInTheDocument();
  });

  it("reads a day with extras but no main as a potluck", () => {
    renderDay({
      main: null,
      extras: [recipe("baked-beans", "Baked beans"), recipe("key-lime-pie", "Key lime pie")],
    });

    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("Dinner · potluck");
    expect(screen.getByText(/the meal is what you are bringing/)).toBeInTheDocument();
    expect(screen.getAllByText("Bringing")).toHaveLength(2);
    expect(screen.queryByText(/no dishes are chosen yet/)).not.toBeInTheDocument();
  });

  it("calls a potluck's side a dish you are bringing, not a side to a main there is none of", () => {
    renderDay({
      main: null,
      side: recipe("baked-beans", "Baked beans"),
      extras: [recipe("key-lime-pie", "Key lime pie")],
    });

    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("Dinner · potluck");
    expect(screen.getAllByText("Bringing")).toHaveLength(2);
    expect(screen.queryByText("Side")).not.toBeInTheDocument();
  });

  it("lists a dish brought twice once per role, without colliding keys", () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});

    renderDay({
      main: null,
      side: recipe("baked-beans", "Baked beans"),
      extras: [recipe("baked-beans", "Baked beans")],
    });

    expect(screen.getAllByRole("link", { name: /Baked beans/ })).toHaveLength(2);
    expect(errors).not.toHaveBeenCalled();

    errors.mockRestore();
  });

  it("reads a day whose only dish is a side as a potluck too", () => {
    renderDay({ main: null, side: recipe("baked-beans", "Baked beans") });

    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("Dinner · potluck");
    expect(screen.getByText("Bringing")).toBeInTheDocument();
    expect(screen.queryByText("Side")).not.toBeInTheDocument();
  });

  it("says there is no main without claiming the day is tonight", () => {
    renderDay({ main: null, extras: [recipe("baked-beans", "Baked beans")] });

    expect(screen.queryByText(/tonight/)).not.toBeInTheDocument();
    expect(screen.getByText(/the meal is what you are bringing/)).toBeInTheDocument();
  });

  it("leaves the time out when no dish has one", () => {
    renderDay({
      main: recipe("chicken-fajitas", "Chicken fajitas", null),
      side: recipe("cilantro-rice", "Cilantro rice", null),
    });

    expect(screen.getByText("8 servings")).toBeInTheDocument();
    expect(screen.queryByText(/min|timed/)).not.toBeInTheDocument();
  });

  it("still shows the forecast on an unplanned day, since it is the input for planning it", () => {
    renderEmptyDay(weather);

    expect(
      screen.getByText("September 10, 2026 · 88° / 61° · Mainly clear · 20% rain"),
    ).toBeInTheDocument();
  });

  it("shows the date alone on an unplanned day with no forecast", () => {
    renderEmptyDay();

    expect(screen.getByText("September 10, 2026")).toBeInTheDocument();
  });

  it("distinguishes a planned day with nothing chosen from an unplanned one", () => {
    renderDay({ planned: true });

    expect(screen.getByText(/no dishes are chosen yet/)).toBeInTheDocument();
  });

  it("offers the way out on an unplanned day", () => {
    renderEmptyDay();

    expect(screen.getByText(/Nothing is planned for this day/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Plan the week" })).toHaveAttribute(
      "href",
      "/plan?week=2026-W37",
    );
    expect(screen.queryByText(/serving/)).not.toBeInTheDocument();
  });
});
