// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";

import { RecipeLibrary, type LibraryRecipe } from "./recipe-library";

const LIBRARY: LibraryRecipe[] = [
  {
    recipeId: "fajitas",
    title: "Chicken Fajitas",
    imageUrl: "https://example.test/fajitas.jpg",
    baseServings: 8,
    totalMin: 30,
    tags: ["mexican", "quick"],
    rating: 4,
  },
  {
    recipeId: "teriyaki",
    title: "Instant Pot Teriyaki Chicken",
    imageUrl: null,
    baseServings: 8,
    totalMin: 45,
    tags: ["instant pot", "kid-friendly"],
    rating: null,
  },
  {
    recipeId: "ziti",
    title: "Baked Ziti",
    imageUrl: null,
    baseServings: 8,
    totalMin: null,
    tags: [],
    rating: null,
  },
];

function renderLibrary() {
  const user = userEvent.setup();

  render(<RecipeLibrary recipes={LIBRARY} />);

  return user;
}

afterEach(cleanup);

describe("the recipe library", () => {
  it("lists everything, linked", () => {
    renderLibrary();

    expect(screen.getAllByRole("link")).toHaveLength(3);
    expect(screen.getByRole("link", { name: /Baked Ziti/ })).toHaveAttribute(
      "href",
      "/recipes/ziti",
    );
  });

  it("shows a thumbnail only for a recipe with a photo", () => {
    renderLibrary();

    const photos = screen
      .getAllByRole("link")
      .map((link) => link.querySelector("img")?.getAttribute("src"));

    expect(photos).toEqual(["https://example.test/fajitas.jpg", undefined, undefined]);
  });

  it("searches the title", async () => {
    const user = renderLibrary();

    await user.type(screen.getByRole("searchbox"), "ziti");

    expect(screen.getAllByRole("link")).toHaveLength(1);
    expect(screen.getByText("1 of 3")).toBeInTheDocument();
  });

  it("searches tags too, so a tag is as good as a name", async () => {
    const user = renderLibrary();

    await user.type(screen.getByRole("searchbox"), "instant pot");

    expect(screen.getAllByRole("link")).toHaveLength(1);
    expect(screen.getByRole("link", { name: /Teriyaki/ })).toBeInTheDocument();
  });

  it("matches every term, not just one of them", async () => {
    const user = renderLibrary();

    await user.type(screen.getByRole("searchbox"), "chicken mexican");

    expect(screen.getAllByRole("link")).toHaveLength(1);
    expect(screen.getByRole("link", { name: /Fajitas/ })).toBeInTheDocument();
  });

  it("ignores case", async () => {
    const user = renderLibrary();

    await user.type(screen.getByRole("searchbox"), "ZITI");

    expect(screen.getAllByRole("link")).toHaveLength(1);
  });

  it("tells an empty library apart from a search that found nothing", () => {
    render(<RecipeLibrary recipes={[]} />);

    expect(screen.getByText(/No recipes saved yet/)).toBeInTheDocument();
    expect(screen.queryByText(/Nothing matches/)).toBeNull();
    expect(screen.getByText("1 Timothy 6:17 · CSB")).toBeInTheDocument();
  });

  it("says so when nothing matches, with no verse over a search in progress", async () => {
    const user = renderLibrary();

    await user.type(screen.getByRole("searchbox"), "sushi");

    expect(screen.queryAllByRole("link")).toHaveLength(0);
    expect(screen.getByText(/Nothing matches/)).toBeInTheDocument();
    expect(screen.queryByText(/· CSB$/)).toBeNull();
  });

  it("shows a rated recipe's rating and leaves an unrated one bare", () => {
    renderLibrary();

    expect(screen.getByRole("link", { name: /of 5,.*8 servings/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Baked Ziti/ })).not.toHaveTextContent(/rated/);
  });

  it("says one serving, not one servings", () => {
    render(<RecipeLibrary recipes={[{ ...LIBRARY[0], baseServings: 1 }]} />);

    expect(screen.getByRole("link")).toHaveTextContent(/1 serving · 30 min/);
  });

  it("omits the time for a recipe that has none", () => {
    renderLibrary();

    expect(screen.getByRole("link", { name: /Baked Ziti/ })).toHaveTextContent(/8 servings$/);
  });
});
