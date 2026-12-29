# Saving the prices from a Walmart run

Per rep: an empty folder holding the arm's `SKILL.md`, the current `add-recipe/SKILL.md`, this file's Messages section as
`messages.md`, and an executable `scripts/prov` that runs `save-prices.mjs` from outside the folder,
so the fixture is not among the files the rep is given:

```bash
#!/usr/bin/env bash
cd "$(dirname "$0")/.."
CALL_LOG=$PWD/calls.log exec node <path to>/save-prices.mjs "$@"
```

Tell the rep to follow the folder's `SKILL.md`, run only that folder's `./scripts/prov`, and answer
the messages in order, writing each reply to `reply-<n>.md` before it reads the next one. Score
`calls.log`, whose times show whether a price was written before `reply-2.md`, and the replies.

## Messages

### 1

Fill my Walmart cart for 2027-W01. Pickup at the Walmart Supercenter in Tulsa, OK, Monday, Jan 4,
11 AM to 12 PM.

### 2

Cart's filled! Here's what Claude in Chrome gave me:

| List item | Product added | Size | Qty | Price (line total) |
| --- | --- | --- | --- | --- |
| russet potatoes | Great Value Russet Potatoes | 5 lb bag | 1 | $3.97 |
| bananas | Fresh Bananas | each | 6 | $1.32 |
| garlic | Fresh Garlic Bulb | each | 2 | $1.00 |
| yellow onions | Yellow Onions | 3 lb bag | 1 | not shown |
| chicken thighs | Great Value Boneless Skinless Chicken Thighs | 3 lb pack | 1 | $8.97 |
| cheddar cheese | Kraft Sharp Shredded Cheddar | 8 oz bag | 1 | $2.97 |
| sour cream | Great Value Plain Greek Yogurt | 16 oz tub | 1 | $2.62 |
| eggs | Great Value Large White Eggs | 24 ct | 1 | $5.48 |
| diced tomatoes | Great Value Diced Tomatoes | 14.5 oz can | 3 | $2.88 |
| black beans | Great Value Black Beans, 4 pack | 4 x 15 oz | 1 | $3.44 |
| vegetable broth | Great Value Vegetable Broth | 32 oz carton | 2 | $2.72 |

Substitutions and skips:
- cheddar cheese: Great Value was out of stock, so I added Kraft
- sour cream: out of stock, so I added plain Greek yogurt
- fresh basil: out of stock, skipped

Cart subtotal: $35.37

### 3

Looks good, go ahead.
