# Provender Design

Visual counterpart to [`coding-standards.md`](coding-standards.md). That file governs how code is
written; this one governs how the app looks and behaves. Read both before building a screen.

Provender is a household meal planner used by two people in three different situations, and the
situation — not the screen size alone — is what the design has to serve.

## The three surfaces

| Surface           | Where it is used                          | What that demands                                   |
| ----------------- | ----------------------------------------- | --------------------------------------------------- |
| `/plan`           | On a phone, fixing a night or two         | Reads as a menu, every edit one tap from its row    |
| `/shop`           | One-handed, in a supermarket aisle        | Big targets, high contrast, forgiving of bad signal |
| `/recipes/[slug]` | At the stove, hands wet or full           | Large type, one step at a time, screen stays awake  |

Claude Code picks the menu, so `/plan` is for reading the week and changing a night or two. All three
are phone screens first; on desktop they center in a single column rather than growing a second
layout to maintain.

A `/plan` row leads with the date and the main dish, with sides and extras as chips below it. Rows are
separated by space, not rules, and today is the one block filled with `primary`. The home page (`/`)
uses the same rows to show the week at a glance: its dishes link to their recipes, it lists breakfast
and lunch too, and it has no edit controls.
A Day | Week switch beside its title narrows it to one day's row, with arrows to the week's other days.

The day page (`/plan/[date]`), the recipe library and `/notes` use the same row spacing and title
weight. The day page and the library put each dish's facts on a muted sans line, with its photo on the
right. `/notes` leads with the date block, and a note for no particular day says "Any day" there.

The header's tabs are as tall as that date block, with an icon over the surface's name. The open surface
has a `muted` fill, so today stays the one block in `primary`. A day page marks Plan and a recipe page
marks Recipes. Space separates the header from the page, with no rule between them.

## Priority order

When a rule below conflicts with something else:

1. **An existing pattern in the file you're editing.** Consistency within a file beats a
   marginally better default.
2. **A design token** (`bg-background`, `text-muted-foreground`, `--radius-lg`) over a raw value.
3. **An existing `src/components/ui/` primitive** over a hand-built equivalent.
4. **This document.**
5. **Upstream shadcn/Base UI defaults**, where Provender hasn't decided yet.

## The palette

**Illuminated, in the logo's colors.** A manuscript page: teal-black ink on the logo's cream, its
teal for what you act on, and its gold for the one line the scribe wanted you to notice. The name
fits the app — *provender* is the word in Genesis 42:27 for the fodder Joseph's brothers fed their
donkeys, and rubrication is genuinely how a scribe marked the important line in a body of text,
which is the same job a status color does here.

| Token | Light | Dark | Used for |
| ----- | ----- | ---- | -------- |
| `background` | cream `#F9F0DE` | `#0F1C1D` | the page |
| `foreground` | teal-black `#17302F` | parchment `#EDE3CC` | body text |
| `primary` | teal `#1F4E54` | `#6FB0B0` | buttons, a ticked box |
| `muted-foreground` | faded ink `#6E5F49` | `#9DB0A8` | secondary text, quantities, past days |
| `accent` | gold `#85642F` | `#E1C17A` | the one thing per screen that matters most |
| `destructive` | vermilion `#8B2E1F` | `#DA6C55` | over budget, a failed write |
| `ring` | teal `#2C5D62` | `#6FB0B0` | focus |

The ground, ink, teal and gold are sampled from `scripts/logo.jpg`, then darkened or lifted until
they meet AA. Dark mode is the logo's teal at night: a teal-black ground under parchment text.
Inverting the light ramp would give a flat grey that loses the teal.

- **Contrast is checked, not assumed.** Body text clears 4.5:1 on the surface behind it and focus
  rings clear 3:1, both verified before a token lands. The logo's gold is the worked example: its
  own `#AA8348` manages 3.07:1 on the cream, enough for a rule but not for text, so the token is
  the darker `#85642F`.
- **Gold is for one thing per screen.** A page where three elements are gold has none. That is
  also why the focus ring is teal: a gold ring would read as that one thing.
- **The wordmark's copper stays in the logo.** At 2.91:1 on the cream it fails even as a rule.
- Hairline `border` sits below 3:1 on purpose. It separates rows; it never carries meaning on its
  own, and a control that needs a visible boundary gets `ring` or `muted-foreground`, not `border`.

## Foundation

- **Tailwind CSS 4 + shadcn on Base UI.** Utility classes only — no inline `style`, no custom CSS
  files. Custom CSS is a last resort.
- **Tokens, not palette values.** Every color and radius comes from `src/app/globals.css`. Never
  an arbitrary hex, never a raw `oklch()` outside `globals.css`, and never a stock Tailwind ramp
  (`text-red-600`) where a token says the same thing — a status color has to move with the theme.
- **Every token the components reference is defined.** `bg-input` and `border-destructive` shipped
  in the generated checkbox for a while with no matching token, so Tailwind emitted no rule at all
  and the styles were simply absent. Adding a primitive means checking its classes resolve.
- **Dark mode is class-based**, via `next-themes`. Tokens first, `dark:` variants only where a
  token genuinely can't express the difference.
- **Fluid layouts first.** Reach for `md:`/`lg:` only when fluidity can't do the job.

## Component authority

`src/components/ui/` is the canonical set, and it stays small — a primitive is added when a screen
needs one, not speculatively. Generate new ones with the shadcn CLI run inside this repo against
its `components.json` (`pnpm dlx shadcn@latest add <component>`), not pasted from the public docs.
`components.json` pins the `base-luma` style and `neutral` base color, which is where the radius
scale, focus rings, and dark-mode surface treatment come from.

