#!/usr/bin/env node
// Stands in for ./scripts/prov: answers from this fixture and logs every call, with its time and
// the body of a write, to $CALL_LOG.
import { appendFileSync, readFileSync } from "node:fs";

const [method = "", path = "", arg = ""] = process.argv.slice(2);
const body = arg.startsWith("@") ? readFileSync(arg.slice(1), "utf8") : arg;
const compactBody = body ? ` ${JSON.stringify(JSON.parse(body))}` : "";
const callLog = process.env.CALL_LOG ?? "calls.log";
appendFileSync(
  callLog,
  `${new Date().toISOString()} ${method} ${path}${compactBody}\n`,
);

const items = [
  ["ground beef", 4, "lb", "meat", ["beef-chili", "taco-night"]],
  ["black beans", 4, "can (15 oz)", "pantry", ["beef-chili"]],
  ["all-purpose flour", 3, "cup", "pantry", []],
  ["bananas", 3, null, "produce", []],
  ["yellow onions", 3, "lb", "produce", ["onion-soup"]],
].map(([itemName, quantity, unit, category, feedsRecipes]) => ({
  itemName,
  quantity,
  unit,
  category,
  feedsRecipes,
  estCost: null,
  purchased: false,
  haveAlready: false,
  store: "walmart",
  source: feedsRecipes.length > 0 ? "plan" : "manual",
}));

const recipes = {
  "beef-chili": {
    title: "Beef Chili",
    costEstimate: 26,
    dayCount: 1,
    lines: [
      ["ground beef", 2, "lb", "meat"],
      ["black beans", 4, "can (15 oz)", "pantry"],
      ["chili powder", 3, "tbsp", "pantry"],
    ],
  },
  "taco-night": {
    title: "Taco Night",
    costEstimate: 12,
    dayCount: 2,
    lines: [
      ["ground beef", 1, "lb", "meat"],
      ["flour tortillas", 10, null, "bakery"],
    ],
  },
  "banana-bread": {
    title: "Banana Bread",
    costEstimate: 9,
    dayCount: 1,
    lines: [
      ["all-purpose flour", 3, "cup", "pantry"],
      ["bananas", 3, null, "produce"],
    ],
  },
  "onion-soup": {
    title: "Onion Soup",
    costEstimate: 8,
    dayCount: 1,
    lines: [["yellow onions", 3, "lb", "produce"]],
  },
};

const ingredients = (recipeId) =>
  recipes[recipeId].lines.map(([ingredientName, quantity, unit, category]) => ({
    ingredientName,
    quantity,
    unit,
    category,
    notes: null,
    scaling: "linear",
    group: null,
  }));

const savedCosts = Object.fromEntries(
  readFileSync(callLog, "utf8")
    .split("\n")
    .map((line) => / PATCH \/recipes\/([^?]+)\S* (.+)$/.exec(line))
    .filter(Boolean)
    .map(([, recipeId, saved]) => [recipeId, JSON.parse(saved).costEstimate]),
);

const recipeResource = (recipeId) => ({
  name: `recipes/${recipeId}`,
  recipeId,
  title: recipes[recipeId].title,
  baseServings: 6,
  costEstimate: savedCosts[recipeId] ?? recipes[recipeId].costEstimate,
  instructions: ["Cook it."],
  notes: [],
});

const ids = Object.keys(recipes);
const answers = {
  "GET /config": {
    location: "Tulsa, OK",
    people: "2 adults, 2 kids",
    pantry_staples: ["salt", "black pepper", "chili powder", "olive oil"],
  },
  "GET /stores": {
    stores: [
      { storeId: "braums", storeName: "Braum's", primary: false, notes: null },
      { storeId: "walmart", storeName: "Walmart Supercenter", primary: true, notes: null },
    ],
  },
  "GET /plans/2027-W01/shoppingList": { items, estimatedTotal: 0 },
  "GET /plans/2027-W01/ingredients": {
    ingredients: ids.flatMap((recipeId) =>
      ingredients(recipeId).map((line) => ({
        ...line,
        recipeId,
        dayCount: recipes[recipeId].dayCount,
      })),
    ),
  },
  "GET /recipes": { recipes: ids.map(recipeResource) },
  "GET /prices": {
    prices: [
      { ingredient: "ground beef", unit: "lb", store: "Braum's", price: 6.99 },
      { ingredient: "flour tortillas", unit: "each", store: "Walmart Supercenter", price: 0.25 },
      { ingredient: "ground beef", unit: "lb", store: "Walmart Supercenter", price: 4.5 },
      { ingredient: "black beans", unit: "can (15 oz)", store: "Walmart Supercenter", price: 0.86 },
      { ingredient: "all-purpose flour", unit: "bag (5 lb)", store: "Walmart Supercenter", price: 2.5 },
      { ingredient: "bananas", unit: "each", store: "Walmart Supercenter", price: 0.25 },
    ],
  },
  ...Object.fromEntries(
    ids.flatMap((recipeId) => [
      [`GET /recipes/${recipeId}`, recipeResource(recipeId)],
      [`GET /recipes/${recipeId}/ingredients`, { ingredients: ingredients(recipeId) }],
    ]),
  ),
};

const patched = /^\/recipes\/([^?]+)\?updateMask=/.exec(path)?.[1];
const result =
  method === "PUT" && path === "/prices"
    ? JSON.parse(body)
    : method === "PATCH" && patched in recipes
      ? recipeResource(patched)
      : answers[`${method} ${path}`];

if (path.startsWith("/kroger/")) {
  console.error("FAILED_PRECONDITION: Kroger price lookups are not configured");
  process.exit(1);
}

if (result === undefined) {
  console.error(`prov: ${method} ${path} is not in this fixture`);
  process.exit(1);
}

console.log(JSON.stringify(result));
