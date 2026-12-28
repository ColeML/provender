import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";

import { logError, logWarn } from "./log";

let warn: MockInstance<typeof console.warn>;

beforeEach(() => {
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("logWarn", () => {
  it("writes one JSON line carrying the event and its fields", () => {
    logWarn("auth.bearer_rejected", { reason: "wrong_token" });

    expect(warn).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(warn.mock.calls[0]?.[0]))).toEqual({
      severity: "warn",
      event: "auth.bearer_rejected",
      reason: "wrong_token",
    });
  });
});

describe("logWarn's reserved fields", () => {
  it("keeps severity and event when a caller passes fields of the same name", () => {
    logWarn("auth.bearer_rejected", { severity: "info", event: "something.else" });

    expect(JSON.parse(String(warn.mock.calls[0]?.[0]))).toEqual({
      severity: "warn",
      event: "auth.bearer_rejected",
    });
  });

  it("drops a caller's level, so one line never carries two severity fields", () => {
    logWarn("auth.bearer_rejected", { level: "info" });

    expect(JSON.parse(String(warn.mock.calls[0]?.[0]))).toEqual({
      severity: "warn",
      event: "auth.bearer_rejected",
    });
  });

  it("keeps message and method, the other Vercel names, whose values do not answer wrong", () => {
    logWarn("auth.bearer_rejected", { message: "the token was rejected", method: "POST" });

    expect(JSON.parse(String(warn.mock.calls[0]?.[0]))).toEqual({
      severity: "warn",
      event: "auth.bearer_rejected",
      message: "the token was rejected",
      method: "POST",
    });
  });
});

describe("logError", () => {
  it("writes to console.error, which is what Vercel's own level facet reads", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    logError("auth.api_token_unset");

    expect(warn).not.toHaveBeenCalled();
    expect(JSON.parse(String(error.mock.calls[0]?.[0]))).toEqual({
      severity: "error",
      event: "auth.api_token_unset",
    });
  });
});
