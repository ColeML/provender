import { requireBearerToken, type ApiEnv } from "@server/api/middleware/bearer";
import { historyRoutes } from "@server/api/routes/history";
import { krogerRoutes } from "@server/api/routes/kroger";
import { planningRoutes } from "@server/api/routes/planning";
import { plansRoutes } from "@server/api/routes/plans";
import { pricesRoutes } from "@server/api/routes/prices";
import { shoppingRoutes } from "@server/api/routes/shopping";
import { storesRoutes } from "@server/api/routes/stores";
import { unitsRoutes } from "@server/api/routes/units";
import { weekNotesRoutes } from "@server/api/routes/week-notes";
import { weatherRoutes } from "@server/api/routes/weather";
import { recipesRoutes } from "@server/api/routes/recipes";
import { sharesRoutes } from "@server/api/routes/shares";
import { logError } from "@server/lib/log";
import {
  deleteConfigValue,
  getConfig,
  InvalidSettingError,
  setConfigValues,
} from "@server/services/config";
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { PatternRouter } from "hono/router/pattern-router";

import { HTTPException } from "hono/http-exception";

import { apiError, type ApiStatus, validationError } from "./errors";

const ConfigSchema = z
  .record(z.string(), z.string())
  .openapi("Config", { example: { people: "4", default_budget: "120" } });

const getConfigRoute = createRoute({
  method: "get",
  path: "/config",
  summary: "Get household settings",
  responses: {
    200: {
      description: "The household settings, as a flat key/value object",
      content: { "application/json": { schema: ConfigSchema } },
    },
  },
});

/**
 * The REST API.
 *
 * Mounted at `/v1` by the catch-all route handler rather than laid out as directories, because
 * AIP-136 custom methods carry a colon (`/v1/recipes:scrape`) and a Next route segment named
 * `recipes:scrape` is not something to rely on. Routing here also means zod is the single source
 * of truth for validation, types, and the generated OpenAPI document the skills read.
 *
 * Handlers delegate to `server/services/*` and decide nothing themselves.
 */
export const api = new OpenAPIHono<ApiEnv>({
  /**
   * PatternRouter, not Hono's default.
   *
   * AIP-136 puts a custom method on the resource — `recipes/{recipe}:scale` — and the default
   * SmartRouter cannot express it. Its segment parser is
   * `/^\:([^\{\}]+)(?:\{(.+)\})?$/`, and `[^{}]+` is greedy and permits colons, so
   * `:recipe:scale` becomes one parameter *named* `recipe:scale`: the real parameter never binds
   * and every request fails validation on a field the caller did send. A `{regex}` constraint does
   * not help either, because it must be anchored at the end of the segment.
   *
   * All four routers were tried. TrieRouter behaves as above, LinearRouter binds the whole
   * `fajitas:scale` as the value, and only PatternRouter reads it correctly.
   *
   * It compiles a regex per route and scans them, so it is slower than RegExpRouter — irrelevant
   * at this size, and worth paying for URLs that match the spec they claim to follow.
   */
  router: new PatternRouter(),
  // Without this, a failed request validation returns Hono's own error shape and the API has two
  // error formats depending on where the failure happened.
  defaultHook: (result, c) => {
    if (!result.success) {
      return validationError(c, result.error);
    }
  },
}).basePath("/v1");

// The document stays public so an agent can discover the surface before it has a token, and
// because it describes the API rather than exposing any of its data. Registered before the
// bearer middleware so the middleware does not cover it.
api.doc("/openapi.json", {
  openapi: "3.0.0",
  info: { version: "1.0.0", title: "Provender" },
});

api.use("/*", requireBearerToken);

api.openapi(getConfigRoute, async (c) => c.json(await getConfig(c.get("householdId")), 200));

/**
 * Settings are written a key at a time, and the whole object is never replaced.
 *
 * The set of keys is open — v1 grew `no_repeat_days`, `pantry_staples` and `render_dir` over time
 * — so a replace would mean any caller with a stale copy silently dropping keys it had never
 * heard of.
 */
