"use client";

import { Moon, Sun } from "lucide-react";
import { useEffect, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import {
  applyTheme,
  currentTheme,
  storedTheme,
  subscribeToRoot,
  systemTheme,
  type Theme,
} from "./theme";

/** Day by default on the server; the theme script has already set the real one in the browser. */
const serverTheme = (): Theme => "light";

/** The sun/moon switch (docs/09 §1). The choice is kept on this device. */
export function ThemeToggle({ className }: { className?: string }) {
  const theme = useSyncExternalStore(
    subscribeToRoot,
    currentTheme,
    serverTheme,
  );

  // Without a saved choice the theme follows the system, also when it changes.
  useEffect(() => {
    let query: MediaQueryList;
    try {
      query = window.matchMedia("(prefers-color-scheme: dark)");
    } catch {
      return;
    }
    const follow = () => {
      if (storedTheme() === null) applyTheme(systemTheme(), false);
    };
    query.addEventListener("change", follow);
    return () => query.removeEventListener("change", follow);
  }, []);

  const next: Theme = theme === "dark" ? "light" : "dark";
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className={className}
      aria-label={
        next === "dark" ? "Switch to night theme" : "Switch to day theme"
      }
      onClick={() => applyTheme(next, true)}
    >
      {theme === "dark" ? (
        <Sun aria-hidden="true" />
      ) : (
        <Moon aria-hidden="true" />
      )}
    </Button>
  );
}
