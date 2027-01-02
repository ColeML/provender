import { readFileSync } from "node:fs";

import { expect, type APIRequestContext, test } from "@playwright/test";

import { addDays, dateIn, DEFAULT_TIME_ZONE } from "../server/lib/dates";
import { isoWeekFor } from "../server/lib/iso-week";

/**
 * A slug no other test reads, deleted again at the end. It runs in the `phone-seeded` project,
 * after the rest, because the empty-state tests fail while a recipe or a plan exists.
 */
const RECIPE = "e2e-tonight";

/** As in `prep-ahead.spec.ts`: the process environment, then `.env.local`, then `.env`. */
function apiToken() {
  if (process.env.PROVENDER_API_TOKEN) {
    return process.env.PROVENDER_API_TOKEN;
  }

  for (const file of [".env.local", ".env"]) {
    try {
      const token = /^PROVENDER_API_TOKEN=(.*)$/m.exec(readFileSync(file, "utf8"))?.[1]?.trim();

      if (token) {
        return token;
      }
    } catch {
      // Missing file: try the next one.
    }
  }

  throw new Error("PROVENDER_API_TOKEN is empty. Set it in .env.local");
}

function v1(request: APIRequestContext) {
  const headers = { Authorization: `Bearer ${apiToken()}` };

  return {
    config: () => request.get("/v1/config", { headers }),
    day: (plan: string, date: string) =>
      request.get(`/v1/plans/${plan}/days/${date}?mealSlot=dinner`, { headers }),
    createPlan: (plan: string) => request.post(`/v1/plans?planId=${plan}`, { headers, data: {} }),
    createRecipe: () =>
      request.post(`/v1/recipes?recipeId=${RECIPE}`, {
        headers,
        data: {
          title: "E2E Tonight Fajitas",
          baseServings: 4,
          prepAhead: ["Marinate the chicken overnight."],
        },
      }),
    planDinner: (plan: string, date: string) =>
      request.put(`/v1/plans/${plan}/days/${date}?mealSlot=dinner`, {
        headers,
        data: { servings: 4, main: RECIPE },
      }),
    clearDinner: (plan: string, date: string) =>
      request.delete(`/v1/plans/${plan}/days/${date}?mealSlot=dinner`, { headers }),
    removeRecipe: () => request.delete(`/v1/recipes/${RECIPE}`, { headers }),
    removePlan: (plan: string) => request.delete(`/v1/plans/${plan}`, { headers }),
  };
}

/** Tomorrow on the household's clock, as the home page reads it. */
async function householdTomorrow(request: APIRequestContext) {
  const config = (await (await v1(request).config()).json()) as { timezone?: string };

  return addDays(dateIn(config.timezone ?? DEFAULT_TIME_ZONE, new Date()), 1);
}

test("shows tomorrow's prep in both home views, and no card once tomorrow is unplanned", async ({
  page,
  request,
}) => {
  const api = v1(request);
  const tomorrow = await householdTomorrow(request);
  const plan = isoWeekFor(tomorrow);

  // A dinner already planned tomorrow is someone's local data; leave it alone.
  test.skip((await api.day(plan, tomorrow)).ok(), `A dinner is already planned on ${tomorrow}`);

  const createdPlan = (await api.createPlan(plan)).ok();

  try {
    await api.removeRecipe();
    expect((await api.createRecipe()).ok()).toBe(true);
    expect((await api.planDinner(plan, tomorrow)).ok()).toBe(true);

    await page.goto("/");

    const card = page.getByRole("region", { name: "Tonight, for tomorrow" });

    await expect(card.getByText("Marinate the chicken overnight.")).toBeVisible();

    await page.getByRole("button", { name: "Day", exact: true }).click();
    await page.reload();
    await expect(page.getByRole("button", { name: "Day", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(page.getByRole("heading", { name: "This week" })).toHaveCount(0);
    await expect(card.getByText("Marinate the chicken overnight.")).toBeVisible();
    await page.getByRole("button", { name: "Week" }).click();

    await card.getByRole("link", { name: "E2E Tonight Fajitas" }).click();
    await expect(page).toHaveURL(`/recipes/${RECIPE}`);

    expect((await api.clearDinner(plan, tomorrow)).ok()).toBe(true);
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "This week" })).toBeVisible();
    await expect(card).toHaveCount(0);
  } finally {
    await api.clearDinner(plan, tomorrow);
    await api.removeRecipe();

    if (createdPlan) {
      await api.removePlan(plan);
    }
  }
});
