---
name: fill-walmart-cart
description: Use when the user says "fill my Walmart cart", "Walmart pickup order", wants the shopping list as a prompt for Claude in Chrome, or pastes back the results table from a Walmart cart run.
---

# Fill the Walmart cart

You write a prompt; the household pastes it into Claude in Chrome on walmart.com, where it fills a
pickup cart. Nothing here calls Walmart. The prompt fills the cart and reserves a slot, then stops:
the household places the order and pays.

## 1. Ask for the store and slot

Both change from order to order, so ask every run, in one question:

- **Pickup store.** Offer "Walmart Supercenter in `<location>`" as the default, with `location`
  from `./scripts/prov GET /config`.
- **Pickup slot.** A date and a one-hour window, such as Monday, Dec 7, 11 AM to 12 PM. There is
  no default.

## 2. Read the list

The plan is the one the user names, else the ISO week of the pickup date, so a weekend run for a
Monday pickup reads the coming week:

```bash
python3 -c 'import datetime, sys; y, w, _ = datetime.date.fromisoformat(sys.argv[1]).isocalendar(); print(f"{y}-W{w:02}")' <YYYY-MM-DD>
```

```bash
./scripts/prov GET /stores
./scripts/prov GET '/plans/<plan>/shoppingList'
```

Find the Walmart store by `storeName` (case-insensitive "walmart"), not by `primary`. When none
matches, stop and say so; when several do, ask which one.

The **lines** are the items with that store's `storeId` as `store`, `haveAlready: false` and
`purchased: false`. Every other item stays out: another store's, one already at home, one already
ticked. With no lines, stop and say so.

## 3. Write each line as it is sold

Each line reads `- <itemName>: <amount>` with an optional ` (<note>)`. Keep `itemName` exactly as
the list has it, so step 5 can check the prompt against the list; wording for the shopper goes in
the note.

- **Amounts are what a shelf sells.** Counts stay counts (`3`, `1 bunch`, `1 head`). A weight or
  volume one package covers stays plain (`2 lb`); one that takes several packages is a total plus
  a hint: `64 oz total (two 32 oz bags)`. Cans and packages
  keep their size: `3 cans (14.5 oz)`. A recipe measure becomes a container: `17 tbsp` mayonnaise
  is `1 jar (about 15 oz)`, `0.5 cup` pecans is `1 bag (about 2 oz)`.
