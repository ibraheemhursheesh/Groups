"use client";

import { useCallback, useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";

/**
 * The current theme and a setter that applies and remembers it. Resolution
 * matches the inline script in the root layout: an explicit stored choice
 * wins, else the OS preference.
 */
export function useDarkMode() {
  const [dark, setDarkState] = useState(false);

  useEffect(() => {
    const stored = localStorage.getItem("theme");
    const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    const initial = stored === "dark" || (!stored && prefersDark);
    setDarkState(initial);
    document.documentElement.classList.toggle("dark", initial);
  }, []);

  const setDark = useCallback((next: boolean) => {
    setDarkState(next);
    document.documentElement.classList.toggle("dark", next);
    localStorage.setItem("theme", next ? "dark" : "light");
  }, []);

  return [dark, setDark] as const;
}

export function ThemeToggle() {
  const [dark, setDark] = useDarkMode();

  return (
    <Button
      variant="ghost"
      size="icon"
      onClick={() => setDark(!dark)}
      aria-label="Toggle theme"
    >
      {dark ? <Sun className="size-4" /> : <Moon className="size-4" />}
    </Button>
  );
}
