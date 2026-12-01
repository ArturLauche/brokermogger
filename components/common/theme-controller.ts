"use client";

/**
 * Lightweight document-level theme controller initialized once in
 * `instrumentation-client.ts`. Keeps `.dark`, `color-scheme`, and
 * `<meta name="theme-color">` synchronized across OS preference changes,
 * routes without a mounted toggle, and multiple browser tabs.
 */
export type ThemePreference = "light" | "dark" | "system";

export const LIGHT_THEME_COLOR = "#fafafa";
export const DARK_THEME_COLOR = "#0a0a0a";

const THEME_COOKIE = "bm_theme";
const THEME_CHANNEL = "bm-theme";
const THEME_STORAGE_KEY = "bm_theme_sync";
const DARK_MEDIA_QUERY = "(prefers-color-scheme: dark)";

const listeners = new Set<() => void>();
let initialized = false;
let channel: BroadcastChannel | null = null;

export function parseThemePreference(raw: string | null | undefined): ThemePreference {
  if (raw === "light" || raw === "dark" || raw === "system") return raw;
  return "system";
}

export function readDocumentTheme(): ThemePreference {
  if (typeof document === "undefined") return "system";
  return parseThemePreference(document.documentElement.getAttribute("data-theme"));
}

function resolveEffectiveTheme(
  preference: ThemePreference,
  systemDark: boolean
): "light" | "dark" {
  if (preference === "dark") return "dark";
  if (preference === "light") return "light";
  return systemDark ? "dark" : "light";
}

function syncThemeColorMeta(effective: "light" | "dark") {
  if (typeof document === "undefined") return;
  const color = effective === "dark" ? DARK_THEME_COLOR : LIGHT_THEME_COLOR;
  const existing = [...document.querySelectorAll('meta[name="theme-color"]')];
  if (existing.length === 0) {
    const meta = document.createElement("meta");
    meta.name = "theme-color";
    meta.content = color;
    document.head.appendChild(meta);
    return;
  }
  const primary = existing[0]!;
  primary.removeAttribute("media");
  primary.setAttribute("content", color);
  for (const extra of existing.slice(1)) {
    extra.remove();
  }
}

function notifyListeners() {
  for (const listener of listeners) {
    listener();
  }
}

export function applyDocumentTheme(
  preference: ThemePreference,
  options: { persist?: boolean; broadcast?: boolean } = {}
) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const systemDark =
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia(DARK_MEDIA_QUERY).matches;
  const effective = resolveEffectiveTheme(preference, systemDark);

  root.setAttribute("data-theme", preference);
  root.classList.toggle("dark", effective === "dark");
  root.style.colorScheme = effective;
  syncThemeColorMeta(effective);

  if (options.persist) {
    const secure =
      typeof location !== "undefined" && location.protocol === "https:" ? "; secure" : "";
    document.cookie = `${THEME_COOKIE}=${preference}; path=/; max-age=31536000; samesite=lax${secure}`;
  }

  if (options.broadcast) {
    try {
      channel?.postMessage({ preference });
    } catch {
      // BroadcastChannel may be unavailable in restricted contexts.
    }
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, `${preference}:${Date.now()}`);
    } catch {
      // Ignore storage restrictions.
    }
  }

  notifyListeners();
}

export function initThemeController() {
  if (initialized || typeof window === "undefined") return;
  initialized = true;

  const media =
    typeof window.matchMedia === "function" ? window.matchMedia(DARK_MEDIA_QUERY) : null;

  if (media) {
    const handleMediaChange = () => {
      if (readDocumentTheme() === "system") {
        applyDocumentTheme("system", { persist: false, broadcast: false });
      }
    };
    media.addEventListener("change", handleMediaChange);
  }

  if (typeof BroadcastChannel !== "undefined") {
    try {
      channel = new BroadcastChannel(THEME_CHANNEL);
      channel.addEventListener("message", (event: MessageEvent) => {
        const next = parseThemePreference(
          typeof event.data === "object" && event.data !== null
            ? (event.data as { preference?: string }).preference
            : undefined
        );
        if (next !== readDocumentTheme()) {
          applyDocumentTheme(next, { persist: false, broadcast: false });
        }
      });
    } catch {
      channel = null;
    }
  }

  window.addEventListener("storage", (event: StorageEvent) => {
    if (event.key !== THEME_STORAGE_KEY || !event.newValue) return;
    const raw = event.newValue.split(":")[0];
    const next = parseThemePreference(raw);
    if (next !== readDocumentTheme()) {
      applyDocumentTheme(next, { persist: false, broadcast: false });
    }
  });

  applyDocumentTheme(readDocumentTheme(), { persist: false, broadcast: false });
}

export function subscribeThemePreference(listener: () => void): () => void {
  initThemeController();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
