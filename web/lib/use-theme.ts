"use client";

import { useEffect, useState } from "react";

/**
 * Theme toggle hook — defaults to dark mode, persists to localStorage,
 * applies/removes the `dark` class on <html> so CSS custom properties
 * cascade correctly.
 *
 * Used across both the original Agent-Fig home page and the SaaS app.
 */
export function useTheme() {
  const [isDark, setIsDark] = useState(true);

  useEffect(() => {
    const saved = localStorage.getItem("agentfig-theme");
    const dark = saved !== "light"; // default dark
    setIsDark(dark);
    document.documentElement.classList.toggle("dark", dark);
  }, []);

  const toggle = () => {
    setIsDark((prev) => {
      const next = !prev;
      document.documentElement.classList.toggle("dark", next);
      localStorage.setItem("agentfig-theme", next ? "dark" : "light");
      return next;
    });
  };

  return { isDark, toggle };
}
