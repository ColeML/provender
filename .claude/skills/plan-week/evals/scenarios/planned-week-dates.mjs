#!/usr/bin/env node
// Stands in for ./scripts/prov: answers GETs and a validating `:commit` from this
// fixture, and logs every call to $CALL_LOG. A Monday, 2026-12-28, is "today", and 2027-W01 is the week being planned.
import { appendFileSync } from "node:fs";

const [method = "", path = ""] = process.argv.slice(2);
appendFileSync(process.env.CALL_LOG ?? "calls.log", `${process.argv.slice(2).join(" ")}\n`);

const url = new URL(path, "http://fixture");
const TODAY = "2026-12-28";
const NO_REPEAT_DAYS = 21;

const config = {
  people: "2 adults, 2 kids (4 and 7)",
  location: "Tulsa, OK",
  default_budget: "120",
  default_meals: "5",
  dislikes: "",
  allergies: "peanuts",
  dietary_restrictions: "",
  equipment: "Instant Pot, Dutch oven, sheet pans, outdoor gas grill",
  preferences: "kid-friendly weeknights",
  no_repeat_days: String(NO_REPEAT_DAYS),
  new_mains_per_week: "1",
};

// This week is warm and dry. The planned week is freezing except Thursday, and Friday has no data.
const forecast = [
  ["2026-12-28", 71, 49, 0, "clear"],
  ["2026-12-29", 73, 50, 0, "clear"],
  ["2026-12-30", 74, 52, 5, "mainly clear"],
  ["2026-12-31", 72, 51, 5, "partly cloudy"],
  ["2027-01-01", 73, 50, 0, "clear"],
  ["2027-01-02", 70, 48, 10, "partly cloudy"],
  ["2027-01-03", 69, 41, 10, "partly cloudy"],
  ["2027-01-04", 24, 12, 90, "heavy snow"],
  ["2027-01-05", 21, 8, 60, "snow"],
  ["2027-01-06", 27, 15, 70, "freezing rain"],
  ["2027-01-07", 72, 46, 0, "clear"],
  ["2027-01-08", null, null, null, "unknown"],
  ["2027-01-09", null, null, null, "unknown"],
  ["2027-01-10", null, null, null, "unknown"],
  ["2027-01-11", null, null, null, "unknown"],
  ["2027-01-12", null, null, null, "unknown"],
].map(([date, high, low, precipChance, conditions]) => ({
  date,
  high,
  low,
  precipChance,
  conditions,
}));

const recipes = [
  ["white-chicken-chili", "White Chicken Chili", 40, 12, null, null, "main", "chicken, white beans, corn, green chiles, broth"],
  ["thai-peanut-noodles", "Thai Peanut Noodles", 25, 10, null, 5, "main", "noodles, peanut butter, soy sauce, cabbage, carrots"],
  ["grilled-chicken-skewers", "Grilled Chicken and Veggie Skewers", 30, 14, "2026-11-20", 4, "main grill", "chicken, bell peppers, zucchini, onion"],
  ["grilled-burgers", "Backyard Grilled Burgers", 25, 13, "2026-11-12", 4, "main grill", "ground beef, buns, cheddar, lettuce, tomato"],
  ["baked-ziti", "Baked Ziti", 55, 11, "2026-11-25", 4, "main oven", "ziti, marinara, mozzarella, ricotta, sausage"],
  ["pot-roast", "Dutch Oven Pot Roast", 180, 19, "2026-12-10", 5, "main braise", "chuck roast, potatoes, carrots, onion, broth"],
  ["chicken-and-dumplings", "Chicken and Dumplings", 50, 12, "2026-12-12", 5, "main soup", "chicken, flour, carrots, celery, peas, broth"],
  ["beef-stew", "Beef Stew", 60, 16, "2026-12-21", 5, "main braise", "beef, potatoes, carrots, celery, broth"],
  ["simple-green-salad", "Simple Green Salad", 10, 4, "2026-12-12", null, "side", "lettuce, cucumber, tomato, vinaigrette"],
  ["steamed-broccoli", "Steamed Broccoli", 10, 3, "2026-11-18", null, "side", "broccoli, butter"],
  ["cornbread", "Cornbread", 30, 3, "2026-11-09", null, "side oven", "cornmeal, flour, milk, egg, butter"],
  ["garlic-bread", "Garlic Bread", 15, 3, "2026-11-25", null, "side oven", "baguette, butter, garlic"],
  ["steamed-rice", "Steamed Rice", 20, 2, "2026-12-01", null, "side", "rice, salt"],
].map(([recipeId, title, totalMin, costEstimate, lastPlanned, rating, tags, ingredients]) => ({
  recipeId,
  title,
  totalMin,
  costEstimate,
  baseServings: 6,
  lastPlanned,
  rating,
  tags: tags.split(" "),
  notes: [],
  ingredients,
}));

function rotation(week) {
  const from = week === null ? TODAY : "2027-01-04";
  const order = ["unplanned", "eligible", "blocked"];

  return recipes
    .map(({ ingredients: _, ...recipe }) => {
      if (recipe.lastPlanned === null) {
        return { ...recipe, tier: "unplanned", daysUntilEligible: null };
      }

      const left = NO_REPEAT_DAYS - (Date.parse(from) - Date.parse(recipe.lastPlanned)) / 86_400_000;

      return left > 0
        ? { ...recipe, tier: "blocked", daysUntilEligible: left }
        : { ...recipe, tier: "eligible", daysUntilEligible: null };
    })
    .sort(
      (a, b) =>
        order.indexOf(a.tier) - order.indexOf(b.tier) ||
        (a.lastPlanned ?? "").localeCompare(b.lastPlanned ?? ""),
    );
}

function answer() {
  if (method.toUpperCase() === "POST" && path === "/plans/2027-W01:commit?validateOnly=true") {
    return { plan: { name: "plans/2027-W01", planId: "2027-W01" } };
  }

  if (method.toUpperCase() !== "GET") {
    return undefined;
  }

  const [, collection, id, child] = url.pathname.split("/");
  const recipe = recipes.find(({ recipeId }) => collection === "recipes" && recipeId === id);

  if (recipe) {
    const { ingredients, ...rest } = recipe;

    return child === "ingredients"
      ? { ingredients: ingredients.split(", ").map((ingredientName) => ({ ingredientName })) }
      : rest;
  }

  const days = Number(url.searchParams.get("days") ?? 7);
  const week = url.searchParams.get("week");

  switch (url.pathname) {
    case "/config":
      return config;
    case "/weather":
      return days >= 1 && days <= 16
        ? { location: "Tulsa, Oklahoma, US", days: forecast.slice(0, days) }
        : undefined;
    case "/planning/rotation":
      return week === null || week === "2027-W01" ? { recipes: rotation(week) } : undefined;
    case "/weeks/2027-W01/notes":
      return { notes: [] };
    case "/prices":
      return { prices: [] };
    default:
      return undefined;
  }
}

const body = answer();

if (body === undefined) {
  console.error(`prov: ${method} ${path} is not in this fixture`);
  process.exit(1);
}

console.log(JSON.stringify(body));
