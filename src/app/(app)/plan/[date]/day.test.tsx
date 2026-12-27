// @vitest-environment jsdom
import { PlanNotFoundError } from "@server/services/plans";
import type { Forecast, ForecastOptions } from "@server/services/weather";
import type { WeekPlanDay } from "@server/services/week-plan";
import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const plan = vi.fn<(householdId: string, date: string) => Promise<WeekPlanDay[]>>();
const forecast = vi.fn<(householdId: string, options: ForecastOptions) => Promise<Forecast>>();

// Passed through rather than swallowed: the household filter is the argument whose absence looks
// entirely normal in review, so the mocks have to be able to see it.
vi.mock("@server/services/week-plan", () => ({
  daySlots: (householdId: string, date: string) => plan(householdId, date),
}));
vi.mock("@server/services/weather", () => ({
  getForecast: (householdId: string, options: ForecastOptions) => forecast(householdId, options),
}));
const dayShare = vi.fn<(householdId: string, date: string) => Promise<unknown>>();

vi.mock("@server/services/day-shares", () => ({
  getDayShare: (householdId: string, date: string) => dayShare(householdId, date),
}));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: "provender.test" }) }));
// The real control needs a tRPC provider; this stand-in shows what the page handed it.
vi.mock("@/components/plan/share-day", () => ({
  ShareDay: ({ share, origin }: { share: { token: string } | null; origin: string }) => (
    <p>share:{share === null ? "none" : `${origin}/d/${share.token}`}</p>
  ),
}));
vi.mock("@server/auth/household", () => ({ householdForSession: () => "loewer" }));
vi.mock("../../../../../auth", () => ({ auth: async () => ({ user: { name: "loewer" } }) }));

const { default: Day, generateMetadata } = await import("./page");

function dinner(date: string): WeekPlanDay[] {
  return [
    {
      date,
      mealSlot: "dinner",
      planned: true,
      servings: 8,
      status: "planned",
      notes: null,
      main: { recipeId: "chili", title: "Chili", imageUrl: null, costEstimate: 12, totalMin: 60 },
      side: null,
      extras: [],
    },
  ];
}

async function renderDay(date: string) {
  plan.mockResolvedValue(dinner(date));

  render(await Day({ params: Promise.resolve({ date }) }));
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-09-10T12:00:00Z"));
  plan.mockReset();
  forecast.mockReset();
  dayShare.mockReset();
  dayShare.mockResolvedValue(null);
  forecast.mockResolvedValue({
    location: "Edmond, Oklahoma, US",
    days: [{ date: "2026-09-10", high: 88, low: 61, precipChance: 20, conditions: "Mainly clear" }],
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe("the day page", () => {
  it("shows the day's forecast alongside its meal", async () => {
    await renderDay("2026-09-10");

    expect(screen.getByRole("link", { name: /Chili/ })).toHaveAttribute("href", "/recipes/chili");
    expect(
      screen.getByText("September 10, 2026 · 88° / 61° · Mainly clear · 20% rain"),
    ).toBeInTheDocument();
  });

  it("asks both services for this household's data", async () => {
    await renderDay("2026-09-10");

    expect(plan).toHaveBeenCalledWith("loewer", "2026-09-10");
    expect(forecast).toHaveBeenCalledWith("loewer", { days: 16 });
  });

  it("still asks for tonight's forecast after UTC has rolled over to tomorrow", async () => {
    // 21:00 in Oklahoma on the 9th. Open-Meteo answers in the household's local days, so the 9th
    // is still today to it — and this screen is read at exactly this hour.
    vi.setSystemTime(new Date("2026-09-10T02:00:00Z"));
    forecast.mockResolvedValue({
      location: "Edmond, Oklahoma, US",
      days: [{ date: "2026-09-09", high: 91, low: 66, precipChance: 5, conditions: "Clear sky" }],
    });

    await renderDay("2026-09-09");

    expect(forecast).toHaveBeenCalled();
    expect(
      screen.getByText("September 9, 2026 · 91° / 66° · Clear sky · 5% rain"),
    ).toBeInTheDocument();
  });

  it("does not ask for a forecast of a date the forecast cannot cover", async () => {
    await renderDay("2026-09-08");

    expect(forecast).not.toHaveBeenCalled();
    expect(screen.getByText("September 8, 2026")).toBeInTheDocument();
  });

  it("does not ask for a forecast beyond the sixteen-day horizon", async () => {
    await renderDay("2026-09-26");

    expect(forecast).not.toHaveBeenCalled();
  });

  it("asks for a forecast on the last day the horizon reaches", async () => {
    await renderDay("2026-09-25");

    expect(forecast).toHaveBeenCalled();
  });

  it("renders the day without a forecast when the weather service fails", async () => {
    forecast.mockRejectedValue(new Error("Open-Meteo is down"));

    await renderDay("2026-09-10");

    expect(screen.getByRole("link", { name: /Chili/ })).toBeInTheDocument();
    expect(screen.getByText("September 10, 2026")).toBeInTheDocument();
  });

  it("reads a date whose week nobody has planned as an unplanned day", async () => {
    plan.mockRejectedValue(new PlanNotFoundError("2026-W37"));

    render(await Day({ params: Promise.resolve({ date: "2026-09-10" }) }));

    expect(screen.getByText(/Nothing is planned for this day/)).toBeInTheDocument();
  });

  it("shows a date whose only meal is a lunch, rather than calling it unplanned", async () => {
    plan.mockResolvedValue([
      {
        date: "2026-09-10",
        mealSlot: "lunch",
        planned: true,
        servings: 4,
        status: "planned",
        notes: null,
        main: {
          recipeId: "soup",
          title: "Tortilla soup",
          imageUrl: null,
          costEstimate: 6,
          totalMin: 25,
        },
        side: null,
        extras: [],
      },
    ]);

    render(await Day({ params: Promise.resolve({ date: "2026-09-10" }) }));

    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("Lunch");
    expect(screen.getByRole("link", { name: /Tortilla soup/ })).toBeInTheDocument();
    expect(screen.queryByText(/Nothing is planned for this day/)).toBeNull();
  });

  it("answers 404 for a date that is not a real day", async () => {
    await expect(Day({ params: Promise.resolve({ date: "2026-02-30" }) })).rejects.toThrow();
    expect(plan).not.toHaveBeenCalled();
  });

  it("titles each day for the day it is, so two tabs are distinguishable", async () => {
    expect(await generateMetadata({ params: Promise.resolve({ date: "2026-09-10" }) })).toEqual({
      title: "Thursday, Sep 10 — Provender",
    });
  });
});

describe("sharing", () => {
  it("hands the share control this household's live link for the date", async () => {
    dayShare.mockResolvedValue({
      token: "9xK2q7",
      expireTime: new Date("2026-09-12T12:00:00Z"),
    });

    await renderDay("2026-09-10");

    expect(dayShare).toHaveBeenCalledWith("loewer", "2026-09-10");
    expect(screen.getByText("share:http://provender.test/d/9xK2q7")).toBeInTheDocument();
  });

  it("hands it no link when the date has none", async () => {
    await renderDay("2026-09-10");

    expect(screen.getByText("share:none")).toBeInTheDocument();
  });
});
