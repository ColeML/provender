import type { Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { ZodError } from "zod";

/**
 * The canonical status codes from Google's API design guide (AIP-193), and the HTTP status each
 * maps to. Only the ones this API can actually return are listed.
 */
const STATUS_CODES = {
  INVALID_ARGUMENT: 400,
  UNAUTHENTICATED: 401,
  NOT_FOUND: 404,
  ALREADY_EXISTS: 409,
  FAILED_PRECONDITION: 400,
  INTERNAL: 500,
  UNAVAILABLE: 503,
} as const satisfies Record<string, ContentfulStatusCode>;

export type ApiStatus = keyof typeof STATUS_CODES;

export function apiError(c: Context, status: ApiStatus, message: string, details?: unknown[]) {
  const code = STATUS_CODES[status];

  return c.json({ error: { code, message, status, details } }, code);
}

/**
 * `INVALID_ARGUMENT` with per-field detail.
 *
 * The `BadRequest` detail type and its `fieldViolations` array are AIP-193's own shape, so a
 * client that already speaks Google APIs can read this without special-casing Provender.
 */
export function badRequest(
  c: Context,
  message: string,
  fieldViolations: { field: string; description: string }[],
) {
  return apiError(c, "INVALID_ARGUMENT", message, [
    { "@type": "type.googleapis.com/google.rpc.BadRequest", fieldViolations },
  ]);
}

export function validationError(c: Context, error: ZodError) {
  return badRequest(
    c,
    "The request has invalid fields",
    error.issues.map((issue) => ({ field: issue.path.join("."), description: issue.message })),
  );
}
