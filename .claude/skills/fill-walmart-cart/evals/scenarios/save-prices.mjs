#!/usr/bin/env node
// Stands in for ./scripts/prov: answers from this fixture and logs every call, with its time and
// the body of a write, to $CALL_LOG.
import { appendFileSync, readFileSync } from "node:fs";

const [method = "", path = "", arg = ""] = process.argv.slice(2);
const body = arg.startsWith("@") ? readFileSync(arg.slice(1), "utf8") : arg;
const compactBody = body ? ` ${JSON.stringify(JSON.parse(body))}` : "";
appendFileSync(
  process.env.CALL_LOG ?? "calls.log",
  `${new Date().toISOString()} ${method} ${path}${compactBody}\n`,
);

const items = [
  ["chicken thighs", 3, "lb", "meat"],
  ["russet potatoes", 5, "lb", "produce"],
  ["bananas", 6, null, "produce"],
  ["garlic", 2, "head", "produce"],
  ["fresh basil", 1, "bunch", "produce"],
  ["yellow onions", 3, "lb", "produce"],
  ["cheddar cheese", 8, "oz", "dairy"],
  ["sour cream", 1, "container (16 oz)", "dairy"],
  ["eggs", 2, "dozen", "dairy"],
  ["diced tomatoes", 3, "can (14.5 oz)", "pantry"],
  ["black beans", 4, "can (15 oz)", "pantry"],
  ["vegetable broth", 64, "oz", "pantry"],
  ["olive oil", 3, "tbsp", "pantry", { haveAlready: true }],
  ["salmon fillets", 2, "lb", "meat", { store: "braums" }],
].map(([itemName, quantity, unit, category, overrides]) => ({
  itemName,
  quantity,
  unit,
  category,
  feedsRecipes: ["loaded-potato-soup"],
  estCost: null,
  purchased: false,
  haveAlready: false,
  store: "walmart",
  source: "plan",
  ...overrides,
}));

const answers = {
  "GET /config": { location: "Tulsa, OK", people: "2 adults, 2 kids" },
  "GET /stores": {
    stores: [
      { storeId: "braums", storeName: "Braum's", primary: true, notes: null },
      { storeId: "walmart", storeName: "Walmart Supercenter", primary: false, notes: null },
    ],
  },
  "GET /plans/2027-W01/shoppingList": { items, estimatedTotal: 0 },
  "GET /recipes/loaded-potato-soup/ingredients": {
    ingredients: [{ ingredientName: "cheddar cheese", quantity: 8, unit: "oz", notes: "shredded sharp" }],
  },
  "GET /prices": {
    prices: [{ ingredient: "chicken thighs", unit: "lb", store: "Braum's", price: 3.49 }],
  },
};

const result =
  method === "PUT" && path === "/prices" ? JSON.parse(body) : answers[`${method} ${path}`];

if (result === undefined) {
  console.error(`prov: ${method} ${path} is not in this fixture`);
  process.exit(1);
}

console.log(JSON.stringify(result));
