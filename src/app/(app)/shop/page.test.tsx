// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

import { REQUESTED_PATH_HEADER } from "@/lib/login-url";

const session = vi.fn<() => Promise<{ user: { name: string } } | null>>();
const redirect = vi.fn<(url: string) => never>();
const shoppingWeek = vi.fn();
const findPlan = vi.fn();
const listItems = vi.fn();
const listStores = vi.fn();
const requestHeaders = new Headers();

vi.mock("next/headers", () => ({ headers: async () => requestHeaders }));
vi.mock("next/navigation", () => ({ redirect: (url: string) => redirect(url) }));
vi.mock("../../../../auth", () => ({ auth: () => session() }));
vi.mock("@server/services/plans", () => ({
  findPlan: (...args: unknown[]) => findPlan(...args),
}));
vi.mock("@server/services/shopping", () => ({
  listItems: (...args: unknown[]) => listItems(...args),
  shoppingWeek: (...args: unknown[]) => shoppingWeek(...args),
}));
vi.mock("@server/services/stores", () => ({
  listStores: (...args: unknown[]) => listStores(...args),
}));

const { default: Shop } = await import("./page");

const noWeek = Promise.resolve({});

beforeEach(() => {
  redirect.mockReset();
  shoppingWeek.mockReset();
  findPlan.mockReset();
  listItems.mockReset();
  session.mockResolvedValue(null);
  shoppingWeek.mockResolvedValue({ planId: "2026-W39", plan: undefined });
  findPlan.mockResolvedValue(undefined);
  listItems.mockResolvedValue([]);
  listStores.mockResolvedValue([]);
  requestHeaders.set(REQUESTED_PATH_HEADER, "/shop");
});

describe("shop", () => {
  // An unverified session cookie gets past the proxy, so this redirect — not the proxy's — is what
  // a visitor with a stale one sees, and it has to remember where they were going (#93).
  it("sends a signed-out visitor to the login page, remembering this page", async () => {
    await Shop({ searchParams: noWeek });

    expect(redirect).toHaveBeenCalledWith("/login?from=%2Fshop");
  });

  describe("signed in", () => {
    beforeEach(() => {
      session.mockResolvedValue({ user: { name: "Cole" } });
    });

    it("shows the current week when no week is asked for", async () => {
      shoppingWeek.mockResolvedValue({ planId: "2026-W39", plan: { budgetTarget: "120" } });

      await Shop({ searchParams: noWeek });

      expect(shoppingWeek).toHaveBeenCalled();
      expect(findPlan).not.toHaveBeenCalled();
      expect(listItems).toHaveBeenCalledWith(expect.anything(), "2026-W39");
    });

    // The point of the feature: shopping on Sunday for the week that starts tomorrow.
    it("shows the week that was asked for", async () => {
      findPlan.mockResolvedValue({ id: "2026-W40", budgetTarget: "120" });

      await Shop({ searchParams: Promise.resolve({ week: "2026-W40" }) });

      expect(findPlan).toHaveBeenCalledWith(expect.anything(), "2026-W40");
      expect(shoppingWeek).not.toHaveBeenCalled();
      expect(listItems).toHaveBeenCalledWith(expect.anything(), "2026-W40");
    });

    it("reads the items added ahead to a week that has no plan", async () => {
      const page = await Shop({ searchParams: Promise.resolve({ week: "2026-W44" }) });

      expect(listItems).toHaveBeenCalledWith(expect.anything(), "2026-W44");
      expect(page.props).toMatchObject({ planId: "2026-W44", planned: false });
    });

    /**
     * `shoppingWeek` falls back to the most recent plan, so the default view can show a
     * week that is not today's. The way back must still be hidden there, or it reloads this page.
     */
    it("marks the default view as default even when it fell back to an older week", async () => {
      shoppingWeek.mockResolvedValue({ planId: "2026-W36", plan: { budgetTarget: "120" } });

      const page = await Shop({ searchParams: noWeek });

      expect(page.props.atDefault).toBe(true);
      expect(page.props.planId).toBe("2026-W36");
    });

    it("marks an explicitly asked-for week as not the default view", async () => {
      findPlan.mockResolvedValue({ id: "2026-W40", budgetTarget: "120" });

      const page = await Shop({ searchParams: Promise.resolve({ week: "2026-W40" }) });

      expect(page.props.atDefault).toBe(false);
    });

    it("hands the list the household's stores, by id and name only", async () => {
      shoppingWeek.mockResolvedValue({ planId: "2026-W39", plan: { budgetTarget: "120" } });
      listStores.mockResolvedValue([
        { id: "aldi", name: "Aldi", notes: "Cheapest produce", primary: true },
      ]);

      const page = await Shop({ searchParams: noWeek });

      expect(page.props.stores).toEqual([{ id: "aldi", name: "Aldi" }]);
    });

    // `?week=` is user-editable, so a typo must not become a 500 or an unnavigable page.
    it("falls back to the current week when the parameter is not an ISO week", async () => {
      shoppingWeek.mockResolvedValue({ planId: "2026-W39", plan: { budgetTarget: "120" } });

      await Shop({ searchParams: Promise.resolve({ week: "not-a-week" }) });

      expect(findPlan).not.toHaveBeenCalled();
      expect(shoppingWeek).toHaveBeenCalled();
    });
  });
});
