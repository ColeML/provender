"use client";

import { parseIsoWeek } from "@server/lib/iso-week";
import { BookOpen, CalendarDays, NotebookPen, ShoppingBasket } from "lucide-react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";

import { cn } from "@/lib/utils";

/**
 * `carriesWeek` marks the surfaces that share a selected week. Notes reads `?week=` too, but is
 * left bare on purpose: it always opens on next week, whatever week Plan or Shop is showing.
 */
const SURFACES = [
  { href: "/plan", Icon: CalendarDays, label: "Plan", carriesWeek: true },
  { href: "/notes", Icon: NotebookPen, label: "Notes", carriesWeek: false },
  { href: "/shop", Icon: ShoppingBasket, label: "Shop", carriesWeek: true },
  { href: "/recipes", Icon: BookOpen, label: "Recipes", carriesWeek: false },
];

interface Props {
  surface: (typeof SURFACES)[number];
  week?: string;
}

function SurfaceLink({ surface: { href, Icon, label }, week }: Props) {
  const pathname = usePathname();
  const isPage = pathname === href;
  const isOpen = isPage || pathname.startsWith(`${href}/`);

  return (
    <Link
      href={week === undefined ? href : `${href}?week=${week}`}
      aria-current={isPage ? "page" : isOpen}
      className={cn(
        "focus-visible:ring-ring flex h-14 min-w-11 flex-col items-center justify-center gap-1 rounded-sm px-1 text-xs focus-visible:ring-3 focus-visible:outline-none sm:min-w-14",
        isOpen ? "bg-muted font-semibold" : "text-muted-foreground hover:text-foreground",
      )}
    >
      <Icon aria-hidden className="size-5" />
      {label}
    </Link>
  );
}

/**
 * The same links with no week on them, for the Suspense fallback.
 *
 * `useSearchParams` makes its boundary fall back while a route is prerendered, and every page in
 * this group is `force-dynamic` today. Falling back to the links rather than to nothing means a
 * page that stops being dynamic loses the carried week, not the whole navigation.
 */
export function BareSurfaceLinks() {
  return (
    <>
      {SURFACES.map((surface) => (
        <SurfaceLink key={surface.href} surface={surface} />
      ))}
    </>
  );
}

/**
 * The header's surface links, carrying the selected week between `/plan` and `/shop`.
 *
 * A week picked on one is the week meant on the other: you plan Thursday, then shop for it. The
 * week rides in the URL rather than in stored state, so the back button and a shared link both
 * land where they read, and opening the app fresh always starts on the current week.
 */
export function SurfaceLinks() {
  const week = useSearchParams().get("week");
  const pathname = usePathname();
  // Only a week picked on a surface that shares one is carried; Notes steps through its own. A
  // hand-typed `?week=` also reaches here, and the header must not spread a junk value app-wide.
  const onSharingSurface = SURFACES.some(
    (surface) => surface.carriesWeek && surface.href === pathname,
  );
  const carried =
    onSharingSurface && week !== null && parseIsoWeek(week) !== undefined ? week : undefined;

  return (
    <>
      {SURFACES.map((surface) => (
        <SurfaceLink
          key={surface.href}
          surface={surface}
          week={surface.carriesWeek ? carried : undefined}
        />
      ))}
    </>
  );
}
