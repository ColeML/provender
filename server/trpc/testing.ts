import type { Database } from "@server/db";

import { createCallerFactory } from "./init";
import { appRouter } from "./routers";

/**
 * A signed-in caller, with the context `createContext` builds once `auth()` resolves.
 *
 * No `user.id`: `authorize()` returns one, but Auth.js's default session callback copies only
 * name/email/image off the token, so a real session never carries it.
 */
export function callerFor(db: Database, householdId = "loewer") {
  return createCallerFactory(appRouter)({
    db,
    session: { user: { name: "Household" }, expires: "2099-01-01T00:00:00.000Z" },
    householdId,
  });
}

export function signedOutCaller(db: Database) {
  return createCallerFactory(appRouter)({ db, session: null, householdId: null });
}
