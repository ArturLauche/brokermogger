import { env } from "@/lib/config/env";
import { DEFAULT_REPOSITORY_URL, isPlaceholderSecurityContact } from "@/lib/config/site";
import { absoluteUrl } from "@/lib/seo/crawling";
import { buildSecurityTxt } from "@/lib/seo/securityTxt";

export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  if (isPlaceholderSecurityContact(env.SECURITY_CONTACT_EMAIL))
    return new Response("No security contact is configured for this instance.\n", {
      status: 404,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-store",
      },
    });
  const expiresAt = new Date(Date.now() + 180 * 24 * 60 * 60 * 1000);
  let repositoryUrl = DEFAULT_REPOSITORY_URL;
  try {
    const { getPublicInstanceLinks } = await import("@/lib/config/runtimeSettings");
    const configured = (await getPublicInstanceLinks()).repositoryUrl.trim();
    if (configured) repositoryUrl = configured.replace(/\/+$/, "");
  } catch {
    repositoryUrl = DEFAULT_REPOSITORY_URL;
  }
  const body = buildSecurityTxt({
    contactEmail: env.SECURITY_CONTACT_EMAIL,
    ...(new URL(env.APP_BASE_URL).protocol === "https:"
      ? { canonicalUrl: absoluteUrl(env.APP_BASE_URL, "/.well-known/security.txt") }
      : {}),
    expiresAt,
    ...(new URL(repositoryUrl).protocol === "https:"
      ? { policyUrl: `${repositoryUrl}/blob/main/SECURITY.md` }
      : {}),
  });

  return new Response(body, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=86400",
    },
  });
}
