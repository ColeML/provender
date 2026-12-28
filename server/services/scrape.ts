import "server-only";

import { parse } from "node-html-parser";

import { fetchPage } from "./fetch-page";

/**
 * Reading a recipe off a web page.
 *
 * Decided in #28 against porting v1's `recipe-scrapers`, which is Python-only: 19 of the 20 sites
 * in the existing library publish a complete schema.org `Recipe` as JSON-LD, so parsing that
 * covers ~99% of them without a second runtime. Nothing is written — the caller reviews the draft
 * and creates the recipe itself, which is how v1's add-recipe flow already worked.
 */

const TIMEOUT_MS = 25_000;

const MAX_REDIRECTS = 5;

export interface ScrapedRecipe {
  title: string;
  sourceUrl: string;
  imageUrl: string | null;
  baseServings: number | null;
  /**
   * What the page said, verbatim.
   *
   * `baseServings` alone cannot be trusted: "1 loaf" parses to 1, and scaling a loaf's
   * ingredients from a base of 1 would multiply them by the target. The caller needs the words to
   * tell "1 loaf" from "1 serving".
   */
  yieldText: string | null;
  prepMin: number | null;
  cookMin: number | null;
  totalMin: number | null;
  /** Raw lines, e.g. `"2 cloves garlic, minced"`. Parsing one into fields is the caller's job. */
  ingredients: { text: string }[];
  instructions: string[];
}

/** The page loaded but carries no recipe — a caller error, since the URL was wrong. */
export class NoRecipeFoundError extends Error {
  constructor(url: string) {
    super(`No recipe data found at ${url}`);
  }
}

/** The URL is one this will not fetch — a scheme or a host that has no business being scraped. */
export class UnsupportedUrlError extends Error {
  constructor(url: string) {
    super(`${url} is not a public web address`);
  }
}

/** The page could not be fetched. Worth retrying, unlike a page with no recipe on it. */
export class PageUnavailableError extends Error {
  constructor(url: string, cause: unknown) {
    super(`Could not fetch ${url}: ${cause instanceof Error ? cause.message : cause}`);
  }
}

/**
 * ISO 8601 durations to minutes.
 *
 * schema.org uses them for `prepTime` and friends, so `PT1H30M` has to become 90. Days are
 * included because a few slow-cooker recipes use them.
 */
export function durationToMinutes(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return Math.round(value);
  }

  if (typeof value !== "string") {
    return null;
  }

  const match = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:[\d.]+S)?)?$/.exec(value.trim());

  if (!match) {
    return null;
  }

  const [, days, hours, minutes] = match;
  const total = Number(days ?? 0) * 24 * 60 + Number(hours ?? 0) * 60 + Number(minutes ?? 0);

  return total > 0 ? total : null;
}

/**
 * `recipeYield` in any of the shapes sites use: a number, `"8"`, `"8 servings"`, or an array.
 *
 * Takes the first number it finds, which is right for "8 servings" and misleading for "1 loaf" —
 * so `yieldText` carries the original alongside it and the caller decides.
 */
export function parseYield(value: unknown): number | null {
  const first = Array.isArray(value) ? value[0] : value;

  if (typeof first === "number" && Number.isFinite(first)) {
    return Math.round(first);
  }

  if (typeof first !== "string") {
    return null;
  }

  const digits = /\d+/.exec(first);

  return digits ? Number(digits[0]) : null;
}

interface HowToStep {
  text?: string;
  name?: string;
  itemListElement?: unknown;
}

/**
 * `recipeInstructions` flattened to a list of steps.
 *
 * Sites publish this as a single string, an array of strings, an array of `HowToStep` objects, or
 * `HowToSection`s containing steps — often within the same site. All four have to work, because
 * a half-read instruction list is worse than none.
 */
export function parseInstructions(value: unknown): string[] {
  if (typeof value === "string") {
    return value
      .split(/\r?\n+/)
      .map((line) => line.trim())
      .filter(Boolean);
  }

  if (!Array.isArray(value)) {
    return [];
  }

  return value.flatMap((entry: string | HowToStep | null) => {
    const step: HowToStep | null = typeof entry === "string" ? { text: entry } : entry;

    // A section holds its own steps; recurse rather than losing them.
    if (step?.itemListElement) {
      return parseInstructions(step.itemListElement);
    }

    const text = (step?.text ?? step?.name ?? "").trim();

    return text ? [text] : [];
  });
}

/**
 * The yield as the page wrote it, for a caller deciding whether the number means anything.
 *
 * Sites commonly publish an array of both forms — `["10", "about 10 large (8\") waffles"]` — and
 * it is the descriptive one that answers "is this 10 servings or 10 waffles". So this takes the
 * longest entry rather than the first, which is the only part worth keeping.
 */
export function yieldText(value: unknown): string | null {
  const entries = (Array.isArray(value) ? value : [value])
    .filter((entry) => typeof entry === "string" || typeof entry === "number")
    .map((entry) => String(entry).trim())
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);

  return entries.at(0) ?? null;
}

/** `image` as a string, an array, or an ImageObject. */
function parseImage(value: unknown): string | null {
  const first = Array.isArray(value) ? value[0] : value;

  const url = first && typeof first === "object" ? (first as { url?: unknown }).url : first;

  return typeof url === "string" ? url : null;
}

interface JsonLdRecipe {
  "@type"?: unknown;
  "@graph"?: unknown;
  name?: unknown;
  image?: unknown;
  recipeYield?: unknown;
  prepTime?: unknown;
  cookTime?: unknown;
  totalTime?: unknown;
  recipeIngredient?: unknown;
  recipeInstructions?: unknown;
}

