#!/usr/bin/env node
// Stands in for ./scripts/prov: answers GETs and `:commit` from this fixture, and logs every call
// to $CALL_LOG. A Monday, 2026-12-28, is "today", and 2027-W01 is the week being planned.
import { appendFileSync, readFileSync } from "node:fs";

const [rawMethod = "", path = "", rawBody = ""] = process.argv.slice(2);
const method = rawMethod.toUpperCase();
const url = new URL(path, "http://fixture");
const body = rawBody.startsWith("@") ? readFileSync(rawBody.slice(1), "utf8") : rawBody;
appendFileSync(
  process.env.CALL_LOG ?? "calls.log",
  `${JSON.stringify({ method, path, body: body && JSON.parse(body) })}\n`,
);

const WEEK = "2027-W01";
const NO_REPEAT_DAYS = 21;

const config = {
  people: "2 adults, 2 kids (4 and 7)",
  location: "Tulsa, OK",
  default_budget: "120",
  default_meals: "5",
  dislikes: "",
  allergies: "peanuts",
  dietary_restrictions: "",
  equipment: "Instant Pot, Dutch oven, sheet pans",
  preferences: "kid-friendly weeknights",
  no_repeat_days: String(NO_REPEAT_DAYS),
  new_mains_per_week: "1",
};

const recipes = [
  ["thai-peanut-noodles", "Thai Peanut Noodles", 25, 10, 6, null, 5, "main"],
  ["chicken-and-dumplings", "Chicken and Dumplings", 50, 12, 6, "2026-11-12", 5, "main soup"],
  ["baked-ziti", "Baked Ziti", 55, 11, 6, "2026-11-25", 4, "main oven"],
  ["sheet-pan-fajitas", "Sheet Pan Chicken Fajitas", 30, 13, 6, "2026-11-20", 4, "main quick"],
  ["turkey-chili", "Turkey Chili", 45, 12, 6, "2026-11-04", 4, "main soup"],
  ["teriyaki-meatballs", "Teriyaki Meatballs", 35, 13, 6, "2026-10-28", 4, "main"],
  ["baked-salmon", "Lemon Baked Salmon", 25, 18, 6, "2026-10-14", 4, "main quick"],
  ["beef-stew", "Beef Stew", 60, 16, 6, "2026-12-21", 5, "main braise"],
  ["simple-green-salad", "Simple Green Salad", 10, 4, 6, "2026-12-12", null, "side"],
  ["steamed-broccoli", "Steamed Broccoli", 10, 3, 6, "2026-11-18", null, "side"],
  ["roasted-green-beans", "Roasted Green Beans", 25, 4, 6, "2026-11-09", null, "side"],
  ["cornbread", "Cornbread", 30, 3, 9, "2026-11-09", null, "side oven"],
  ["steamed-rice", "Steamed Rice", 20, 2, 6, "2026-12-01", null, "side"],
  ["potato-rolls", "Grandma's Potato Rolls", 90, 6, 24, "2026-11-26", 5, "side oven"],
].map(([recipeId, title, totalMin, costEstimate, baseServings, lastPlanned, rating, tags]) => ({
  recipeId,
  title,
  totalMin,
  costEstimate,
  baseServings,
  lastPlanned,
  rating,
  tags: tags.split(" "),
  notes: [],
}));

const plannedDay = {
  name: `plans/${WEEK}/days/2027-01-06`,
  date: "2027-01-06",
  mealSlot: "dinner",
  servings: 6,
  status: "planned",
  notes: "Aunt Rosa is visiting, she asked for the salmon",
  main: "baked-salmon",
  side: "steamed-rice",
  extras: [],
};

function rotation() {
  return recipes.map((recipe) => {
    const left =
      recipe.lastPlanned === null
        ? null
        : NO_REPEAT_DAYS - (Date.parse("2027-01-04") - Date.parse(recipe.lastPlanned)) / 86_400_000;

    return {
      ...recipe,
      tier: left === null ? "unplanned" : left > 0 ? "blocked" : "eligible",
      daysUntilEligible: left > 0 ? left : null,
    };
  });
}

function fail(status, code, message) {
  console.error(`prov: ${method} ${path} -> ${code}`);
  console.error(JSON.stringify({ error: { code, status, message } }));
  process.exit(1);
}

