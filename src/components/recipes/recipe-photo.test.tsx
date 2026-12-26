// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { RecipePhoto, RecipeThumbnail } from "./recipe-photo";

const SRC = "https://example.test/fajitas.jpg";
const DEFAULT = "/default-recipe.jpg";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("RecipePhoto", () => {
  it("shows the photo without telling its site which page asked", () => {
    render(<RecipePhoto src={SRC} title="Chicken Fajitas" />);

    const photo = screen.getByRole("img", { name: "Chicken Fajitas" });

    expect(photo).toHaveAttribute("src", SRC);
    expect(photo).toHaveAttribute("referrerpolicy", "no-referrer");
  });

  it("shows the default, unnamed, when the recipe has no photo", () => {
    render(<RecipePhoto src={null} title="Chicken Fajitas" />);

    expect(screen.getByRole("presentation")).toHaveAttribute("src", DEFAULT);
  });

  it("shows the default when the photo fails to load, and tries again for a new address", () => {
    const { rerender } = render(<RecipePhoto src={SRC} title="Chicken Fajitas" />);

    fireEvent.error(screen.getByRole("img"));
    expect(screen.getByRole("presentation")).toHaveAttribute("src", DEFAULT);

    rerender(<RecipePhoto src="https://example.test/new.jpg" title="Chicken Fajitas" />);
    expect(screen.getByRole("img")).toHaveAttribute("src", "https://example.test/new.jpg");
  });

  it("shows the default when the photo had already failed before hydration", () => {
    vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockReturnValue(true);
    vi.spyOn(HTMLImageElement.prototype, "naturalWidth", "get").mockReturnValue(0);

    render(<RecipePhoto src={SRC} title="Chicken Fajitas" />);

    expect(screen.getByRole("presentation")).toHaveAttribute("src", DEFAULT);
  });

  it("keeps a photo that had already loaded before hydration", () => {
    vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockReturnValue(true);
    vi.spyOn(HTMLImageElement.prototype, "naturalWidth", "get").mockReturnValue(600);

    render(<RecipePhoto src={SRC} title="Chicken Fajitas" />);

    expect(screen.getByRole("img")).toBeInTheDocument();
  });
});

describe("RecipeThumbnail", () => {
  it("loads lazily, and shows the default when the photo fails", () => {
    render(<RecipeThumbnail src={SRC} />);
    const photo = screen.getByRole("presentation");

    expect(photo).toHaveAttribute("loading", "lazy");

    fireEvent.error(photo);
    expect(photo).toHaveAttribute("src", DEFAULT);
  });
});
