# Provender Coding Standards

How code is written here. Its visual counterpart is [`DESIGN.md`](DESIGN.md). Adapted from the
YouVersion Web Chapter standards by way of the Atlas codebase, and tailored to this stack:
Next.js (App Router), React 19 (React Compiler), TypeScript, Tailwind CSS 4 + shadcn/Base UI,
Drizzle, tRPC, Hono, oxlint/oxfmt, Vitest.

Prefer these principles over memorized habits from other projects — when in doubt, match what the
codebase already does.

## Core principles

- **AHA — Avoid Hasty Abstraction.** Prefer duplication over the wrong abstraction. Extract shared
  code once a pattern has proven itself, not before.
- **Readability over cleverness.** Favor explicit-but-verbose over concise-but-implicit.
- **Minimum code that solves the problem.** No speculative features, configurability, or error
  handling for impossible scenarios.
- **Consistency.** All code should look like a single person typed it.

## The architecture rule

**`server/services/*` is the only place logic lives.** Provender has three ways in — a tRPC
procedure, a REST handler, and a Server Component — and all three call the same service function.
Handlers and procedures parse input, call a service, and shape the response. They decide nothing.

This is what makes two transports safe. They cannot disagree about what a recipe is if neither of
them has an opinion. A pull request that puts a business rule in a route handler or a tRPC
procedure is wrong regardless of which transport it is in — move it into a service and call it
from both.

Services take their database handle as a parameter defaulting to the shared client, so a test can
pass a stub without mocking the module graph.

**Every exported service function takes `householdId` as its first parameter.** All data is scoped
to a household, and the failure that matters is not a wrong query but a forgotten one — a query
missing `where household_id = ?` returns every household's rows and looks entirely normal in
review. Requiring the parameter moves that mistake to compile time, and
`server/services/isolation.test.ts` proves it from the outside by asking one household what it can
see of another's. Extend that file when a service is added; it is the only thing standing between a
forgotten filter and a data leak.

A household is never named in a URL. It is resolved from the caller — `server/auth/household.ts` —
because the caller does not choose it, and putting it in the path would lengthen every resource
name to express something that is never ambiguous.

## TypeScript

- Use `interface` for component props (named `Props`); `type` for everything else.
- No `any`. Let inference do the work; add explicit types at boundaries (API shapes, exported
  functions).
- Resolve "possibly undefined" by narrowing (`if (value) { ... }`) or `??` — never by asserting.
- Avoid `as` casts. `as const` is fine; overriding a library's broken types needs a comment saying
  why the cast is safe.
- Prefer `??` over `||` for defaults: `||` swallows `""`, `0`, and `false`.
- Strict equality (`===` / `!==`).

## React

`src/components/ui/` follows upstream shadcn conventions — leave generated files as-is. These
rules govern app code.

- **Function components only**, typed with a local `interface Props`. No `React.FC`; type
  `children: React.ReactNode` explicitly.
- **Function declarations** for components and standalone functions; arrow functions for callbacks.
- **Destructure props in the signature**, not the body.
- **Derive state, don't sync it.** If a value can be computed from existing state or props, compute
  it during render.
- **Avoid `useEffect` unless it is truly external synchronization.** The React Compiler handles
  memoization — don't hand-roll `useMemo`/`useCallback` unless measurement says otherwise.
- **Conditional rendering:** guard clauses over nested ternaries. ~20+ lines of JSX in a branch
  wants to be its own component.
- Fragments instead of style-less wrapper `div`s.
- `async`/`await` with `try`/`catch` over `.then()` chains; batch independent calls with
  `Promise.all`.

## Next.js (App Router)

- **Server-first.** Pages and layouts are Server Components; add `'use client'` only at the leaves
  that need interactivity. A Server Component calls services directly — it does not fetch its own
  HTTP endpoints.
- **A page that reads live data sets `export const dynamic = "force-dynamic"`.** Otherwise Next
  prerenders it at build time, which both freezes the data and makes a reachable database a
  requirement for building.
- **Navigation:** `next/link` for internal routes; plain `<a>` for external URLs.
- **Images:** `next/image`, with `priority` on large above-the-fold images. Recipe photos
  are the exception: they can come from any host, so `recipe-photo.tsx` uses a plain `<img>`.
- **Dynamic segments are descriptive:** `[recipe_id]`, not `[id]`.
- **Environment variables:** never commit secrets. `NEXT_PUBLIC_` only for values safe in the
  browser. New secrets must be added to Vercel _and_ to `.github/workflows/web.yml` where a job
  needs them, or the deploy breaks.

## The REST API

`/v1` follows Google's API design guide (the AIPs). The full resource list is the OpenAPI document
at `/v1/openapi.json`. A handler has to honor these rules:

- `lowerCamelCase` JSON fields (AIP-140); every resource carries `name`, `createTime`,
  `updateTime` (AIP-142).
