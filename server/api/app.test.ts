import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createTestDb } from "@server/db/testing";
import type { Database } from "@server/db";

let testDb: Database;
let close: () => Promise<void>;

vi.mock("@server/db", async () => {
  const actual = await vi.importActual<typeof import("@server/db")>("@server/db");

  return {
    ...actual,
    get db() {
      return testDb;
    },
  };
});

const { db } = await import("@server/db");
const { api } = await import("./app");
const { appRouter } = await import("@server/trpc/routers");
const { createCallerFactory } = await import("@server/trpc/init");
const { setConfigValue } = await import("@server/services/config");

/** The token vitest.config.mts puts in the environment. */
const authed = { headers: { Authorization: "Bearer test-token" } };

const householdId = "loewer";

/**
 * A signed-in context, as `createContext` builds one after `auth()` resolves.
 *
 * No `user.id`: `authorize()` returns one, but Auth.js's default session callback copies only
 * name/email/image off the token, so a real session never carries it.
 */
const session = { user: { name: "Household" }, expires: "2099-01-01" };

beforeEach(async () => {
  ({ db: testDb, close } = await createTestDb());
  await setConfigValue(householdId, "people", "4", testDb);
  await setConfigValue(householdId, "default_budget", "120", testDb);
});

afterEach(async () => {
  await close();
});

describe("GET /v1/config", () => {
  it("returns the settings as a flat object", async () => {
    const response = await api.request("/v1/config", authed);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ people: "4", default_budget: "120" });
  });
});

describe("PATCH /v1/config", () => {
  function patch(values: Record<string, string>) {
    return api.request("/v1/config", {
      method: "PATCH",
      headers: { ...authed.headers, "content-type": "application/json" },
      body: JSON.stringify({ values }),
    });
  }

  it("answers 400 INVALID_ARGUMENT for a bad count, and writes nothing", async () => {
    const response = await patch({ location: "Edmond, OK", people: "lots" });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: { status: "INVALID_ARGUMENT", message: expect.stringContaining("Servings per meal") },
    });
    await expect((await api.request("/v1/config", authed)).json()).resolves.toEqual({
      people: "4",
      default_budget: "120",
    });
  });

  it("reads and writes the household time zone", async () => {
    const response = await patch({ timezone: "America/New_York" });

    expect(response.status).toBe(200);
    await expect((await api.request("/v1/config", authed)).json()).resolves.toMatchObject({
      timezone: "America/New_York",
    });
  });

  it("answers 400 naming the field for a zone that does not exist, and writes nothing", async () => {
    const response = await patch({ location: "Edmond, OK", timezone: "Central" });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: {
        status: "INVALID_ARGUMENT",
        message: expect.stringContaining("Time zone"),
        details: [
          {
            "@type": "type.googleapis.com/google.rpc.BadRequest",
            fieldViolations: [{ field: "values.timezone", description: expect.any(String) }],
          },
        ],
      },
    });
    await expect((await api.request("/v1/config", authed)).json()).resolves.toEqual({
      people: "4",
      default_budget: "120",
    });
  });

  it("accepts any text for a key it does not know", async () => {
    const response = await patch({ render_dir: "~/menus" });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ render_dir: "~/menus" });
  });
});

describe("DELETE /v1/config/{key}", () => {
  it("clears the key, and GET no longer returns it", async () => {
    const response = await api.request("/v1/config/default_budget", {
      method: "DELETE",
      ...authed,
    });

    expect(response.status).toBe(200);
    await expect((await api.request("/v1/config", authed)).json()).resolves.toEqual({
      people: "4",
    });
  });

  it("answers 200 for a key that is not set", async () => {
    const response = await api.request("/v1/config/stores", { method: "DELETE", ...authed });

    expect(response.status).toBe(200);
  });
});

describe("config.set", () => {
  const caller = () => createCallerFactory(appRouter)({ db, session, householdId });

  it("writes the one key it is given", async () => {
    await caller().config.set({ key: "people", value: "6" });

    await expect(caller().config.get()).resolves.toEqual({ people: "6", default_budget: "120" });
  });

  it("refuses a bad money value as BAD_REQUEST with the service's message", async () => {
    await expect(
      caller().config.set({ key: "default_budget", value: "$90" }),
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: expect.stringContaining("Weekly budget"),
    });
  });
});

describe("config.delete", () => {
  it("clears the one key it is given", async () => {
    const caller = createCallerFactory(appRouter)({ db, session, householdId });

    await caller.config.delete({ key: "people" });

    await expect(caller.config.get()).resolves.toEqual({ default_budget: "120" });
  });
});

describe("the two transports", () => {
  /**
   * The drift guard. REST and tRPC exist side by side because each suits a different caller, and
   * that is only safe while neither of them decides anything — both delegate to the same service.
   */
  it("return the same thing for the same resource", async () => {
    const caller = createCallerFactory(appRouter)({ db, session, householdId });

    const [restResponse, viaTrpc] = await Promise.all([
      api.request("/v1/config", authed),
      caller.config.get(),
    ]);
    const viaRest = await restResponse.json();

    expect(viaRest).toEqual(viaTrpc);
  });

  it("both refuse an unauthenticated caller", async () => {
    const caller = createCallerFactory(appRouter)({ db, session: null, householdId: null });

    const response = await api.request("/v1/config");

    expect(response.status).toBe(401);
    await expect(caller.config.get()).rejects.toThrow("Not signed in");
  });
});

