"use client";

import { useLayoutEffect } from "react";

/**
 * The inline script in the root layout's <head> applies the `.dark` class
 * before first paint on a hard load. This re-applies it once after hydration
 * for one reason: in dev, React Strict Mode remounts the tree and resets
 * <html>'s className to what JSX manages, dropping the script's class. Re-applying
 * here keeps the chosen theme on every route — including ones with no
 * ThemeToggle mounted — and is a harmless no-op in production.
 */
export function ThemeProvider({ children }: { children: React.ReactNode }) {
  useLayoutEffect(() => {
    try {
      const stored = localStorage.getItem("theme");
      const prefersDark = window.matchMedia(
        "(prefers-color-scheme: dark)",
      ).matches;
      const dark = stored === "dark" || (!stored && prefersDark);
      document.documentElement.classList.toggle("dark", dark);
    } catch {
      // localStorage unavailable (private mode, etc.) — leave the default.
    }
  }, []);

  return <>{children}</>;
}