- Standard methods before custom ones. Custom methods take the `:verb` suffix (AIP-136) and are a
  last resort.
- **A custom method goes on the resource where one applies** — `POST /v1/recipes/{recipe}:scale`.
  This only works because the app uses Hono's `PatternRouter`; the default SmartRouter reads
  `:recipe:scale` as a single parameter *named* `recipe:scale`, so the real one never binds and
  every request fails validation on a field the caller did send. All four of Hono's routers were
  tried and PatternRouter is the only one that gets it right. The reasoning is in `server/api/app.ts`
  and a test in `app.test.ts` fails if the router is changed back.
- A partial update is `PATCH` with `updateMask` (AIP-134). Create takes a client-assigned id
  (AIP-133).
- `PUT` replaces a whole resource, and only four writes use it: `/v1/plans/{plan}/days/{day}`,
  `/v1/plans/{plan}/shoppingList`, `/v1/prices` and `/v1/ingredientStores`. The agent workflows
  depend on those replacing rather than merging.
- List returns `nextPageToken` and accepts `pageSize`/`pageToken`/`filter`/`orderBy`.
- Errors use the AIP-193 shape via `server/api/errors.ts`. Never return a bare string or Hono's
  default.
- The OpenAPI document at `/v1/openapi.json` is generated from the zod schemas. It is what the
  Claude Code skills read, so a route without a schema is a route they cannot discover.

## Auth

Two credentials, deliberately unrelated:

- **Browsers** sign in with one shared household password (Auth.js Credentials provider, JWT
  session, no adapter and no users table) and carry a session cookie.
- **Claude Code** sends `Authorization: Bearer $PROVENDER_API_TOKEN` to `/v1`. It never gets a
  cookie, and the cookie never authenticates `/v1`.

Enforcement is layered, and `src/proxy.ts` is *not* the security boundary — Next's own guidance is
that Proxy should not be used for session management or authorization. It checks only that a
cookie exists, so an unauthenticated browser lands on the login page instead of an error. The real
checks are `auth()` in Server Components, `protectedProcedure` in tRPC, and the bearer middleware
on `/v1`. **A new page or procedure must do its own check; do not rely on the proxy.**

The proxy skips even the cookie check on two sets of paths. `/login`, `/api/auth`, and the share
links `/r` and `/d` must answer before anyone has a session. `/v1` and `/api/trpc` answer JSON, so
a redirect to an HTML login page would be useless to them. Each refuses an unauthenticated caller
on its own.

New procedures use `protectedProcedure`. There is no bare `procedure` export, and `publicProcedure`
is named for what it is, so "I meant this to be public" and "I forgot" look different in a diff.

Browser sign-in fails closed. `registerLoginAttempt` in `server/services/login-throttle.ts`
counts each attempt in the database before the password is checked, and answers `unavailable` on
any database error, which refuses the sign-in. A database outage therefore locks browsers out,
while `/v1` still authenticates: the bearer middleware compares a token and never reads the
database.

`/v1/openapi.json` is deliberately public — it describes the API without exposing data, and an
agent needs to discover the surface before it authenticates. Everything else under `/v1` answers
401 before 404, so an unauthenticated caller cannot map which endpoints exist.

## Logging

`server/lib/log.ts` is the whole logging layer: `logWarn` and `logError` each write one JSON line
with `console`. Vercel collects what a serverless function writes to the console and expands a
JSON line into searchable fields, so a logging library would be a dependency for something the
platform already does.

- **Two levels, and they mean different things.** `warn` is the caller's fault — a wrong token, a
  wrong password. `error` is the deployment's fault — a missing environment variable, a request
  that threw. A misconfiguration and a bad caller get separate events, because the person reading
  the log has to do something different about each. Nothing quieter than `warn` exists: routine
  activity is not worth a line, so there is nothing for a third level to carry.
- **Never log a secret or anything derived from one:** no password, token, hash, or session
  cookie. Log a `reason` instead — `reason: "wrong_token"` says what happened without repeating
  what was sent.
- **Event names are dotted and stable:** `auth.bearer_rejected`, `auth.api_token_unset`. The name
  is what someone greps for, so the same failure uses the same name every time and any detail that
  varies goes in a field.
- **One line per failure.** A rejection logged in both a middleware and the handler it guards
  doubles every count read off the log.
