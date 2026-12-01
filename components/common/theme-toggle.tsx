"use client";

import * as React from "react";
import { MonitorIcon, MoonIcon, SunIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type ThemePreference = "light" | "dark" | "system";

const ORDER: readonly ThemePreference[] = ["system", "light", "dark"];
const LABELS: Record<ThemePreference, string> = {
  system: "System",
  light: "Light",
  dark: "Dark",
};

const THEME_EVENT = "bm-theme-change";

function readDocumentTheme(): ThemePreference {
  if (typeof document === "undefined") return "system";
  const value = document.documentElement.getAttribute("data-theme");
  if (value === "light" || value === "dark" || value === "system") return value;
  return "system";
}

function subscribeTheme(onStoreChange: () => void) {
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  const handleMediaChange = () => {
    if (readDocumentTheme() === "system") {
      document.documentElement.classList.toggle("dark", media.matches);
      document.documentElement.style.colorScheme = media.matches ? "dark" : "light";
    }
    onStoreChange();
  };
  window.addEventListener(THEME_EVENT, onStoreChange);
  media.addEventListener("change", handleMediaChange);
  return () => {
    window.removeEventListener(THEME_EVENT, onStoreChange);
    media.removeEventListener("change", handleMediaChange);
  };
}

function applyTheme(preference: ThemePreference) {
  const root = document.documentElement;
  root.setAttribute("data-theme", preference);
  const isDark =
    preference === "dark" ||
    (preference === "system" &&
      window.matchMedia("(prefers-color-scheme: dark)").matches);
  root.classList.toggle("dark", isDark);
  root.style.colorScheme = isDark ? "dark" : "light";
  document.cookie = `bm_theme=${preference}; path=/; max-age=31536000; samesite=lax`;
  window.dispatchEvent(new Event(THEME_EVENT));
}

/**
 * Compact, zero-provider theme control cycling System -> Light -> Dark.
 * Avoids pulling menu overlay code into static/public routes.
 */
export function ThemeToggle({
  className,
  showLabel = false,
}: {
  className?: string;
  showLabel?: boolean;
}) {
  const theme = React.useSyncExternalStore<ThemePreference>(
    subscribeTheme,
    readDocumentTheme,
    () => "system"
  );
  const nextTheme = ORDER[(ORDER.indexOf(theme) + 1) % ORDER.length]!;

  function handleCycle() {
    applyTheme(nextTheme);
  }

  return (
    <Button
      type="button"
      variant="ghost"
      size={showLabel ? "sm" : "icon-sm"}
      onClick={handleCycle}
      aria-label={`Appearance: ${LABELS[theme]}. Switch to ${LABELS[nextTheme]}.`}
      title={`Appearance: ${LABELS[theme]} (switch to ${LABELS[nextTheme]})`}
      className={cn("text-muted-foreground hover:text-foreground", className)}
    >
      {theme === "light" ? (
        <SunIcon aria-hidden="true" className="size-4" />
      ) : theme === "dark" ? (
        <MoonIcon aria-hidden="true" className="size-4" />
      ) : (
        <MonitorIcon aria-hidden="true" className="size-4" />
      )}
      {showLabel ? <span>{LABELS[theme]}</span> : null}
    </Button>
  );
}