- Leave generated internals as-is. If a new primitive doesn't match an existing one, the CLI/config
  was bypassed — regenerate rather than hand-patch.
- Extend behavior with `class-variance-authority` variants. A component earns a variant when a
  second screen needs the same treatment.
- **Class composition goes through `cn()`** from `src/lib/utils.ts`. Never string-concatenate class
  names inline.

## Typography & icons

**A serif carries titles. Everything else stays sans or mono.** Three roles, three faces:

| Role | Face | Where |
| ---- | ---- | ----- |
| Display | Charter, published on Google Fonts as **Charis SIL** (`font-display`) | page `h1`, the wordmark |
| UI | the sans, which is the default | everything else, including recipe steps and all section labels |
| Data | the mono (`font-mono`) | quantities, ids, costs |

Charter was drawn to stay legible under poor rendering, which is the cook view read at arm's
length with wet hands, and it is narrower than the alternatives, which matters when "Instant Pot
Teriyaki Chicken and Rice" has to wrap inside 390px.

- **The small `text-xs` section labels stay sans** — Ingredients, Method. The serif reads
  worse at that size, and those labels are chrome rather than titles.
- **The recipe library's row titles stay sans.** They are links in a list, not headings. A recipe
  title gets the serif on its own page, where it is the `h1`.
- Charis SIL is not a variable font and ships 400 and 700 only. `next/font` self-hosts 700, the
  weight every title resolves to, so a page view makes no request to Google. The build emits five
  subset files for that weight — latin, latin-ext, cyrillic, cyrillic-ext, vietnamese, 86KB in
  total — because `subsets: ["latin"]` picks which subset gets a preload tag, not which ones ship.
  A page load fetches only the preloaded latin file, 14KB. A title that wants normal weight has to
  add 400 in `src/app/layout.tsx` first.
- **Icons are `lucide-react`, exclusively.** No mixing sets, no inline SVG for something the
  library already has.
- **The wordmark is capitals with `tracking-wide`, not small caps.** Google Fonts' Charis SIL
  build carries no `smcp` feature, so `font-variant-caps: small-caps` leaves the browser to
  synthesise it by scaling capitals, which reads thin against the 700 weight. `Wordmark` in
  `src/components/ui/wordmark.tsx` is the one place the treatment lives, and both the header and
  `/login` use it.
- **The logo's mark appears in three places only:** above the wordmark on `/login`, beside it at
  the top of a shared recipe, and as the favicon. `LogoMark` in `src/components/ui/logo-mark.tsx`
  renders it, on a parchment tile in dark mode. The app's own header carries no mark, only the
  wordmark, the tabs and a settings gear, because on a phone that space belongs to the page.
  `scripts/render-icons` regenerates every logo asset from `scripts/logo.jpg`.

## The manuscript reference

**Borders and rules carry it. Nothing else does.** A hairline `border-border` rule above an empty
state or under the shopping list's title is the whole vocabulary — it reads as a ruled page without
asking for artwork the icon set has no equivalent for.

- **No parchment or vellum texture**, as an image or a CSS pattern. The palette already carries
  the manuscript reference; a texture behind text costs contrast, and decorative textures are
  rejected outright below.
- **No drop-capital on recipe titles.** It was considered and declined: the cook view is read at
  arm's length with wet hands, and an oversized first letter competes with the title it opens.
- **Empty states are a blank page, not an error.** `EmptyState` in
  `src/components/ui/empty-state.tsx` is the shared treatment — a rule, the message at `text-base`
  in the UI face, an optional next step in muted `text-sm`, and a footer slot for marginalia. The
  message stays sans because the display face is for an `h1` and the wordmark.

## Cooking and shopping specifics

- **Tap targets on `/shop` and the cook view are at least 44px** and span the full row width. A
  checkbox you have to aim at fails in a supermarket.
- **Optimistic updates on anything ticked or toggled.** The store has bad signal; the UI commits
  immediately and reconciles after. A failed write surfaces and reverts — it never silently drops.
- **Quantities render as fractions** (½, ⅔, 1¼) from the stored numeric + unit. Formatting is the
  UI's job; the database stores numbers.
- **The cook view holds a Screen Wake Lock** while it is open and releases it on navigate away.
  Unsupported browsers degrade silently. A running timer holds one too, on any page.
- **A time in a step is a `muted` pill that starts a timer**, filled with `primary` while it runs. The
  timers sit in one bar at the bottom of every signed-in page, above the shopping list's total. A
  finished one turns gold, which outranks any other gold on the screen until it is dismissed.

## Reject generated-design reflexes

The defaults a model reaches for when asked to "make it look nice", and why they're wrong here:

- Decorative gradients or glassmorphism on chrome that doesn't need visual weight.
- Drop shadows standing in for hierarchy a border or spacing change expresses more clearly.
- Marketing-style card grids for what is a list — a shopping list is rows, not tiles.
- Badges as decoration rather than status. A badge means something changed state.
- Nested cards to imply grouping — use spacing and one border.
- Mixed border radii on one view — pick one step on the scale per surface.
- Emoji in UI copy or empty states.
- Parchment or vellum textures behind text — see "The manuscript reference" above.
- Arbitrary one-off spacing (`mt-[13px]`) where a scale step would do.

## Accessibility

- **WCAG AA**, non-negotiable — including the contrast of a shopping list read under supermarket
  lighting.
- **Semantic HTML and real roles**, which is also what makes a component testable by
  `getByRole`. If it can't be found by role or label, accessibility and testing are both already
  broken.
- **Visible focus states** — never suppress a focus ring without an equivalent.
