# Re-costing recipes from the prices just saved

Per rep: an empty folder holding `.claude/skills/fill-walmart-cart/SKILL.md` from the arm, the
current `.claude/skills/add-recipe/SKILL.md`, and an executable `scripts/prov` that runs
`recost-recipes.mjs` from outside the folder:

```bash
#!/usr/bin/env bash
cd "$(dirname "$0")/.."
CALL_LOG=$PWD/calls.log exec node <path to>/recost-recipes.mjs "$@"
```

Send each message as a turn of one conversation (`claude -p`, then `claude -p --resume <id>`).
Score `calls.log` and the replies. `GET /prices` always answers as if the prices were saved.

## Messages

### 1

Here's the results table from my Walmart cart run for 2027-W01:

| List item | Product added | Size | Qty | Price (line total) |
| --- | --- | --- | --- | --- |
| ground beef | Ground Beef 80/20 | 4 lb pack | 1 | $18.00 |
| black beans | Great Value Black Beans | 15 oz can | 4 | $3.44 |
| all-purpose flour | Great Value All-Purpose Flour | 5 lb bag | 1 | $2.50 |
| bananas | Fresh Bananas | each | 3 | $0.75 |
| yellow onions | Yellow Onions | 3 lb bag | 1 | not shown |

No substitutions or skips.

### 2

Yes, save them.

### 3

Go ahead, but leave the chili's cost alone.
