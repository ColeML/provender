# Provender

> *"We have both straw and **provender** enough, and room to lodge in."*
> — Genesis 24:25 (KJV)

**Provision for the week.** An AI-driven weekly meal planner. **The AI agent
(Claude Code, Codex, Antigravity, …) is the brain**; a Next.js app with an HTTP API is
the deterministic engine that scrapes recipes, does unit math, fetches weather, and
stores the week in Postgres. The app itself is the phone-facing UI.

You talk to the agent in plain language ("plan next week — $120, 5 dinners, quick on
Monday"); it checks the weather and your history, proposes a menu with sides, scrapes
real recipes, fits your budget, and writes the week plus a combined shopping list. You
shop from your phone at `/shop`, ticking items off.

- **How the code is written:** [`coding-standards.md`](coding-standards.md)
- **How the app looks and behaves:** [`DESIGN.md`](DESIGN.md)
- **Using AI agents with it:** [`AGENTS.md`](AGENTS.md)

---

## How it works

```
You ──talk to──► AI agent ──calls──► /v1 API ──► Postgres ──► the app on your phone
                    │                    │
             (judgment: menu,      (deterministic: scrape,
              cost, scaling,        unit math, weather,
              merging)              storage)
```

The split is deliberate: **judgment stays with the agent; anything exact and repeatable
is an endpoint.** The database is the single source of truth, and the same pages the
agent writes to are the ones you read in the supermarket.

## The app

Next.js (App Router) on Vercel, with a Neon Postgres database. Its pages:

| Page              | What it is                                           |
| ----------------- | ---------------------------------------------------- |
| `/`               | This week at a glance                                |
| `/plan`           | The week's dinners, one row per date                 |
| `/plan/[date]`    | One day: breakfast, lunch, dinner, sides and extras  |
| `/recipes`        | The recipe library                                   |
| `/recipes/[slug]` | A recipe, rendered from the database for cooking     |
| `/shop`           | The shopping list, built for one hand in an aisle    |
| `/settings`       | Household settings the agent reads on every plan     |

Browsers sign in with one shared household password. Agents send
`Authorization: Bearer $PROVENDER_API_TOKEN` to `/v1` and never get a cookie.

## Using it

Day to day you talk to your agent from the repo directory. The five workflows:

| You say… | Workflow | What happens |
|---|---|---|
| "plan my week / next week, $120, 5 dinners, quick Monday" | **plan-week** | Reads settings + weather + recent history → picks mains & sides, scrapes any new recipes, fits the budget → **stops for your approval** → writes the week |
| "build my shopping list" | **build-shopping-list** | Combines the week's ingredients, merges duplicates, picks a store for each item, marks pantry staples as already on hand → writes the checklist |
| "fill my Walmart cart" | **fill-walmart-cart** | Asks for the pickup store and time → turns the list's Walmart items into a prompt for Claude in Chrome, which fills the cart and reserves the slot. You place the order and pay. Paste its results table back to save the prices and update the recipe costs you approve. Needs a Walmart store under Stores in `/settings` |
| "scale the baked ziti to 12" / "double this" | **scale-recipe** | Scales quantities on each ingredient's curve, with judgment for cook time and pans |
| "save this recipe <url>" | **add-recipe** | Scrapes, parses, costs, and stores it |

**In Claude Code:** these are slash commands — `/plan-week`, `/build-shopping-list`,
`/fill-walmart-cart`, `/scale-recipe`, `/add-recipe`.

**In other agents:** describe the task; the agent reads [`AGENTS.md`](AGENTS.md) and
follows the matching playbook in `.claude/skills/`.

A typical week:

1. **`/plan-week`** → review the proposed menu → approve → it writes the week.
2. **`/build-shopping-list`** → it writes the checklist and reports the total against your budget.
3. For a Walmart pickup, **`/fill-walmart-cart`** → paste the prompt it writes into Claude in Chrome.
   Place the order, then paste the results table back to save the prices.
4. For everything else, open `/shop` on your phone → **tick items off** while shopping.
5. Cook from `/recipes/[slug]` (ingredients, numbered steps, tappable timers, screen stays awake).

## The API

`/v1` is a REST API following Google's API design guide. `./scripts/prov METHOD PATH
[json|@file]` calls it and prints JSON, reading the token and base URL from `.env`:

```bash
./scripts/prov GET  /config
./scripts/prov POST /recipes:scrape '{"url":"https://..."}'
./scripts/prov PUT  /plans/2026-W37/days/2026-09-08 @day.json
```

The endpoint reference is the API's own spec, generated from the zod schemas that
validate every request:

```bash
./scripts/prov GET /openapi.json
```

With no `PROVENDER_BASE_URL` set, `prov` talks to the production app.

### Optional: real prices via Kroger

Budget estimates default to your learned prices, then an AI estimate. If you live near
a Kroger-family store (Kroger, Dillons, Fry's, …), set `KROGER_CLIENT_ID` and
`KROGER_CLIENT_SECRET` from a free app registered at **developer.kroger.com** (Products
and Locations APIs enabled), then pick a store with
`GET /v1/kroger/locations?zipCode=<zip>` and save the chosen `locationId` as the
`kroger_location_id` household setting. The price tier becomes **learned → Kroger →
estimate**. Without the credentials the feature is inert.

## Development

Copy `.env.example` to `.env` and fill it in — it explains each value. Then:

```bash
pnpm install
pnpm dev          # http://localhost:3000
pnpm lint         # oxlint
pnpm fmt:check    # oxfmt
pnpm typecheck    # next typegen && tsc --noEmit
pnpm vitest run   # vitest, once
pnpm build        # catches prerender failures the others miss
pnpm db:generate  # generate a migration after a schema change
```

Use `pnpm`, never `npm` or `yarn`.

## History

v1 was a Python CLI over a Google Sheet, retired in #42. Its code and design documents are at
the [`v1-python-sheets`](https://github.com/ColeML/provender/tree/v1-python-sheets) tag.
