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
export function safeNextPath(raw: string | undefined, fallback = ""): string {
  const candidate = raw?.trim() ?? "";
  if (
    !candidate ||
    !candidate.startsWith("/") ||
    candidate.startsWith("//") ||
    candidate.startsWith("/login") ||
    /[\r\n\\]/.test(candidate)
  ) {
    return fallback;
  }
  return candidate.slice(0, 500);
}
