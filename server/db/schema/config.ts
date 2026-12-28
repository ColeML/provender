import { pgTable, primaryKey, text, timestamp } from "drizzle-orm/pg-core";

import { households } from "./households";

/**
 * Household settings, as key/value pairs.
 *
 * Key/value rather than one column per setting because the set of keys is open, so a new setting
 * needs no migration.
 */
export const config = pgTable(
  "config",
  {
    householdId: text("household_id")
      .notNull()
      .references(() => households.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    value: text("value").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  // Keys are unique per household, not globally: two households both have a `people` setting.
  (table) => [primaryKey({ columns: [table.householdId, table.key] })],
);
