import { DEFAULT_TIME_ZONE } from "@server/lib/dates";

/**
 * The household settings the app knows by name. Config stays an open key/value table, so a key
 * missing here is still stored and shown, under its raw name, in the Settings page's Other section.
 *
 * Outside `server/services/` because the settings form imports it, and services are `server-only`.
 */
/**
 * `krogerStore` is picked from a ZIP code search, never typed. A `list` is stored as its items
 * joined with ", ", because the planning skills read it as written.
 */
export type SettingKind =
  | "text"
  | "longText"
  | "list"
  | "count"
  | "money"
  | "timeZone"
  | "krogerStore";

export type SettingSection = "household" | "food" | "planning" | "shopping";

export interface Setting {
  key: string;
  label: string;
  section: SettingSection;
  kind: SettingKind;
  hint?: string;
  placeholder?: string;
  /** The lowest `count` allowed, 1 when left out. */
  min?: number;
  max?: number;
  /** What the app or the planning skill uses when the key is unset, as the row shows it. */
  fallback?: string;
  /** Written alongside another setting, so it has no row of its own. */
  hidden?: true;
}

export const DEFAULT_NO_REPEAT_DAYS = 30;

export const SETTINGS: readonly Setting[] = [
  {
    key: "household",
    label: "Who's eating",
    section: "household",
    kind: "text",
    placeholder: "Two adults and a toddler",
  },
  { key: "people", label: "Servings per meal", section: "household", kind: "count" },
  {
    key: "location",
    label: "Location",
    section: "household",
    kind: "text",
    hint: "For the weather forecast.",
    placeholder: "Oklahoma City, OK",
  },
  {
    key: "timezone",
    label: "Time zone",
    section: "household",
    kind: "timeZone",
    hint: "When the home page's day starts.",
    fallback: `${DEFAULT_TIME_ZONE} (default)`,
  },
  { key: "allergies", label: "Allergies", section: "food", kind: "list" },
  { key: "dietary_restrictions", label: "Dietary restrictions", section: "food", kind: "text" },
  { key: "dislikes", label: "Dislikes", section: "food", kind: "list" },
  {
    key: "preferences",
    label: "Notes for the planner",
    section: "food",
    kind: "longText",
    placeholder: "Quick weeknights. Leftovers for lunch.",
  },
  { key: "default_meals", label: "Dinners per week", section: "planning", kind: "count", max: 7 },
  {
    key: "new_mains_per_week",
    label: "New mains per week",
    section: "planning",
    kind: "count",
    min: 0,
    max: 7,
    // The plan-week skill sets this default in its novelty quota rule. Change both together.
    fallback: "A third of the mains, rounded up (default)",
  },
  { key: "default_budget", label: "Weekly budget", section: "planning", kind: "money" },
  {
    key: "no_repeat_days",
    label: "Days before a main repeats",
    section: "planning",
    kind: "count",
    fallback: `${DEFAULT_NO_REPEAT_DAYS} days (default)`,
  },
  {
    key: "equipment",
    label: "Equipment",
    section: "planning",
    kind: "list",
    placeholder: "Instant Pot, sheet pans",
  },
  {
    key: "pantry_staples",
    label: "Pantry staples",
    section: "shopping",
    kind: "list",
    hint: "Marked as already on hand when the shopping list is built.",
    placeholder: "Salt, olive oil, flour",
  },
  { key: "kroger_location_id", label: "Kroger store", section: "shopping", kind: "krogerStore" },
  {
    key: "kroger_location_name",
    label: "Kroger store name",
    section: "shopping",
    kind: "text",
    hidden: true,
  },
];

export function findSetting(key: string): Setting | undefined {
  return SETTINGS.find((setting) => setting.key === key);
}
