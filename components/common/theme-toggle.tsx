"use client";

import * as React from "react";
import { MonitorIcon, MoonIcon, SunIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  applyDocumentTheme,
  readDocumentTheme,
  subscribeThemePreference,
  type ThemePreference,
} from "./theme-controller";

export type { ThemePreference };

const ORDER: readonly ThemePreference[] = ["system", "light", "dark"];
const LABELS: Record<ThemePreference, string> = {
  system: "System",
  light: "Light",
  dark: "Dark",
};

const subscribeHydration = () => () => {};

/**
 * Compact, zero-provider theme control cycling System -> Light -> Dark.
 * Renders only after client hydration so JavaScript-disabled views never
 * display an inert control; server-rendered cookies and the CSS system
 * preference fallback still apply without JavaScript.
 */
export function ThemeToggle({
  className,
  showLabel = false,
}: {
  className?: string;
  showLabel?: boolean;
}) {
  const hydrated = React.useSyncExternalStore(
    subscribeHydration,
    () => true,
    () => false
  );
  const theme = React.useSyncExternalStore<ThemePreference>(
    subscribeThemePreference,
    readDocumentTheme,
    () => "system"
  );

  if (!hydrated) return null;

  const nextTheme = ORDER[(ORDER.indexOf(theme) + 1) % ORDER.length]!;

  function handleCycle() {
    applyDocumentTheme(nextTheme, { persist: true, broadcast: true });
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
