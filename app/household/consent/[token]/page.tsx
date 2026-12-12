import { InstancePublicFooter } from "@/components/layout/instance-public-footer";
import { PublicHeader } from "@/components/layout/public-header";
import { resolveConsentInvitation } from "@/lib/household/service";
import { COUNTRY_NAMES } from "@/lib/jurisdiction/types";
import { US_STATES } from "@/lib/jurisdiction/locations";
import { ConsentForm } from "./consent-form";
export const metadata = {
  title: "Household consent",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";
export default async function HouseholdConsentPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const consent = await resolveConsentInvitation(token);
  const messages = {
    VERIFIED: [
      "Permission granted",
      "The account holder may prepare requests about you. Each outbound message still needs their approval. You can withdraw permission below at any time. Messages already accepted by a provider cannot be recalled.",
    ],
    DECLINED: [
      "Invitation declined",
      "This invitation does not authorize any requests. The account holder would need to invite you again if you change your mind.",
    ],
    EXPIRED: [
      "Invitation expired",
      "The seven-day invitation window has ended. Ask the account holder for a new invitation.",
    ],
    REVOKED: [
      "Permission withdrawn",
      "This link no longer authorizes requests or queued sends. A new invitation is required to grant permission again.",
    ],
  } as const;
  const info = consent && consent.status !== "PENDING" ? messages[consent.status] : null;
  return (
    <>
      <PublicHeader links={[]} authMode="single" />
      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 px-4 py-8 focus:outline-none sm:px-6 sm:py-12"
      >
        <header className="space-y-2 border-b pb-5">
          <h1 className="font-heading text-2xl font-semibold tracking-tight">
            Household privacy requests
          </h1>
          {consent?.status === "PENDING" && (
            <p className="max-w-prose text-sm leading-6 text-muted-foreground">
              An account holder asked to manage privacy requests on your behalf. You can
              decline without checking either box.
            </p>
          )}
        </header>
        {!consent ? (
          <section className="space-y-2">
            <h2 className="font-heading text-base font-semibold">
              Invitation unavailable
            </h2>
            <p className="text-sm leading-6 text-muted-foreground">
              This invitation does not exist or its account is no longer active. Ask the
              account holder for a new link.
            </p>
          </section>
        ) : (
          <>
            {info && (
              <section className="space-y-2" role="status">
                <h2 className="font-heading text-base font-semibold">{info[0]}</h2>
                <p className="text-sm leading-6 text-muted-foreground">{info[1]}</p>
              </section>
            )}
            {consent.status === "PENDING" && (
              <section aria-labelledby="invite-terms" className="flex flex-col gap-5">
                <dl className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1">
                    <dt className="text-xs font-medium text-muted-foreground">
                      Invited email
                    </dt>
                    <dd className="font-mono text-sm [overflow-wrap:anywhere] text-foreground">
                      {consent.contactEmailMasked}
                    </dd>
                  </div>
                  <div className="space-y-1">
                    <dt className="text-xs font-medium text-muted-foreground">
                      Residence
                    </dt>
                    <dd className="text-sm text-foreground">
                      {COUNTRY_NAMES[consent.countryCode] ?? consent.countryCode}
                      {consent.region
                        ? ` · ${consent.countryCode === "US" ? (US_STATES[consent.region as keyof typeof US_STATES] ?? consent.region) : consent.region}`
                        : ""}
                    </dd>
                  </div>
                </dl>
                <p className="text-sm leading-6 text-muted-foreground">
                  The address identifies the invited person. Your residence determines
                  which rules and request routes are available.
                </p>
                <div className="space-y-2 border-l-2 border-foreground/30 pl-4">
                  <h2 id="invite-terms" className="font-heading font-semibold">
                    What you would allow
                  </h2>
                  <p className="text-sm leading-6">{consent.statementText}</p>
                </div>
                <ConsentForm token={token} />
              </section>
            )}
            {consent.status === "VERIFIED" && <ConsentForm token={token} withdraw />}
          </>
        )}
      </main>
      <InstancePublicFooter />
    </>
  );
}