describe("unknown paths", () => {
  it("use the AIP-193 error shape rather than Hono's plain-text 404", async () => {
    const response = await api.request("/v1/nope", authed);

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toEqual({
      error: { code: 404, message: "Unknown path: /v1/nope", status: "NOT_FOUND" },
    });
  });

  it("answer 401 before 404 when unauthenticated, so the surface cannot be mapped", async () => {
    const response = await api.request("/v1/nope");

    expect(response.status).toBe(401);
  });
});

describe("every documented route", () => {
  /**
   * The structural guard. Bearer enforcement depends on registration order — `api.use()` only
   * covers routes registered after it — so a future `api.openapi(...)` added above that line
   * would ship unauthenticated and every existing test would still pass. This walks the generated
   * document instead of naming paths, so it covers routes that do not exist yet.
   */
  it("requires a token, except the document itself", async () => {
    const document = (await (await api.request("/v1/openapi.json")).json()) as {
      paths: Record<string, Record<string, unknown>>;
    };

    const routes = Object.entries(document.paths).flatMap(([path, methods]) =>
      Object.keys(methods).map((method) => ({ path, method })),
    );

    expect(routes.length).toBeGreaterThan(0);

    for (const { path, method } of routes) {
      const response = await api.request(path, { method: method.toUpperCase() });

      expect(response.status, `${method.toUpperCase()} ${path} is not gated`).toBe(401);
    }
  });
});

describe("a custom method on a resource", () => {
  /**
   * The guard on the router choice.
   *
   * AIP-136 puts a custom method on the resource, and only PatternRouter of Hono's four can route
   * a colon straight after a path parameter — the others read `:recipe:scale` as one parameter
   * named `recipe:scale`, so the real one never binds. Swapping the router back would break this
   * and nothing else, silently.
   */
  it("binds the path parameter that precedes the colon", async () => {
    const response = await api.request("/v1/recipes/no-such-recipe:scale", {
      method: "POST",
      headers: { ...authed.headers, "content-type": "application/json" },
      body: JSON.stringify({ targetServings: 8 }),
    });

    // 404 with the id in the message proves the parameter bound and the lookup ran. A 400 would
    // mean it never arrived, which is what every other router produces.
    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toMatchObject({
      error: { status: "NOT_FOUND", message: expect.stringContaining("no-such-recipe") },
    });
  });

  it("is advertised at its resource path", async () => {
    const document = (await (await api.request("/v1/openapi.json")).json()) as {
      paths: Record<string, unknown>;
    };

    expect(document.paths).toHaveProperty("/v1/recipes/{recipe}:scale");
  });
});

describe("the OpenAPI document", () => {
  it("is served without a token, so an agent can discover the surface first", async () => {
    const response = await api.request("/v1/openapi.json");
    const document = (await response.json()) as { paths: Record<string, unknown> };

    expect(response.status).toBe(200);
    expect(document.paths).toHaveProperty("/v1/config");
  });
});

describe("the recipe schemas in the OpenAPI document", () => {
  it("carry prepAhead on the recipe, its input, and the update body", async () => {
    const document = (await (await api.request("/v1/openapi.json")).json()) as {
      components: { schemas: Record<string, { properties: Record<string, unknown> }> };
      paths: Record<
        string,
        Record<
          string,
          {
            requestBody?: {
              content: Record<string, { schema: { properties: Record<string, unknown> } }>;
            };
          }
        >
      >;
    };

    expect(document.components.schemas.Recipe.properties).toHaveProperty("prepAhead");
    expect(document.components.schemas.RecipeInput.properties).toHaveProperty("prepAhead");
    expect(
      document.paths["/v1/recipes/{recipe}"].patch.requestBody?.content["application/json"].schema
        .properties,
    ).toHaveProperty("prepAhead");
  });
});

describe("the ingredient schemas in the OpenAPI document", () => {
  it("carry group on the ingredient, and require it, nullable, on the input", async () => {
    const document = (await (await api.request("/v1/openapi.json")).json()) as {
      components: {
        schemas: Record<string, { properties: Record<string, unknown>; required?: string[] }>;
      };
    };
    const { Ingredient, IngredientInput } = document.components.schemas;

    expect(Ingredient.properties).toHaveProperty("group");
    expect(IngredientInput.required).toContain("group");
    expect(IngredientInput.properties.group).toMatchObject({ maxLength: 40 });
  });
});

describe("a body that is not JSON", () => {
  it("is the caller's error, not the server's", async () => {
    const response = await api.request("/v1/units:convert", {
      method: "POST",
      headers: { ...authed.headers, "content-type": "application/json" },
      body: '{"quantity":24,"from":"tbsp","to":',
    });

    // 500 would tell the agent the server is broken and the request is worth retrying. It isn't.
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: { status: "INVALID_ARGUMENT" },
    });
  });
});

describe("a content-type the endpoint does not accept", () => {
  it("is the caller's error too", async () => {
    const response = await api.request("/v1/units:convert", {
      method: "POST",
      headers: { ...authed.headers, "content-type": "text/plain" },
      body: "24 tbsp in cups",
    });

    // Hono's media-type gate raises a 415, which has no AIP-193 code of its own.
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: { status: "INVALID_ARGUMENT" },
    });
  });
});

describe("a failure that is not an Error", () => {
  it("logs what was thrown, because the wrapper Hono puts around it has no message", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(testDb, "select").mockImplementation(() => {
      throw { type: "error", message: "connection refused" };
    });

    const response = await api.request("/v1/config", authed);

    expect(response.status).toBe(500);
    expect(JSON.parse(String(error.mock.calls[0]?.[0]))).toMatchObject({
      event: "api.unhandled_error",
      message: "",
      cause: "connection refused",
    });

    error.mockRestore();
  });
});
