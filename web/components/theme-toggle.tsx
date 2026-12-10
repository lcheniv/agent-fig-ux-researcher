"use client";

/**
 * Theme toggle — sun/moon button that flips light/dark.
 *
 * Reused everywhere instead of having each page re-implement the toggle.
 * The hook (useTheme) persists the choice to localStorage and applies the
 * `dark` class on <html>; this component is just the trigger UI.
 */

import { Sun, Moon } from "lucide-react";

import { useTheme } from "@/lib/use-theme";

type Props = { className?: string };

export function ThemeToggle({ className = "" }: Props) {
  const { isDark, toggle } = useTheme();
  return (
    <button
      onClick={toggle}
      aria-label="Toggle light/dark theme"
      className={`p-2 rounded-lg transition-colors cursor-pointer hover:bg-[var(--bg-surface-2)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--glow-ring)] ${className}`}
      style={{ color: "var(--text-secondary)" }}
    >
      {isDark ? <Sun size={16} /> : <Moon size={16} />}
    </button>
  );
}
