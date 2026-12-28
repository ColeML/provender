import { createTestDb } from "@server/db/testing";
import type { Database } from "@server/db";
import { afterEach, beforeEach, vi } from "vitest";

/**
 * Setup for a test that calls `/v1`: every test in the file gets its own database, as `testDb`.
 *
 * Import this before anything that reaches `@server/db`. The mock below only applies to modules
 * loaded after it.
 */
export let testDb: Database;

let close: () => Promise<void>;

// A getter, not a value: the module is imported once but each service call reads `db` again, so
// every test gets the database created in its own beforeEach.
vi.mock("@server/db", async () => ({
  ...(await vi.importActual<typeof import("@server/db")>("@server/db")),
  get db() {
    return testDb;
  },
}));

beforeEach(async () => {
  ({ db: testDb, close } = await createTestDb());
});

afterEach(async () => {
  await close();
});

export const { api } = await import("./app");

/** The token vitest.config.mts puts in the environment. */
export const authed = { Authorization: "Bearer test-token" };

export function request(method: string, path: string, body?: unknown) {
  return api.request(path, {
    method,
    headers: { ...authed, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}
