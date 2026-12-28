import type { z } from "@hono/zod-openapi";
import { HTTPException } from "hono/http-exception";

/**
 * The fields an `updateMask` names (AIP-134), which must be fields of the request's body.
 *
 * An empty mask or an unknown field is refused, because either would answer 200 having changed
 * nothing, and the caller would read a lost write as a successful one.
 */
export function maskFields(updateMask: string, body: z.ZodObject) {
  const fields = updateMask
    .split(",")
    .map((field) => field.trim())
    .filter(Boolean);
  const unknown = fields.filter((field) => !Object.hasOwn(body.shape, field));

  if (fields.length === 0) {
    throw new HTTPException(400, { message: "updateMask names no fields" });
  }

  if (unknown.length > 0) {
    throw new HTTPException(400, {
      message: `Unknown field(s) in updateMask: ${unknown.join(", ")}`,
    });
  }

  return fields;
}
