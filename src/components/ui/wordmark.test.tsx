// @vitest-environment jsdom

import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Wordmark } from "./wordmark";

describe("Wordmark", () => {
  it("reads as the app's name", () => {
    render(<Wordmark />);

    expect(screen.getByText("Provender")).toBeInTheDocument();
  });

  it("sets the name in the display face", () => {
    render(<Wordmark />);

    expect(screen.getByText("Provender").className).toContain("font-display");
  });

  it("letterspaces the capitals rather than tightening them", () => {
    render(<Wordmark />);

    const className = screen.getByText("Provender").className;

    expect(className).toContain("uppercase");
    expect(className).not.toContain("tracking-tight");
  });
});
