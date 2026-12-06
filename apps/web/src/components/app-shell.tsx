"use client";

import { Suspense } from "react";
import { useSession } from "@/app/lib/auth-client";
import { BottomNav } from "@/components/bottom-nav";
import { SideNav } from "@/components/side-nav";
import { cn } from "@/lib/utils";

/**
 * Lays the page out around the primary navigation, for signed-in users only,
 * so the signed-out sign-in screen keeps its full-height centered layout.
 *
 * - Below `md`, {@link BottomNav} is fixed to the bottom of the screen and the
 *   page gets bottom padding to clear it.
 * - From `md`, {@link SideNav} is a column to the left of the page, as on
 *   Bluesky. From `lg` an empty column of the same width sits on the right, so
 *   the page stays centered on screen with the nav hugging its left edge.
 */
export function AppShell({ children }: { children: React.ReactNode }) {
  const { data: session } = useSession();
  const signedIn = !!session?.user;

  // The page keeps the same place in the tree either way: the session loads
  // after the first render, and moving the page then would remount it.
  return (
    <>
      <div
        className={cn(
          signedIn &&
            "pb-[calc(4rem+env(safe-area-inset-bottom))] md:flex md:justify-center md:pb-0",
        )}
      >
        {/* Both navs read usePathname(), which is request-time data. With
            Cache Components enabled that blocks prerendering unless it sits
            under a Suspense boundary. The side nav's fallback holds its width
            so the page does not shift sideways once it renders. */}
        {signedIn && (
          <Suspense fallback={<NavColumn />}>
            <SideNav />
          </Suspense>
        )}
        <div className={cn(signedIn && "min-w-0 md:w-full md:max-w-3xl")}>
          {children}
        </div>
        {signedIn && <NavColumn className="hidden lg:block" />}
      </div>
      <Suspense fallback={null}>
        <BottomNav />
      </Suspense>
    </>
  );
}

/** An empty column as wide as the side nav. */
function NavColumn({ className }: { className?: string }) {
  return (
    <div aria-hidden className={cn("hidden w-20 shrink-0 md:block xl:w-60", className)} />
  );
}
