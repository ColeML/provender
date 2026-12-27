// @vitest-environment jsdom

import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { SharedRecipe } from "./shared-recipe";

const fajitas = {
  title: "Chicken Fajitas",
  baseServings: 8,
  totalMin: 40,
  sourceUrl: "https://example.test/fajitas",
  imageUrl: null,
  prepAhead: [],
  instructions: ["Preheat the oven.", "Slice the peppers."],
  ingredients: [
    { id: "a", name: "chili powder", quantity: 2, unit: "Tbsp", notes: null, group: null },
    { id: "b", name: "salt", quantity: null, unit: null, notes: "to taste", group: null },
  ],
};

describe("SharedRecipe", () => {
  it("shows the title, the servings it is written for, and the times", () => {
    render(<SharedRecipe recipe={fajitas} />);

    expect(screen.getByRole("heading", { level: 1, name: "Chicken Fajitas" })).toBeInTheDocument();
    expect(screen.getByText("Serves 8")).toBeInTheDocument();
    expect(screen.getByText(/40 min/)).toBeInTheDocument();
  });

  it("lists the ingredients with their quantities, in recipe order", () => {
    render(<SharedRecipe recipe={fajitas} />);

    const items = screen.getAllByRole("listitem");

    expect(items[0]).toHaveTextContent("chili powder");
    expect(items[0]).toHaveTextContent("2 Tbsp");
    expect(items[1]).toHaveTextContent("to taste");
  });

  it("numbers the steps", () => {
    render(<SharedRecipe recipe={fajitas} />);

    expect(screen.getByText("Slice the peppers.")).toBeInTheDocument();
  });

  it("leaves the times in a step as plain text, with no timers", () => {
    render(<SharedRecipe recipe={{ ...fajitas, instructions: ["Bake 20 minutes."] }} />);

    expect(screen.getByText("Bake 20 minutes.")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("shows a marked step amount at the stored servings, without its braces", () => {
    render(
      <SharedRecipe recipe={{ ...fajitas, instructions: ["Toss with {2 Tbsp} chili powder."] }} />,
    );

    expect(screen.getByRole("list", { name: "Method" })).toHaveTextContent(
      "1Toss with 2 tbsp chili powder.",
    );
  });

  it("shows a linked step amount without its link", () => {
    render(
      <SharedRecipe
        recipe={{ ...fajitas, instructions: ["Toss with {2 Tbsp|chili powder} chili powder."] }}
      />,
    );

    expect(screen.getByRole("list", { name: "Method" })).toHaveTextContent(
      "1Toss with 2 tbsp chili powder.",
    );
  });

  // The issue's requirement: nothing household-specific reaches a stranger. The learned cost is
  // the one field on a recipe row that is about this household's shopping rather than the dish.
  it("shows no cost estimate", () => {
    const { container } = render(<SharedRecipe recipe={fajitas} />);

    expect(container.textContent).not.toMatch(/\$/);
  });

  it("offers no way into the rest of the library", () => {
    render(<SharedRecipe recipe={fajitas} />);

    const internal = screen
      .queryAllByRole("link")
      .filter((link) => !link.getAttribute("href")?.startsWith("https://example.test"));

    expect(internal).toEqual([]);
  });

  it("omits the source line entirely when the recipe has no source", () => {
    render(<SharedRecipe recipe={{ ...fajitas, sourceUrl: null, totalMin: null }} />);

    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("shows ungrouped ingredients first, then each group under its name", () => {
    render(
      <SharedRecipe
        recipe={{
          ...fajitas,
          ingredients: [
            { id: "a", name: "cod", quantity: 1, unit: "lb", notes: null, group: null },
            {
              id: "b",
              name: "cabbage",
              quantity: 2,
              unit: "cup",
              notes: null,
              group: "for the slaw",
            },
            { id: "c", name: "lime", quantity: 1, unit: "ea", notes: null, group: "sauce" },
          ],
        }}
      />,
    );

    expect(
      screen.getAllByRole("heading", { level: 3 }).map((heading) => heading.textContent),
    ).toEqual(["For the Slaw", "Sauce"]);
    expect(screen.getByRole("list", { name: "Ingredients" })).toHaveTextContent("cod");
    expect(screen.getByRole("list", { name: "For the Slaw" })).toHaveTextContent("2 cup");
    expect(screen.getByRole("list", { name: "Sauce" })).toHaveTextContent("lime");
  });

  it("shows no group headings for a recipe with no groups", () => {
    render(<SharedRecipe recipe={fajitas} />);

    expect(screen.queryAllByRole("heading", { level: 3 })).toHaveLength(0);
    expect(screen.getAllByRole("list", { name: "Ingredients" })).toHaveLength(1);
  });
});
