// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const params = { current: new URLSearchParams() };
const pathname = { current: "/plan" };

vi.mock("next/navigation", () => ({
  useSearchParams: () => params.current,
  usePathname: () => pathname.current,
}));

const { BareSurfaceLinks, SurfaceLinks } = await import("./surface-links");

afterEach(cleanup);

function renderAt(query: string, path = "/plan") {
  params.current = new URLSearchParams(query);
  pathname.current = path;

  render(<SurfaceLinks />);
}

describe("SurfaceLinks", () => {
  it("links the surfaces bare when no week is selected", () => {
    renderAt("");

    expect(screen.getByRole("link", { name: "Plan" })).toHaveAttribute("href", "/plan");
    expect(screen.getByRole("link", { name: "Shop" })).toHaveAttribute("href", "/shop");
  });

  // The point: pick a week on one surface and the other opens on it too.
  it("carries the selected week to the other week-shaped surface", () => {
    renderAt("week=2026-W40");

    expect(screen.getByRole("link", { name: "Plan" })).toHaveAttribute(
      "href",
      "/plan?week=2026-W40",
    );
    expect(screen.getByRole("link", { name: "Shop" })).toHaveAttribute(
      "href",
      "/shop?week=2026-W40",
    );
  });

  it("leaves the surfaces that have no week alone", () => {
    renderAt("week=2026-W40");

    expect(screen.getByRole("link", { name: "Notes" })).toHaveAttribute("href", "/notes");

    expect(screen.getByRole("link", { name: "Recipes" })).toHaveAttribute("href", "/recipes");
  });

  // Notes steps through its own weeks; one picked there is not the week to plan or shop for.
  it("does not carry a week picked on Notes to Plan or Shop", () => {
    renderAt("week=2026-W44", "/notes");

    expect(screen.getByRole("link", { name: "Plan" })).toHaveAttribute("href", "/plan");
    expect(screen.getByRole("link", { name: "Shop" })).toHaveAttribute("href", "/shop");
  });

  // A junk parameter must not be propagated across the app by the header.
  it("drops a week that is not an ISO week", () => {
    renderAt("week=not-a-week");

    expect(screen.getByRole("link", { name: "Plan" })).toHaveAttribute("href", "/plan");
  });

  it("sits Notes between Plan and Shop, and leaves Settings to the header's gear", () => {
    renderAt("");

    expect(screen.getAllByRole("link").map((link) => link.textContent)).toEqual([
      "Plan",
      "Notes",
      "Shop",
      "Recipes",
    ]);
  });
});

describe("the open surface", () => {
  it.each([
    { path: "/plan", name: "Plan", current: "page" },
    { path: "/plan/2026-09-08", name: "Plan", current: true },
    { path: "/recipes/ziti", name: "Recipes", current: true },
  ])("marks only $name at $path", ({ path, name, current }) => {
    renderAt("", path);

    expect(screen.getByRole("link", { current })).toHaveAccessibleName(name);
    expect(screen.getAllByRole("link", { current: false })).toHaveLength(3);
  });

  it("marks no tab on a page outside the four surfaces", () => {
    renderAt("", "/settings");

    expect(screen.getAllByRole("link", { current: false })).toHaveLength(4);
  });
});

describe("BareSurfaceLinks", () => {
  // The Suspense fallback: a route that stops being dynamic should lose the week, not the nav.
  it("renders every surface with no week on it", () => {
    render(<BareSurfaceLinks />);

    expect(screen.getByRole("link", { name: "Plan" })).toHaveAttribute("href", "/plan");
    expect(screen.getByRole("link", { name: "Shop" })).toHaveAttribute("href", "/shop");
    expect(screen.getByRole("link", { name: "Recipes" })).toHaveAttribute("href", "/recipes");
  });
});
