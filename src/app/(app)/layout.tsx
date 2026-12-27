import { Settings } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";

import { RegisterServiceWorker } from "@/components/offline/service-worker";
import { TimerBar } from "@/components/timers/timer-bar";
import { BareSurfaceLinks, SurfaceLinks } from "@/components/ui/surface-links";
import { Wordmark } from "@/components/ui/wordmark";

/**
 * The signed-in shell. `/login` sits outside this group, so it never renders the nav.
 *
 * The header deliberately does not stick. `/shop` is used one-handed in an aisle, where every row
 * of screen is a row of list, and its aisle headings already own `top-0`.
 */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      {/* A column at least as tall as the screen, so the timers stay at the bottom of a short page. */}
      <div className="group/app flex min-h-dvh flex-col">
        <div className="flex-1">
          <header>
            <nav className="mx-auto flex max-w-2xl flex-wrap items-center px-4 pt-2">
              <Link
                href="/"
                className="focus-visible:ring-ring -mx-1.5 inline-flex min-h-11 items-center rounded-sm px-1.5 focus-visible:ring-3 focus-visible:outline-none"
              >
                <Wordmark />
              </Link>

              {/* One group, so a screen under about 350px wraps the tabs and the gear together. */}
              <div className="-mr-3 ml-auto flex flex-wrap items-center justify-end">
                {/* `SurfaceLinks` reads the query string, which Next requires a boundary around. The
                    fallback is the same links without the week, so a route that is not dynamic loses
                    the carried week rather than the whole nav. */}
                <Suspense fallback={<BareSurfaceLinks />}>
                  <SurfaceLinks />
                </Suspense>

                <Link
                  href="/settings"
                  aria-label="Settings"
                  className="text-muted-foreground hover:text-foreground focus-visible:ring-ring inline-flex min-h-11 min-w-11 items-center justify-center rounded-sm focus-visible:ring-3 focus-visible:outline-none"
                >
                  <Settings aria-hidden className="size-5" />
                </Link>
              </div>
            </nav>
          </header>

          {children}
        </div>

        <TimerBar />
      </div>

      <RegisterServiceWorker />
    </>
  );
}
