import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import type { NextRequest, NextResponse } from "next/server";
import { describe, expect, it } from "vitest";

import { REQUESTED_PATH_HEADER } from "./lib/login-url";
import { config, proxy } from "./proxy";

function request(pathname: string, cookies: string[] = [], search = "", headers = new Headers()) {
  return {
    nextUrl: { pathname, search },
    url: `https://provender.test${pathname}${search}`,
    headers,
    cookies: { has: (name: string) => cookies.includes(name) },
  } as unknown as NextRequest;
}

/**
 * A header the proxy set on the *request*, which Next carries on the response under this prefix
 * until it hands the request to the route. There is no public reader for it.
 */
function requestHeader(response: NextResponse, name: string) {
  return response.headers.get(`x-middleware-request-${name}`);
}

describe("proxy", () => {
  it("sends a cookie-less browser to the login page", () => {
    const response = proxy(request("/"));

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("https://provender.test/login?from=%2F");
  });

  it("remembers where the caller was going", () => {
    const response = proxy(request("/shop"));

    expect(response.headers.get("location")).toContain("from=%2Fshop");
  });

  it.each(["authjs.session-token", "__Secure-authjs.session-token"])(
    "lets a request carrying %s through",
    (cookie) => {
      expect(proxy(request("/", [cookie])).headers.get("location")).toBeNull();
    },
  );

  it.each(["/login", "/api/auth/callback/credentials"])("never gates %s", (path) => {
    expect(proxy(request(path)).headers.get("location")).toBeNull();
  });

  it("leaves /v1 alone, so an API client gets a 401 rather than an HTML login page", () => {
    expect(proxy(request("/v1/config")).headers.get("location")).toBeNull();
  });

  it("leaves /api/trpc alone, so a signed-out browser call parses JSON rather than HTML", () => {
    expect(proxy(request("/api/trpc/config.get")).headers.get("location")).toBeNull();
  });

  it("tells the page which path was asked for, so an unverified cookie still redirects with a from", () => {
    const response = proxy(request("/shop", ["authjs.session-token"]));

    expect(requestHeader(response, REQUESTED_PATH_HEADER)).toBe("/shop");
  });

  it("carries the query string through to the page as well", () => {
    const response = proxy(request("/recipes", ["authjs.session-token"], "?q=stew"));

    expect(requestHeader(response, REQUESTED_PATH_HEADER)).toBe("/recipes?q=stew");
  });

  it("overwrites a client-supplied requested path on a gated route", () => {
    const forged = new Headers({ [REQUESTED_PATH_HEADER]: "/evil" });
    const response = proxy(request("/shop", ["authjs.session-token"], "", forged));

    expect(requestHeader(response, REQUESTED_PATH_HEADER)).toBe("/shop");
  });

  // Next forwards only the headers named in this list, so leaving one out strips it.
  it.each(["/login", "/v1/config"])("strips a client-supplied requested path on %s", (path) => {
    const forged = new Headers({ [REQUESTED_PATH_HEADER]: "/evil", accept: "text/html" });
    const response = proxy(request(path, [], "", forged));

    expect(response.headers.get("x-middleware-override-headers")?.split(",")).toEqual(["accept"]);
    expect(requestHeader(response, REQUESTED_PATH_HEADER)).toBeNull();
  });

  it("lets a shared recipe link through without a session", () => {
    expect(proxy(request("/r/9xK2q7")).headers.get("location")).toBeNull();
  });

  it("lets a shared day link through without a session", () => {
    expect(proxy(request("/d/9xK2q7")).headers.get("location")).toBeNull();
  });

  // The reason the match is segment-wise. A raw `startsWith("/r")` would open the whole app to
  // anyone who prefixed a path with the letter, and these are the shapes that would slip through.
  it.each(["/rogue", "/recipes", "/recipes/ziti", "/r-something", "/day", "/d-something"])(
    "still gates %s",
    (path) => {
      expect(proxy(request(path)).headers.get("location")).toContain("/login");
    },
  );

  // Chrome fetches the manifest without cookies, so a gated manifest redirects to /login and the
  // browser stops offering to install the app.
  it.each([
    "/manifest.webmanifest",
    "/icon-192.png",
    "/icon-512.png",
    "/apple-touch-icon.png",
    "/default-recipe.jpg",
    "/favicon.ico",
    // An update check that redirects to /login fails, and the browser keeps the old worker.
    "/sw.js",
  ])("keeps the static asset %s outside the gate", (url) => {
    expect(unstable_doesMiddlewareMatch({ config, url })).toBe(false);
  });

  it.each(["/", "/shop", "/icon-editor", "/icon-192.png/x", "/recipes/ziti", "/plan/sw.js"])(
    "still runs on %s",
    (url) => {
      expect(unstable_doesMiddlewareMatch({ config, url })).toBe(true);
    },
  );
});