- **Filter on `severity`, not on Vercel's Level.** Vercel's Level filter cannot separate the two
  levels for the functions this app runs. It derives that facet from the console method, and
  [documents](https://vercel.com/docs/logs/runtime#level) `console.warn` as `warning` only for
  streaming functions; in a non-streaming function it is `error`. The `/v1` handlers, the bearer
  middleware and the Auth.js callbacks are all non-streaming, so `auth.bearer_rejected` and
  `auth.api_token_unset` both land under Error there.
- **The JSON field is `severity`, not `level`.** `level` is one of the field names Vercel publishes
  for its own log search and `severity` is not, so an emitted `level` would answer that query with
  something other than the facet. Vercel's
  [knowledge base](https://vercel.com/kb/guide/add-structured-application-logs-to-vercel-functions)
  still names the field `level` in its examples, and says custom JSON fields stay filterable and
  searchable. `emit` drops a caller's `level` so a line never carries both. `message`, `method`
  and `path` are Vercel field names too, and are kept. `message` and `method` hold the same value
  in both. `path` does not: Vercel's is the route pattern, `/v1/[[...route]]` for every `/v1`
  request, while the app logs the concrete path such as `/v1/recipes/fajitas`. A drain that merges
  the two cannot assume they agree.
- **A log drain maps `severity` itself.** GCP Cloud Logging reads `severity` as a
  [special JSON field](https://docs.cloud.google.com/logging/docs/structured-logging) and spells
  warning `WARNING` in its `LogSeverity` enum, matching common severity strings beyond it. Datadog
  reserves `status` for this, so a drain there needs a
  [status remapper](https://docs.datadoghq.com/logs/log_configuration/processors/log_status_remapper/)
  pointed at `severity`; it sends any string starting with `w` to warning, so `warn` passes as-is.

## Database

- Migrations are generated (`pnpm db:generate`) and committed with the schema change that produced
  them. Edit a generated file only where the change depends on existing data — adding a NOT NULL
  column, backfilling, reordering statements drizzle-kit emitted wrongly — and say why in a comment
  at the top. `0004_scope_to_household.sql` is the worked example: drizzle-kit put the primary key
  before the column it needs, left the old key drops as placeholders it could not name, and added a
  NOT NULL column with no default.
- **A migration that touches existing rows gets a test.** `server/db/migrations.test.ts` applies the
  migrations up to the one under test, inserts rows, then applies it — which is how a claim like
  "the table was empty anyway" stops being an assumption.
- A table unreachable from `server/db/schema/index.ts` does not exist as far as migrations are
  concerned.
- Multi-statement writes go in a transaction. This is why the client is the Neon WebSocket driver
  rather than the HTTP one.

## Testing

Philosophy: **test the application the way a user uses it.**

- **Query like a user** (Testing Library priority): `getByRole`, `getByLabelText`, `getByText`.
  Avoid `data-testid` — a last resort, not a default.
- **Use `userEvent`, not `fireEvent`.** `const user = userEvent.setup()` before `render`, and
  `await` every interaction.
- **Always assert the outcome.** Every interaction is followed by an assertion that the DOM or
  system updated.
- Use `queryBy*` for `.not.toBeInTheDocument()`; `findBy*` already asserts presence.
- **Client state that lives outside React** (`localStorage`, media queries) is read with
  `useSyncExternalStore`, not `useState` plus an effect. A component renders on the server first,
  so an initialiser reading the browser store would crash or hydrate to a different value, and
  setting state in an effect starts a second render for something that was never a state change.
  `src/hooks/use-stored-flag.ts` is the reference. Note jsdom 30 provides no `localStorage`, so
  `vitest.setup.ts` installs a minimal one.
- **Component tests opt into a DOM** with `// @vitest-environment jsdom` at the top of the file.
  `environmentMatchGlobs` was removed in Vitest 4, and setting jsdom globally would make every
  service and SQL test pay for a DOM it never touches.
- **A value a screen reader would read as meaningless gets a label.** The shopping list's total is
  `aria-label="Still to buy: $6.00"` rather than a bare `$6.00` — which also makes it
  unambiguous to query, since the same figure can appear on a row.
- **Database tests run against PGlite**, a real Postgres in-process, via `createTestDb()` in
  `server/db/testing.ts`. It applies the committed migrations, so a test also fails when a
  migration and the schema disagree. Each test gets its own database, so there is no shared state
  to reset.
- **PGlite is single-connection**, so it cannot exercise two writers racing on a row. If a change
  genuinely needs that, add a Docker-backed suite for those tests specifically rather than moving
  everything off the fast path — `pnpm vitest` needs nothing installed today, locally or in CI,
  and that is worth keeping.
- **Mock the network layer, not implementation details.** For anything that is not the database,
  prefer a stub passed as a parameter over mocking modules.
- Co-locate tests as `*.test.ts(x)`. Name them by outcome (`it('applies sales tax')`).
- **When a test contradicts the code, the code is wrong until proven otherwise.** Don't loosen an
  assertion to make a run go green.

## Verification

Before considering a change done:

```bash
pnpm lint        # oxlint
pnpm fmt:check   # oxfmt
pnpm typecheck   # next typegen && tsc --noEmit
pnpm vitest run  # vitest, once
pnpm build       # catches prerender-time failures the others miss
```

Use `pnpm`, never `npm` or `yarn`.
