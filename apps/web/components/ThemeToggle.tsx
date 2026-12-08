"use client";

import React from "react";
import { Moon, Sun } from "lucide-react";
import { useTheme } from "./providers/QueryAndThemeProvider";

export const ThemeToggle: React.FC = () => {
  const { resolvedTheme, toggleTheme } = useTheme();

  return (
    <button
      type="button"
      onClick={toggleTheme}
      className="inline-flex h-9 w-9 items-center justify-center rounded-[10px] border border-border bg-surface text-muted hover:text-foreground transition-colors"
      aria-label="Toggle color theme"
      title={`Switch to ${resolvedTheme === "dark" ? "light" : "dark"} mode`}
    >
      {resolvedTheme === "dark" ? (
        <Sun className="h-4 w-4" />
      ) : (
        <Moon className="h-4 w-4" />
      )}
    </button>
  );
};
