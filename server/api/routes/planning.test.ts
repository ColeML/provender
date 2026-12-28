import { describe, expect, it, onTestFinished, vi } from "vitest";

import { request } from "@server/api/testing";

describe("GET /v1/planning/rotation", () => {
  it("returns every recipe with a tier", async () => {
    await request("POST", "/v1/recipes?recipeId=ziti", {
      title: "Baked Ziti",
      baseServings: 8,
      totalMin: 65,
      tags: ["italian"],
      ingredients: [],
    });

    const response = await request("GET", "/v1/planning/rotation");

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      recipes: [
        {
          name: "recipes/ziti",
          recipeId: "ziti",
          title: "Baked Ziti",
          baseServings: 8,
          tier: "unplanned",
          lastPlanned: null,
          timesPlanned: 0,
          daysUntilEligible: null,
          rating: null,
          notes: [],
        },
      ],
    });
  });

  it("counts the tier from the planned week", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-28T18:00:00Z") });
    onTestFinished(() => {
      vi.useRealTimers();
    });

    await request("POST", "/v1/recipes?recipeId=ziti", {
      title: "Baked Ziti",
      baseServings: 8,
      ingredients: [],
    });
    await request("POST", "/v1/mealHistory", {
      date: "2026-12-05",
      recipeId: "ziti",
      title: "Baked Ziti",
    });

    const today = await request("GET", "/v1/planning/rotation");
    const planned = await request("GET", "/v1/planning/rotation?week=2027-W01");

    await expect(today.json()).resolves.toMatchObject({
      recipes: [{ tier: "blocked", daysUntilEligible: 7 }],
    });
    await expect(planned.json()).resolves.toMatchObject({
      recipes: [{ tier: "eligible", daysUntilEligible: null }],
    });
  });

  it("answers 400 for a week that is not an ISO week", async () => {
    const response = await request("GET", "/v1/planning/rotation?week=next");

    expect(response.status).toBe(400);
  });
});
