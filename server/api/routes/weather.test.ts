import { afterEach, describe, expect, it, vi } from "vitest";

import { request } from "@server/api/testing";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("GET /v1/weather", () => {
  it("asks the forecast for the number of days requested", async () => {
    const fetched = vi.fn(async (url: string) =>
      Response.json(
        url.includes("geocoding-api")
          ? { results: [{ name: "Tulsa", latitude: 36.1, longitude: -95.9 }] }
          : { daily: { time: ["2027-01-10"], temperature_2m_max: [24] } },
      ),
    );
    vi.stubGlobal("fetch", fetched);

    const response = await request("GET", "/v1/weather?location=Tulsa&days=14");

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      days: [{ date: "2027-01-10", high: 24 }],
    });
    expect(fetched).toHaveBeenLastCalledWith(
      expect.stringContaining("forecast_days=14"),
      expect.anything(),
    );
  });
});
