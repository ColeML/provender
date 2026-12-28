import { describe, expect, it } from "vitest";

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
});
