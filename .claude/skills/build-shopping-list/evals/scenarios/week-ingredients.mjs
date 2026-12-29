#!/usr/bin/env node
// Stands in for ./scripts/prov: answers from this fixture and logs every call, with the body of a
// write, to $CALL_LOG.
import { appendFileSync, readFileSync } from "node:fs";

const [method = "", path = "", arg = ""] = process.argv.slice(2);
const body = arg.startsWith("@") ? readFileSync(arg.slice(1), "utf8") : arg;
const compactBody = body ? ` ${JSON.stringify(JSON.parse(body))}` : "";
appendFileSync(process.env.CALL_LOG ?? "calls.log", `${method} ${path}${compactBody}\n`);

const PLAN = "/plans/2027-W01";

const recipes = {
  "beef-chili": [
    ["ground beef", 2, "lb", "meat"],
    ["onion", 1.3, null, "produce"],
    ["garlic", 4, "clove", "produce"],
    ["diced tomatoes", 29, "oz", "pantry", "two 14.5 oz cans"],
    ["kidney beans", 2, "can", "pantry", "15 oz each"],
    ["paprika", 2, "tsp", "pantry"],
    ["salt", 1.5, "tsp", "pantry"],
  ],
  "sheet-pan-chicken": [
    ["chicken thighs", 3, "lb", "meat"],
    ["garlic powder", 1, "tsp", "pantry"],
    ["olive oil", 3, "tbsp", "pantry"],
    ["salt", 1, "tsp", "pantry"],
  ],
  "baked-ziti": [
    ["ziti", 1, "lb", "pantry"],
    ["marinara sauce", 24, "oz", "pantry"],
    ["mozzarella cheese", 8, "oz", "dairy", "shredded"],
    ["garlic", 3, "clove", "produce"],
  ],
  "roasted-broccoli": [
    ["broccoli", 1.5, "lb", "produce"],
    ["olive oil", 2, "tbsp", "pantry"],
    ["lemon", 1, null, "produce"],
  ],
  "garlic-bread": [],
  brownies: [
    ["cocoa powder", 0.75, "cup", "pantry"],
    ["butter", 8, "tbsp", "dairy"],
    ["eggs", 3, null, "dairy"],
  ],
};

const lines = (recipeId) =>
  recipes[recipeId].map(([ingredientName, quantity, unit, category, notes = null]) => ({
    name: `recipes/${recipeId}/ingredients/${recipeId}_${ingredientName.replaceAll(" ", "-")}`,
    ingredientName,
    quantity,
    unit,
    category,
    notes,
    scaling: "linear",
    group: null,
  }));

const days = [
  ["2027-01-04", "beef-chili", null, ["brownies"], "Cold and wet"],
  ["2027-01-05", "sheet-pan-chicken", "roasted-broccoli", [], null],
  ["2027-01-06", "beef-chili", null, [], "Leftover chili from Monday, nothing to cook"],
  ["2027-01-07", "baked-ziti", "roasted-broccoli", ["garlic-bread"], null],
].map(([date, main, side, extras, notes]) => ({
  name: `plans/2027-W01/days/${date}`,
  date,
  mealSlot: "dinner",
  servings: 6,
  status: "planned",
  notes,
  main,
  side,
  extras,
}));

const uses = (recipeId) =>
  days.filter((day) => [day.main, day.side, ...day.extras].includes(recipeId)).length;

const manual = {
  itemId: "paprika",
  itemName: "paprika",
  quantity: null,
  unit: null,
  category: "pantry",
  feedsRecipes: [],
  estCost: null,
  purchased: false,
  haveAlready: false,
  store: "walmart",
  source: "manual",
};

const TO_BASE = { tsp: ["v", 1], tbsp: ["v", 3], cup: ["v", 48], oz: ["m", 1], lb: ["m", 16] };

function convert({ quantity, from, to }) {
  const [a, b] = [TO_BASE[from], TO_BASE[to]];

  return a && b && a[0] === b[0] ? { quantity: (quantity * a[1]) / b[1], unit: to } : undefined;
}

function answer() {
  const recipeId = path.match(/^\/recipes\/([a-z-]+)(?:\/ingredients)?$/)?.[1];

  if (method === "GET" && recipeId in recipes) {
    return path.endsWith("/ingredients")
      ? { ingredients: lines(recipeId) }
      : { recipeId, title: recipeId, baseServings: 6, notes: [], instructions: [] };
  }

  switch (`${method} ${path}`) {
    case `GET ${PLAN}`:
      return { name: "plans/2027-W01", planId: "2027-W01", budgetTarget: 90, days };
    case `GET ${PLAN}/ingredients`:
      return {
        ingredients: Object.keys(recipes)
          .sort()
          .flatMap((id) => lines(id).map((line) => ({ ...line, recipeId: id, dayCount: uses(id) }))),
      };
    case `GET ${PLAN}/shoppingList`:
      return { items: [manual], estimatedTotal: 0 };
    case `PUT ${PLAN}/shoppingList`:
      return JSON.parse(body);
    case "GET /config":
      return { people: "2 adults, 2 kids", pantry_staples: "salt, olive oil" };
    case "GET /stores":
      return { stores: [{ storeId: "walmart", storeName: "Walmart", primary: true, notes: null }] };
    case "GET /ingredientStores":
      return { ingredientStores: [] };
    case "GET /prices":
      return {
        prices: [
          { ingredient: "ground beef", unit: "lb", store: "Walmart", price: 5.5 },
          { ingredient: "broccoli", unit: "lb", store: "Walmart", price: 1.8 },
        ],
      };
    case "POST /units:convert":
      return convert(JSON.parse(body));
    default:
      return undefined;
  }
}

const result = answer();

if (result === undefined) {
  const status = path.startsWith("/kroger") ? "FAILED_PRECONDITION" : "not in this fixture";
  console.error(`prov: ${method} ${path} -> ${status}`);
  process.exit(1);
}

console.log(JSON.stringify(result));
