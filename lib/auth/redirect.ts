/** Only this instance's configured origin may receive authentication redirects. */
export function authRedirect(url: string, applicationUrl: string): string {
  const application = new URL(applicationUrl);
  const fallback = new URL("/dashboard", application).href;
  try {
    const target = new URL(url, application);
    return target.origin === application.origin ? target.href : fallback;
  } catch {
    return fallback;
  }
}

/** Tokens must only be delivered to this instance's configured callback origin. */
export function magicLinkUrlForInstance(url: string, applicationUrl: string): string {
  const callback = new URL(url);
  const application = new URL(applicationUrl);
  const link = new URL(application.origin);
  link.pathname = callback.pathname;
  link.search = callback.search;
  return link.href;
}

/** Ensures relative post-login redirects stay inside the application. */
export function safeNextPath(raw: unknown, fallback = ""): string {
  if (typeof raw !== "string") return fallback;
  const candidate = raw.trim();
  if (
    !candidate ||
    !candidate.startsWith("/") ||
    candidate.startsWith("//") ||
    candidate.startsWith("/login") ||
    /[\u0000-\u001f\u007f\\]/.test(candidate)
  ) {
    return fallback;
  }
  try {
    const parsed = new URL(candidate, "https://safe.invalid");
    if (
      parsed.origin !== "https://safe.invalid" ||
      !parsed.pathname.startsWith("/") ||
      parsed.pathname.startsWith("/login")
    ) {
      return fallback;
    }
  } catch {
    return fallback;
  }
  return candidate.slice(0, 500);
}
