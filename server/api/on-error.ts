import { causeField, logError } from "@server/lib/log";
import { IncompatibleUnitsError, UnknownUnitError } from "@server/lib/units";
import { MealHistoryNotFoundError } from "@server/services/history";
import {
  KrogerNotConfiguredError,
  KrogerRejectedRequestError,
  KrogerUnavailableError,
  NoStoreConfiguredError,
} from "@server/services/kroger";
import {
  DateOutsidePlanError,
  DuplicateRecipeError,
  InvalidDateError,
  InvalidPlanIdError,
  PlanDayNotFoundError,
  PlanExistsError,
  PlanNotFoundError,
} from "@server/services/plans";
import { PriceNotFoundError } from "@server/services/prices";
import {
  GroupSplitError,
  IngredientExistsError,
  InvalidPageTokenError,
  RecipeExistsError,
  RecipeNotFoundError,
  ScalingConflictError,
  StepLinkError,
} from "@server/services/recipes";
import {
  NoRecipeFoundError,
  PageUnavailableError,
  UnsupportedUrlError,
} from "@server/services/scrape";
import { ShareExistsError } from "@server/services/shares";
import {
  DuplicateItemError,
  ManualItemOnlyError,
  ShoppingItemNotFoundError,
} from "@server/services/shopping";
import {
  IngredientStoreNotFoundError,
  StoreExistsError,
  StoreNotFoundError,
  UnknownStoreError,
} from "@server/services/stores";
import {
  LocationNotFoundError,
  NoLocationConfiguredError,
  WeatherUnavailableError,
} from "@server/services/weather";
import {
  DaysAlreadyPlannedError,
  DuplicateCommitDayError,
  DuplicateCommitRecipeError,
  OversizedSideError,
  UnknownRecipeError,
  UnreferencedRecipeError,
} from "@server/services/week-commit";
import {
  BlankNoteError,
  DateOutsideWeekError,
  InvalidWeekIdError,
  WeekNoteNotFoundError,
} from "@server/services/week-notes";
import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";

import { apiError, type ApiStatus } from "./errors";

/** What each service error means to a caller. An error not listed here is a 500. */
const SERVICE_ERRORS = new Map<unknown, ApiStatus>([
  [IngredientStoreNotFoundError, "NOT_FOUND"],
  [LocationNotFoundError, "NOT_FOUND"],
  [MealHistoryNotFoundError, "NOT_FOUND"],
  [PlanDayNotFoundError, "NOT_FOUND"],
  [PlanNotFoundError, "NOT_FOUND"],
  [PriceNotFoundError, "NOT_FOUND"],
  [RecipeNotFoundError, "NOT_FOUND"],
  [ShoppingItemNotFoundError, "NOT_FOUND"],
  [StoreNotFoundError, "NOT_FOUND"],
  [WeekNoteNotFoundError, "NOT_FOUND"],
  [DaysAlreadyPlannedError, "ALREADY_EXISTS"],
  [IngredientExistsError, "ALREADY_EXISTS"],
  [PlanExistsError, "ALREADY_EXISTS"],
  [RecipeExistsError, "ALREADY_EXISTS"],
  [ShareExistsError, "ALREADY_EXISTS"],
  [StoreExistsError, "ALREADY_EXISTS"],
  [BlankNoteError, "INVALID_ARGUMENT"],
  [DateOutsidePlanError, "INVALID_ARGUMENT"],
  [DateOutsideWeekError, "INVALID_ARGUMENT"],
  [DuplicateCommitDayError, "INVALID_ARGUMENT"],
  [DuplicateCommitRecipeError, "INVALID_ARGUMENT"],
  [DuplicateItemError, "INVALID_ARGUMENT"],
  [DuplicateRecipeError, "INVALID_ARGUMENT"],
  [GroupSplitError, "INVALID_ARGUMENT"],
  [IncompatibleUnitsError, "INVALID_ARGUMENT"],
  [InvalidDateError, "INVALID_ARGUMENT"],
  [InvalidPageTokenError, "INVALID_ARGUMENT"],
  [InvalidPlanIdError, "INVALID_ARGUMENT"],
  [InvalidWeekIdError, "INVALID_ARGUMENT"],
  [KrogerRejectedRequestError, "INVALID_ARGUMENT"],
  [NoLocationConfiguredError, "INVALID_ARGUMENT"],
  [NoRecipeFoundError, "INVALID_ARGUMENT"],
  [ScalingConflictError, "INVALID_ARGUMENT"],
  [StepLinkError, "INVALID_ARGUMENT"],
  [UnknownRecipeError, "INVALID_ARGUMENT"],
  [UnknownStoreError, "INVALID_ARGUMENT"],
  [UnknownUnitError, "INVALID_ARGUMENT"],
  [UnreferencedRecipeError, "INVALID_ARGUMENT"],
  [UnsupportedUrlError, "INVALID_ARGUMENT"],
  // Missing credentials are neither a bad request nor a transient fault, and reporting them as
  // either sends the caller looking in the wrong place.
  [KrogerNotConfiguredError, "FAILED_PRECONDITION"],
  [ManualItemOnlyError, "FAILED_PRECONDITION"],
  [NoStoreConfiguredError, "FAILED_PRECONDITION"],
  [OversizedSideError, "FAILED_PRECONDITION"],
  // The request was fine, and a retry may work.
  [KrogerUnavailableError, "UNAVAILABLE"],
  [PageUnavailableError, "UNAVAILABLE"],
  [WeatherUnavailableError, "UNAVAILABLE"],
]);

export function onError(error: Error, c: Context) {
  const status = SERVICE_ERRORS.get(error.constructor);

  if (status) {
    return apiError(c, status, error.message);
  }

  // `maskFields` throws these for a bad mask, and Hono for a body that is not JSON (400) or a wrong
  // `content-type` (415). INVALID_ARGUMENT is what Google's own JSON APIs return for all of them;
  // INTERNAL would tell the caller to retry a request that will never succeed.
  if (error instanceof HTTPException && error.status < 500) {
    return apiError(c, "INVALID_ARGUMENT", error.message);
  }

  logError("api.unhandled_error", {
    method: c.req.method,
    path: c.req.path,
    message: error.message,
    stack: error.stack ?? "",
    // Hono wraps a thrown non-Error in an Error with no message, so only `cause` says what failed.
    ...causeField(error.cause),
  });

  return apiError(c, "INTERNAL", "Something went wrong");
}
