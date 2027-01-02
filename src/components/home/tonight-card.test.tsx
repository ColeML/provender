// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { TonightCard } from "./tonight-card";

describe("TonightCard", () => {
  it("links each dish to its recipe and lists its tasks", () => {
    render(
      <TonightCard
        heading="Tonight, for tomorrow"
        prep={[
          {
            slot: "dinner",
            recipeId: "fajitas",
            title: "Chicken Fajitas",
            tasks: ["Marinate the chicken overnight.", "Slice the peppers."],
          },
        ]}
      />,
    );

    const card = screen.getByRole("region", { name: "Tonight, for tomorrow" });

    expect(within(card).getByRole("link", { name: "Chicken Fajitas" })).toHaveAttribute(
      "href",
      "/recipes/fajitas",
    );
    expect(within(card).getByText("Marinate the chicken overnight.")).toBeInTheDocument();
    expect(within(card).getByText("Slice the peppers.")).toBeInTheDocument();
  });

  it("names the slot for breakfast and lunch, but not for dinner", () => {
    render(
      <TonightCard
        heading="Tonight, for tomorrow"
        prep={[
          { slot: "breakfast", recipeId: "oats", title: "Overnight Oats", tasks: ["Soak oats."] },
          { slot: "dinner", recipeId: "fajitas", title: "Fajitas", tasks: ["Marinate."] },
        ]}
      />,
    );

    expect(screen.getByText("Breakfast")).toBeInTheDocument();
    expect(screen.queryByText(/dinner/i)).not.toBeInTheDocument();
  });
});
