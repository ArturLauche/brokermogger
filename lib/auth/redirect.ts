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

/** Returns a bounded application page path for post-login navigation. */
export function safeNextPath(raw: unknown, fallback = ""): string {
  if (typeof raw !== "string" || /[\u0000-\u001f\u007f\\]/.test(raw)) return fallback;
  const candidate = raw.trim();
  if (
    candidate.length > 500 ||
    !candidate.startsWith("/") ||
    candidate.startsWith("//")
  ) {
    return fallback;
  }

  const origin = "https://local.invalid";
  const target = new URL(candidate, origin);
  const { pathname, search, hash } = target;
  if (
    target.origin !== origin ||
    pathname.startsWith("//") ||
    /^\/(?:login|api)(?:\/|$)/i.test(pathname)
  ) {
    return fallback;
  }
  const normalized = `${pathname}${search}${hash}`;
  return normalized.length <= 500 ? normalized : fallback;
}
