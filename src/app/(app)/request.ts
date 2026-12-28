import { householdForSession } from "@server/auth/household";
import { parseIsoWeek } from "@server/lib/iso-week";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { loginUrl } from "@/lib/login-url";

import { auth } from "../../../auth";

/** The signed-in household, or a redirect to the login page. */
export async function requireHousehold() {
  const session = await auth();

  if (!session?.user) {
    redirect(await loginUrl());
  }

  return householdForSession(session);
}

/**
 * The week `?week=` asks for. It is user-editable, so a typo reads as no week, and the page shows
 * its default view rather than one the nav cannot step out of.
 */
export async function askedWeek(searchParams: Promise<{ week?: string }>) {
  const { week } = await searchParams;

  return week !== undefined && parseIsoWeek(week) !== undefined ? week : undefined;
}

/** The origin for share links. Client components render on the server first, with no `window`. */
export async function requestOrigin() {
  const requestHeaders = await headers();

  return `${requestHeaders.get("x-forwarded-proto") ?? "http"}://${requestHeaders.get("host") ?? ""}`;
}