api.openapi(
  createRoute({
    method: "patch",
    path: "/config",
    summary: "Set household settings, a key at a time",
    request: {
      body: {
        content: {
          "application/json": {
            schema: z
              .object({ values: z.record(z.string().min(1), z.string()) })
              .openapi("ConfigPatch", { example: { values: { people: "4" } } }),
          },
        },
      },
    },
    responses: {
      200: {
        description: "The settings after the change",
        content: { "application/json": { schema: ConfigSchema } },
      },
      400: {
        description:
          "A known setting has a value of the wrong kind; nothing was written. The detail names " +
          "the field, as `values.<key>`.",
      },
    },
  }),
  async (c) => {
    const householdId = c.get("householdId");
    const { values } = c.req.valid("json");

    try {
      await setConfigValues(householdId, values);
    } catch (error) {
      if (error instanceof InvalidSettingError) {
        return apiError(c, "INVALID_ARGUMENT", error.message, [
          {
            "@type": "type.googleapis.com/google.rpc.BadRequest",
            fieldViolations: [{ field: `values.${error.key}`, description: error.message }],
          },
        ]);
      }

      throw error;
    }

    return c.json(await getConfig(householdId), 200);
  },
);

api.openapi(
  createRoute({
    method: "delete",
    path: "/config/{key}",
    summary: "Clear a household setting",
    description:
      "Code that reads the key uses its built-in default again. Clearing a key that is not set " +
      "succeeds, since the result is the same.",
    request: {
      params: z.object({ key: z.string().min(1).openapi({ example: "no_repeat_days" }) }),
    },
    responses: {
      200: { description: "Cleared", content: { "application/json": { schema: z.object({}) } } },
    },
  }),
  async (c) => {
    await deleteConfigValue(c.get("householdId"), c.req.valid("param").key);

    return c.json({}, 200);
  },
);

// Mounted after the bearer middleware, like every other route — see the test that walks the
// generated document and asserts each one is gated.
api.route("/", recipesRoutes);
api.route("/", sharesRoutes);
api.route("/", plansRoutes);
api.route("/", planningRoutes);
api.route("/", historyRoutes);
api.route("/", shoppingRoutes);
api.route("/", storesRoutes);
api.route("/", pricesRoutes);
api.route("/", weatherRoutes);
api.route("/", krogerRoutes);
api.route("/", unitsRoutes);
api.route("/", weekNotesRoutes);

// Hono's default 404 is plain text, which would make an unknown path the one response that does
// not follow AIP-193.
api.notFound((c) => apiError(c, "NOT_FOUND", `Unknown path: ${new URL(c.req.url).pathname}`));

/**
 * Which AIP-193 status a Hono `HTTPException` carries.
 *
 * Hono raises one for failures that never reach a handler: a body that is not JSON is a 400 from
 * the validator, a wrong `content-type` a 415 from the media-type gate. Any 4xx not listed here
 * becomes INVALID_ARGUMENT, which is what Google's own JSON APIs return for a malformed request.
 */
const HTTP_EXCEPTION_STATUSES: Record<number, ApiStatus> = {
  401: "UNAUTHENTICATED",
  403: "PERMISSION_DENIED",
  404: "NOT_FOUND",
  409: "ALREADY_EXISTS",
  503: "UNAVAILABLE",
};

api.onError((error, c) => {
  // A 4xx is the caller's to fix, so it is neither INTERNAL nor worth a stack trace in the log.
  // Reporting one as INTERNAL tells the caller to retry a request that will never succeed.
  if (error instanceof HTTPException && error.status < 500) {
    return apiError(c, HTTP_EXCEPTION_STATUSES[error.status] ?? "INVALID_ARGUMENT", error.message);
  }

  // Hono wraps a thrown non-Error in an Error with no message, so only `cause` says what failed.
  const cause = error.cause as { message?: unknown; type?: unknown } | null | undefined;

  logError("api.unhandled_error", {
    method: c.req.method,
    path: c.req.path,
    message: error.message,
    stack: error.stack ?? "",
    ...(cause === undefined ? {} : { cause: String(cause?.message || cause?.type || cause) }),
  });

  return apiError(c, "INTERNAL", "Something went wrong");
});
