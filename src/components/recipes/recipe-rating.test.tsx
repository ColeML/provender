// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RecipeRating } from "./recipe-rating";

const mutate = vi.fn();

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

vi.mock("@/lib/trpc/client", () => ({
  useTRPC: () => ({
    recipes: {
      setRating: {
        mutationOptions: (options: object = {}) => ({ ...options, mutationFn: mutate }),
      },
    },
  }),
}));

function renderRating(initialRating: number | null) {
  const user = userEvent.setup();

  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { mutations: { retry: false } } })}
    >
      <RecipeRating recipeId="fajitas" initialRating={initialRating} editable />
    </QueryClientProvider>,
  );

  return user;
}

function star(count: number) {
  return screen.getByRole("button", { name: count === 1 ? "1 star" : `${count} stars` });
}

beforeEach(() => {
  mutate.mockReset().mockResolvedValue({});
});

afterEach(cleanup);

describe("the read-only rating", () => {
  function renderReadOnly(initialRating: number | null) {
    return render(
      <QueryClientProvider client={new QueryClient()}>
        <RecipeRating recipeId="fajitas" initialRating={initialRating} editable={false} />
      </QueryClientProvider>,
    );
  }

  it("reads the stored rating as 'Rated N of 5', with no buttons", () => {
    renderReadOnly(4);

    expect(screen.getByText("Rated 4 of 5")).toHaveClass("sr-only");
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("shows nothing when the recipe is unrated", () => {
    const { container } = renderReadOnly(null);

    expect(container).toBeEmptyDOMElement();
  });
});

describe("rating a recipe", () => {
  it("shows the stored rating as the pressed star", () => {
    renderRating(4);

    expect(star(4)).toHaveAttribute("aria-pressed", "true");
    expect(star(5)).toHaveAttribute("aria-pressed", "false");
  });

  it("applies a tapped star before the request finishes", async () => {
    mutate.mockReturnValue(new Promise(() => {}));
    const user = renderRating(null);

    await user.click(star(3));

    expect(star(3)).toHaveAttribute("aria-pressed", "true");
    expect(mutate.mock.calls[0][0]).toEqual({ recipeId: "fajitas", rating: 3 });
  });

  it("clears the rating when the current star is tapped again", async () => {
    const user = renderRating(3);

    await user.click(star(3));

    expect(star(3)).toHaveAttribute("aria-pressed", "false");
    expect(mutate.mock.calls[0][0]).toEqual({ recipeId: "fajitas", rating: null });
  });

  it("puts the old rating back and says so when the write fails", async () => {
    mutate.mockRejectedValue(new Error("offline"));
    const user = renderRating(2);

    await user.click(star(5));

    expect(await screen.findByRole("alert")).toHaveTextContent("Could not save that rating.");
    expect(star(2)).toHaveAttribute("aria-pressed", "true");
  });

  it("reverts to the last saved rating, not a superseded tap, when both writes fail", async () => {
    const rejecters: Array<(error: Error) => void> = [];

    mutate.mockImplementation(
      () =>
        new Promise((_resolve, reject) => {
          rejecters.push(reject);
        }),
    );
    const user = renderRating(2);

    await user.click(star(3));
    await user.click(star(4));

    // The scope serializes writes for this recipe, so the second tap's mutationFn does not run
    // until the first settles.
    rejecters[0](new Error("offline"));
    await waitFor(() => expect(rejecters).toHaveLength(2));
    rejecters[1](new Error("offline"));

    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(star(2)).toHaveAttribute("aria-pressed", "true");
  });

  function deferWrites() {
    const writes: Array<{ resolve: () => void; reject: (error: Error) => void }> = [];

    mutate.mockImplementation(
      () =>
        new Promise((resolve, reject) => {
          writes.push({ resolve: () => resolve({}), reject });
        }),
    );

    return writes;
  }

  it("reverts to an earlier tap that saved when a later tap fails", async () => {
    const writes = deferWrites();
    const user = renderRating(2);

    await user.click(star(3));
    await user.click(star(4));

    writes[0].resolve();
    await waitFor(() => expect(writes).toHaveLength(2));
    writes[1].reject(new Error("offline"));

    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(star(3)).toHaveAttribute("aria-pressed", "true");
  });

  it("keeps a later tap that saved after an earlier tap failed", async () => {
    const writes = deferWrites();
    const user = renderRating(2);

    await user.click(star(3));
    await user.click(star(4));

    writes[0].reject(new Error("offline"));
    await waitFor(() => expect(writes).toHaveLength(2));
    writes[1].resolve();

    await waitFor(() => expect(mutate).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(star(4)).toHaveAttribute("aria-pressed", "true"));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