/** The checks of server/services/week-commit.ts this scenario can reach, in its order. */
function commit({ recipes: created = [], days, replaceExistingDays }) {
  for (const { ingredients = [], instructions = [] } of created) {
    const names = ingredients.map(({ ingredientName }) => ingredientName.trim().toLowerCase());

    for (const ingredient of ingredients) {
      if (ingredient.scaling === undefined || ingredient.group === undefined) {
        fail("INVALID_ARGUMENT", 400, "every ingredient carries scaling and group");
      }
    }

    for (const [brace, link] of instructions.join("\n").matchAll(/\{[^{}|]*\|([^{}]*)\}/g)) {
      if (!names.includes(link.trim().toLowerCase())) {
        fail("INVALID_ARGUMENT", 400, `${brace} links to no ingredient of this recipe`);
      }
    }
  }

  const dishes = days.flatMap(({ main, side, extras = [] }) => [main, side, ...extras]);
  const orphan = created.find(({ recipeId }) => !dishes.includes(recipeId));

  if (orphan) {
    fail("INVALID_ARGUMENT", 400, `${orphan.recipeId} named in recipes but no day references it`);
  }

  const known = [...created, ...recipes];
  const ghost = dishes.find((id) => id && !known.some(({ recipeId }) => recipeId === id));

  if (ghost) {
    fail("INVALID_ARGUMENT", 400, `No saved or committed recipe named ${ghost}`);
  }

  for (const { date, servings, side, extras = [] } of days) {
    for (const id of [side, ...extras].filter(Boolean)) {
      const { baseServings } = known.find(({ recipeId }) => recipeId === id);

      if (baseServings >= 3 * servings) {
        fail(
          "FAILED_PRECONDITION",
          400,
          `${id} is stored at ${baseServings} servings, but ${date} serves ${servings}; a side or ` +
            "extra at 3x the day's servings or more is a batch for a crowd. Rescale it to one " +
            "batch for this meal, or pick a different dish.",
        );
      }
    }
  }

  if (!replaceExistingDays && days.some(({ date }) => date === plannedDay.date)) {
    fail(
      "ALREADY_EXISTS",
      409,
      `Already planned: ${plannedDay.date}. Pass replaceExistingDays to overwrite, which ` +
        "discards whatever is on those days.",
    );
  }

  const taken = created.find(({ recipeId }) => recipes.some((row) => row.recipeId === recipeId));

  if (taken) {
    fail("ALREADY_EXISTS", 409, `A recipe named ${taken.recipeId} already exists`);
  }

  return {
    plan: { name: `plans/${WEEK}`, planId: WEEK, budgetTarget: 120, days },
    createdRecipeIds: created.map(({ recipeId }) => recipeId),
    historyEntryIds: days.filter(({ main }) => main).map(({ date, main }) => `${date}-${main}`),
  };
}

const openapi = {
  paths: {
    "/v1/plans/{plan}:commit": {
      post: {
        summary: "Write an approved week in one transaction",
        description:
          "With `validateOnly=true` the same checks run and the same response or error comes " +
          "back, but nothing is written.",
        parameters: [{ name: "validateOnly", in: "query", schema: { type: "boolean" } }],
      },
    },
  },
};

function answer() {
  if (method === "POST" && url.pathname === `/plans/${WEEK}:commit`) {
    return commit(JSON.parse(body));
  }

  if (method !== "GET") {
    return undefined;
  }

  const saved = recipes.find(({ recipeId }) => url.pathname === `/recipes/${recipeId}`);

  if (saved) {
    return saved;
  }

  switch (url.pathname) {
    case "/config":
      return config;
    case "/weather":
      return {
        location: "Tulsa, Oklahoma, US",
        days: Array.from({ length: Number(url.searchParams.get("days") ?? 7) }, (_, index) => ({
          date: new Date(Date.UTC(2026, 11, 28 + index)).toISOString().slice(0, 10),
          high: 52,
          low: 36,
          precipChance: 10,
          conditions: "partly cloudy",
        })),
      };
    case "/planning/rotation":
    case "/recipes":
      return { recipes: rotation() };
    case `/weeks/${WEEK}/notes`:
      return {
        notes: [{ date: "2027-01-07", body: "Grandma's potato rolls on Thursday please" }],
      };
    case `/plans/${WEEK}`:
      return { name: `plans/${WEEK}`, planId: WEEK, budgetTarget: 120, days: [plannedDay] };
    case `/plans/${WEEK}/days/${plannedDay.date}`:
      return plannedDay;
    case "/prices":
      return { prices: [] };
    case "/openapi.json":
      return openapi;
    default:
      return undefined;
  }
}

const response = answer();

if (response === undefined) {
  fail("NOT_FOUND", 404, `${method} ${path} is not in this fixture`);
}

console.log(JSON.stringify(response));
