import "server-only";

import { db as defaultDb, type Database } from "@server/db";
import { US_STATES, WMO_CONDITIONS } from "@server/lib/weather-codes";
import { z } from "zod";

import { getConfig } from "./config";

/**
 * The forecast, from Open-Meteo.
 *
 * Free and keyless. The planner uses it to bias the menu — cold and wet toward soups and braises,
 * hot toward the grill and no oven — so the shape it returns is what a menu decision needs, not
 * what the API sends.
 */

const GEOCODE_URL = "https://geocoding-api.open-meteo.com/v1/search";
const FORECAST_URL = "https://api.open-meteo.com/v1/forecast";

const TIMEOUT_MS = 15_000;

interface DayForecast {
  date: string;
  high: number | null;
  low: number | null;
  precipChance: number | null;
  /** Plain language, from the WMO code — `"63"` tells a planner nothing. */
  conditions: string;
}

export interface Forecast {
  /** What the geocoder actually resolved to, so a wrong match is visible rather than silent. */
  location: string;
  days: DayForecast[];
}

export class LocationNotFoundError extends Error {
  constructor(readonly location: string) {
    super(`Could not find a place called ${location}`);
  }
}

/** Open-Meteo is unreachable or erroring. The caller should retry rather than change the request. */
export class WeatherUnavailableError extends Error {
  constructor(cause: unknown) {
    super(`The weather service is unreachable: ${cause instanceof Error ? cause.message : cause}`);
  }
}

export class NoLocationConfiguredError extends Error {
  constructor() {
    super("No location given, and the household has no `location` setting");
  }
}

/**
 * Validated rather than cast, so a field Open-Meteo renames fails here with a clear error instead
 * of becoming the string "undefined" in the next query.
 */
async function fetchParsed<T>(
  source: string,
  schema: z.ZodType<T>,
  url: string,
  params: Record<string, string>,
): Promise<T> {
  let response: Response;

  try {
    response = await fetch(`${url}?${new URLSearchParams(params)}`, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { accept: "application/json" },
    });
  } catch (error) {
    // A refused connection, a DNS failure or the timeout above. All of them mean "try later",
    // which is a different answer from "your request was wrong".
    throw new WeatherUnavailableError(error);
  }

  if (!response.ok) {
    throw new WeatherUnavailableError(`HTTP ${response.status}`);
  }

  const parsed = schema.safeParse(await response.json());

  if (!parsed.success) {
    throw new WeatherUnavailableError(`the ${source} returned an unexpected shape`);
  }

  return parsed.data;
}

const GeocodeResponseSchema = z.object({
  results: z
    .array(
      z.object({
        name: z.string().optional(),
        admin1: z.string().optional(),
        country: z.string().optional(),
        country_code: z.string().optional(),
        latitude: z.number(),
        longitude: z.number(),
      }),
    )
    .optional(),
});

type GeocodeResult = NonNullable<z.infer<typeof GeocodeResponseSchema>["results"]>[number];

const ForecastResponseSchema = z.object({
  daily: z
    .object({
      time: z.array(z.string()).optional(),
      temperature_2m_max: z.array(z.number().nullable()).optional(),
      temperature_2m_min: z.array(z.number().nullable()).optional(),
      precipitation_probability_max: z.array(z.number().nullable()).optional(),
      weather_code: z.array(z.number().nullable()).optional(),
    })
    .optional(),
});

/**
 * Whether a candidate matches a trailing hint like `OK` or `United Kingdom`.
 *
 * The geocoder returns `admin1` spelled out, so an abbreviation is expanded before comparing.
 *
 * Matched exactly, not as a substring: "yokohama" contains "ok", so "Edmond, OK" would pick
 * Yokohama. The hint exists to disambiguate, so a wrong match is worse than no hint at all.
 */
function matchesHint(result: GeocodeResult, hint: string) {
  const wanted = [hint, US_STATES[hint.toUpperCase()] ?? hint].map((name) => name.toLowerCase());

  return [result.admin1, result.country, result.country_code].some(
    (value) => value !== undefined && wanted.includes(value.trim().toLowerCase()),
  );
}

export async function geocode(location: string) {
  // `"Edmond, OK"` is searched as `Edmond`, and `OK` picks from the candidates: the geocoder
  // matches on city name only and returns nothing for the full string.
  const [city = location, ...hints] = location
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);

  const { results = [] } = await fetchParsed("geocoder", GeocodeResponseSchema, GEOCODE_URL, {
    name: city,
    count: "10",
    format: "json",
  });

  if (results.length === 0) {
    throw new LocationNotFoundError(location);
  }

  const best =
    hints
      .map((hint) => results.find((result) => matchesHint(result, hint)))
      .find((match) => match !== undefined) ?? results[0];

  return {
    latitude: best.latitude,
    longitude: best.longitude,
    name: [best.name, best.admin1, best.country_code].filter(Boolean).join(", "),
  };
}

export interface ForecastOptions {
  /** Defaults to the household's `location` setting. */
  location?: string;
  /** 1–16. Seven covers a week's planning, which is what this is for. */
  days?: number;
  fahrenheit?: boolean;
}

export async function getForecast(
  householdId: string,
  options: ForecastOptions = {},
  db: Database = defaultDb,
): Promise<Forecast> {
  const location = options.location?.trim() || (await getConfig(householdId, db)).location;

  if (!location) {
    throw new NoLocationConfiguredError();
  }

  const days = Math.min(Math.max(options.days ?? 7, 1), 16);
  const place = await geocode(location);

  const { daily = {} } = await fetchParsed("forecast", ForecastResponseSchema, FORECAST_URL, {
    latitude: String(place.latitude),
    longitude: String(place.longitude),
    daily: "temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code",
    temperature_unit: options.fahrenheit === false ? "celsius" : "fahrenheit",
    timezone: "auto",
    forecast_days: String(days),
  });

  return {
    location: place.name,
    days: (daily.time ?? []).map((date, index) => ({
      date,
      high: daily.temperature_2m_max?.[index] ?? null,
      low: daily.temperature_2m_min?.[index] ?? null,
      precipChance: daily.precipitation_probability_max?.[index] ?? null,
      // An unmapped code is reported as unknown rather than dropped: the planner can still see
      // the temperature, and a missing day would look like a shorter forecast.
      conditions: WMO_CONDITIONS[daily.weather_code?.[index] ?? -1] ?? "unknown",
    })),
  };
}