/**
 * The first Recipe node in a JSON-LD document.
 *
 * Sites nest them differently — bare, in an array, or inside `@graph` — so this walks rather than
 * assuming a shape.
 */
function findRecipe(node: unknown): JsonLdRecipe | undefined {
  if (Array.isArray(node)) {
    for (const entry of node) {
      const recipe = findRecipe(entry);

      if (recipe) {
        return recipe;
      }
    }

    return undefined;
  }

  if (!node || typeof node !== "object") {
    return undefined;
  }

  const candidate: JsonLdRecipe = node;
  const isRecipe = [candidate["@type"]].flat().some((type) => String(type) === "Recipe");

  return isRecipe ? candidate : findRecipe(candidate["@graph"]);
}

/**
 * The first Recipe in the page's JSON-LD.
 *
 * A real parser rather than a regex, because matching HTML by hand breaks on attribute order,
 * casing, whitespace and comments — not because of `</script>` inside the JSON. Nothing can help
 * there: per the HTML spec the first `</script>` ends the element whatever the quoting, which is
 * how browsers behave too, and why valid pages escape it as `<\/script>`. That escaped form
 * parses correctly, and a test pins it.
 */
export function extractRecipe(html: string): JsonLdRecipe | undefined {
  const blocks = parse(html).querySelectorAll('script[type="application/ld+json"]');

  for (const block of blocks) {
    let parsed: unknown;

    try {
      parsed = JSON.parse(block.rawText.trim());
    } catch {
      // A malformed block on a page is common and not fatal — keep looking at the others.
      continue;
    }

    const recipe = findRecipe(parsed);

    if (recipe) {
      return recipe;
    }
  }

  return undefined;
}

export function toScrapedRecipe(recipe: JsonLdRecipe, url: string): ScrapedRecipe {
  const ingredients = Array.isArray(recipe.recipeIngredient) ? recipe.recipeIngredient : [];

  return {
    title: typeof recipe.name === "string" ? recipe.name.trim() : "",
    sourceUrl: url,
    imageUrl: parseImage(recipe.image),
    baseServings: parseYield(recipe.recipeYield),
    yieldText: yieldText(recipe.recipeYield),
    prepMin: durationToMinutes(recipe.prepTime),
    cookMin: durationToMinutes(recipe.cookTime),
    totalMin: durationToMinutes(recipe.totalTime),
    ingredients: ingredients
      .filter((line): line is string => typeof line === "string")
      .map((line) => ({ text: line.trim() }))
      .filter((ingredient) => ingredient.text.length > 0),
    instructions: parseInstructions(recipe.recipeInstructions),
  };
}

/**
 * Hosts that are not somewhere a recipe lives.
 *
 * The caller supplies this URL, so without a check the server can be asked to fetch its own
 * network — cloud metadata endpoints, loopback, anything on the private ranges. The API is gated
 * to one household, which makes the blast radius small rather than the pattern acceptable, and
 * closing it is cheaper now than once the endpoint has callers.
 */
function assertPublicUrl(url: string) {
  const parsed = URL.parse(url);
  // `URL` has already lowercased this.
  const host = parsed?.hostname ?? "";

  const blocked =
    !/^https?:$/.test(parsed?.protocol ?? "") ||
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host === "[::1]" ||
    host === "0.0.0.0" ||
    // IPv4 literals on the loopback, link-local and private ranges. A hostname that resolves to
    // one of these still gets through; stopping that needs resolution before connecting, which is
    // more machinery than this is worth for a single-household API.
    /^(127|10|169\.254|192\.168|172\.(1[6-9]|2\d|3[01]))\./.test(host);

  if (blocked) {
    throw new UnsupportedUrlError(url);
  }
}

/** Throws `NoRecipeFoundError` rather than return an empty draft. */
function draftFromPage(url: string, html: string): ScrapedRecipe {
  const recipe = extractRecipe(html);
  const scraped = recipe && toScrapedRecipe(recipe, url);

  // A page can carry a Recipe node with no title or no ingredients.
  if (!scraped?.title || scraped.ingredients.length === 0) {
    throw new NoRecipeFoundError(url);
  }

  return scraped;
}

/**
 * A draft from a page the caller fetched itself.
 *
 * The fallback for a site that refuses the server's fetch: bot protection blocks datacenter
 * addresses, so the agent fetches the page from the household's own connection and sends the HTML
 * here.
 */
export function parseRecipePage(url: string, html: string): ScrapedRecipe {
  assertPublicUrl(url);

  return draftFromPage(url, html);
}

export async function scrapeRecipe(url: string): Promise<ScrapedRecipe> {
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  let current = url;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    // Every hop, not just the first: a public page can redirect to the cloud metadata endpoint.
    assertPublicUrl(current);

    let page;

    try {
      page = await fetchPage(current, signal);
    } catch (error) {
      throw new PageUnavailableError(url, error);
    }

    if (page.status >= 300 && page.status < 400 && page.location) {
      current = new URL(page.location, current).href;
      continue;
    }

    if (page.status < 200 || page.status >= 300) {
      // Includes the bot blocks some sites answer with, where `parseRecipePage` is the fallback.
      throw new PageUnavailableError(url, `HTTP ${page.status}`);
    }

    return draftFromPage(url, page.html);
  }

  throw new PageUnavailableError(url, `more than ${MAX_REDIRECTS} redirects`);
}
