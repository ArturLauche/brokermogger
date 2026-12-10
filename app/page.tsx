import type { Metadata } from "next";

import { InstancePublicFooter } from "@/components/layout/instance-public-footer";
import { PublicHeader } from "@/components/layout/public-header";
import { ClosingCta } from "@/components/marketing/closing-cta";
import { CountryCoverage } from "@/components/marketing/country-coverage";
import { Faq } from "@/components/marketing/faq";
import { Hero } from "@/components/marketing/hero";
import { HowItWorks } from "@/components/marketing/how-it-works";
import { Limitations } from "@/components/marketing/limitations";
import { OpenSourceHosting } from "@/components/marketing/open-source-hosting";
import { SecurityPrinciples } from "@/components/marketing/security-principles";
import { JsonLd } from "@/components/seo/json-ld";
import { env } from "@/lib/config/env";
import { getPublicInstanceLinks } from "@/lib/config/runtimeSettings";
import {
  DEFAULT_DOCUMENTATION_URL,
  DEFAULT_REPOSITORY_URL,
  SITE_DESCRIPTION,
  SITE_NAME,
  SITE_TAGLINE,
} from "@/lib/config/site";
import { buildLandingJsonLd } from "@/lib/seo/jsonld";

export const metadata: Metadata = {
  title: { absolute: `${SITE_NAME} — ${SITE_TAGLINE}` },
  description: SITE_DESCRIPTION,
  alternates: { canonical: "/" },
  robots: { index: true, follow: true },
  openGraph: {
    type: "website",
    siteName: SITE_NAME,
    locale: "en_US",
    title: SITE_TAGLINE,
    description: SITE_DESCRIPTION,
    url: "/",
  },
};

export const dynamic = "force-dynamic";

/**
 * Signed-out landing page.
 *
 * Server-rendered content, links, and native FAQ disclosures work without
 * JavaScript.
 */
export default async function LandingPage() {
  let repositoryUrl = DEFAULT_REPOSITORY_URL;
  let documentationUrl = DEFAULT_DOCUMENTATION_URL;

  try {
    const links = await getPublicInstanceLinks();
    if (links.repositoryUrl) repositoryUrl = links.repositoryUrl;
    if (links.documentationUrl) documentationUrl = links.documentationUrl;
  } catch {
    // Offline and build renders keep the compiled defaults.
  }

  return (
    <>
      <JsonLd data={buildLandingJsonLd({ baseUrl: env.APP_BASE_URL, repositoryUrl })} />
      <PublicHeader authMode="single" />
      <main id="main-content" tabIndex={-1} className="flex-1 focus:outline-none">
        <Hero />
        <HowItWorks />
        <CountryCoverage />
        <Limitations />
        <SecurityPrinciples />
        <OpenSourceHosting
          repositoryUrl={repositoryUrl}
          documentationUrl={documentationUrl}
        />
        <Faq documentationUrl={documentationUrl} />
        <ClosingCta />
      </main>
      <InstancePublicFooter />
    </>
  );
}