- **The note says which product.** When the name leaves the form open ("cheddar cheese", "short
  pasta"), read the recipes in `feedsRecipes` with
  `./scripts/prov GET '/recipes/<recipe>/ingredients'` and name it: `(shredded sharp)`,
  `(penne or rotini)`, `(condensed)`, `(raw, links or bulk)`. Add what the shopper needs to pick
  well: `(any color)`, `(ripe-ish, for banana pudding)`, `(a 3-pack is fine)`, `(any fat ratio)`.
  A note never repeats the amount.

Group lines under these headings, in this order, leaving out an empty one: PRODUCE, MEAT, DAIRY,
FROZEN, BAKERY, PANTRY, OTHER. They are the items' `category` values.

## 4. Write the prompt

Write `.provender/walmart-cart.md`, replacing any earlier one. `.provender/` is gitignored. Fill
the brackets:

```markdown
Fill my Walmart pickup cart on walmart.com from the list below. I'm already signed in.

Store and time:
- Before you add anything, set the pickup store to the [pickup store], so prices and stock are for that store.
- Once the cart is filled, reserve a pickup slot from [window] on [day, date]. If that slot is taken, don't pick another one. Stop and tell me which slots are open that day.

Rules:
- For each line, search Walmart and add the product, or combination, with the lowest total price that covers the amount. When two options cost about the same, take the better unit price. Great Value or another store brand is fine.
- Buy whole packages: round up to the smallest package or combination that covers the amount, and don't overbuy past that.
- Only pick items available for pickup. If an item is out of stock, choose the closest cheap match (a similar size or brand). If there's no reasonable match, skip it.
- Don't place the order or enter payment details. Stop once the cart is filled and the slot is reserved.
- When you're done, give me a table: list item (worded as below) → product added, size, qty, line total. Then list every substitution or skip, and give the cart subtotal.

List (amount needed, notes):

[HEADING]
- [itemName]: [amount] ([note])
```

## 5. Check it against the list

```bash
./scripts/prov GET '/plans/<plan>/shoppingList' > .provender/list.json
python3 -c '
import json, re, sys
items = json.load(open(sys.argv[1]))["items"]
want = {i["itemName"] for i in items
        if i["store"] == sys.argv[2] and not i["haveAlready"] and not i["purchased"]}
text = open(sys.argv[3]).read().split("List (amount needed, notes):", 1)[1]
got = {m.group(1) for m in re.finditer(r"^- (.+?): ", text, re.M)}
print("missing:", sorted(want - got))
print("extra:", sorted(got - want))
' .provender/list.json <storeId> .provender/walmart-cart.md
```

It passes when both lists are empty. Fix the prompt until it does.

## 6. Report

The path, the line count, the store and slot in the prompt, and each line whose amount you
converted from a recipe measure. Tell the user to open walmart.com signed in, open Claude in
Chrome, and paste the file's contents, then paste its results table back here so the prices can be
saved.

## 7. Save the prices

When the household pastes the table back, work out one price per item bought. The next shopping
list is estimated from these. In a new conversation, read `/stores` and the plan's shopping list
again first, and ask which week the order was for if the household hasn't said. Match the table
against all of the Walmart store's items, ticked or not.

- **`ingredient`** is the list's `itemName`, exactly.
- **`unit`** is the list line's unit, or `each` when it has none. Use the package added instead, such
  as `bag (5 lb)`, when:
  - its size differs from the one the line names;
  - it is not sold in the line's kind of measure, such as a cup of pecans sold by the ounce; or
  - one unit costs under 10 cents, such as flour by the ounce, since prices are stored to the cent.
- **`price`** is the line total divided by the amount added, in that unit: a 2.25 lb pack of ground
  beef at $11.23 is `4.99` per `lb`, even when the list asked for 2 lb.
- **`store`** is the Walmart store's `storeName` from `/stores`.

Leave out a line with no price, a skipped line, and a substitute that is a different product, such
as turkey bacon for bacon. Another brand of the same product stays in.

Show the rows, and each line left out with the reason, and ask whether to save them. Once the
household agrees, write each row to `.provender/price.json` with your file-writing tool and send the
file. An apostrophe in a name (`confectioners' sugar`) would end a quoted shell argument.

```json
{ "ingredient": "ground beef", "unit": "lb", "store": "<storeName>", "price": 4.99 }
```

```bash
./scripts/prov PUT /prices @.provender/price.json
```

## 8. Re-cost the recipes

In the same reply that confirms the prices are saved, re-cost every recipe of the week with an
ingredient you just priced. Find them in the plan's ingredients, since an item's `feedsRecipes` can
be empty or out of date. `/plan` totals and the next week's budget add up each recipe's stored
`costEstimate`, which a new price does not change.

```bash
./scripts/prov GET '/plans/<plan>/ingredients'
./scripts/prov GET /config
./scripts/prov GET /prices
./scripts/prov GET /recipes/<recipe>
```

Price all of a recipe's ingredients the way **add-recipe** step 2 prices `costEstimate`, with three
limits:

- **One cooking.** `quantity` already is one, so leave `dayCount` out of it.
- **The amount the recipe uses**, not the package: 2 tbsp of mayonnaise from a `jar (30 oz)` at
  $4.80 is about $0.16.
- **The row just saved**, when an ingredient has several in `/prices`.

Show each recipe's stored cost, its new cost and the lines you estimated, and ask which to update.
Then, for each one the household agrees to:

```bash
./scripts/prov PATCH '/recipes/<recipe>?updateMask=costEstimate' '{"costEstimate":<cost>}'
```
