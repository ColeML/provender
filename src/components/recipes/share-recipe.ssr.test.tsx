import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";

import { ShareRecipe } from "./share-recipe";

afterEach(() => vi.unstubAllGlobals());

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

vi.mock("@/lib/trpc/client", () => ({
  useTRPC: () => ({
    recipes: {
      share: { mutationOptions: () => ({ mutationFn: vi.fn() }) },
      revokeShare: { mutationOptions: () => ({ mutationFn: vi.fn() }) },
    },
  }),
}));

// Next server-renders client components, and a render-time read of `window` there fails every recipe
// page. `window` is stubbed because the shared setup leaves one on the global even in node.
it.each([null, "9xK2q7"])("renders token %s on the server without a browser global", (token) => {
  vi.stubGlobal("window", undefined);

  expect(
    renderToStaticMarkup(
      <QueryClientProvider client={new QueryClient()}>
        <ShareRecipe recipeId="ziti" token={token} origin="https://provender.test" />
      </QueryClientProvider>,
    ),
  ).toContain("Share this recipe");
});
