import { StatusBadge } from "@/components/common/status-badge";
import Link from "next/link";
import { PageHeader } from "@/components/common/page-header";
import { ConfirmSubmitButton } from "@/components/common/confirm-submit-button";
import { Button } from "@/components/ui/button";
import { requireActorOrRedirect } from "@/lib/auth";
import { listHousehold } from "@/lib/household/service";
import { resolveHouseholdInvitationState } from "@/lib/household/status";
import { profileIdentityDigest } from "@/lib/requests/envelope";
import { deleteProfileAction } from "../vault/actions";
import { InvitationForm, MemberActions } from "./household-forms";
export const metadata = { title: "Household profiles" };
export default async function HouseholdPage() {
  const actor = await requireActorOrRedirect();
  const members = await listHousehold(actor);
  return (
    <div className="@container flex min-w-0 flex-col gap-5">
      <PageHeader
        title="Household profiles"
        description="Manage another adult’s requests with their explicit permission. Children’s profiles are not supported."
      />
      <div className="grid min-w-0 items-start gap-6 border-t pt-5 @3xl:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] @5xl:gap-9">
        <section className="min-w-0 space-y-4" aria-label="Household members">
          <h2 className="text-base font-semibold">People you manage</h2>
          {!members.length && (
            <div className="max-w-prose space-y-4 text-sm leading-6">
              <p className="text-muted-foreground">
                No other adults are on your account. Only invite someone who has asked for
                your help.
              </p>
              <ol className="list-decimal space-y-2 pl-5 marker:text-muted-foreground">
                <li>Send the adult a private invitation.</li>
                <li>They check their details and decide whether to give permission.</li>
                <li>Once they agree, choose their profile before preparing a request.</li>
              </ol>
              <p className="border-l-2 pl-3 text-muted-foreground">
                They can withdraw permission at any time. You still review and approve
                each request separately.
              </p>
            </div>
          )}
          {members.map((member) => {
            const consent = member.consents[0];
            const bound =
              (consent?.scope as { profileDigest?: string } | undefined)
                ?.profileDigest === profileIdentityDigest(member.profile);
            const invitationState = resolveHouseholdInvitationState({
              bound,
              invitationExpired: member.invitationExpired,
              consentStatus: consent?.status,
            });
            return (
              <article
                key={member.id}
                className="min-w-0 space-y-3 border-t py-4 [overflow-wrap:anywhere]"
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <h3 className="text-[15px] font-semibold">
                        {member.profile.displayName}
                      </h3>
                      <StatusBadge
                        kind="householdInvitation"
                        status={invitationState.kind}
                      />
                    </div>
                    <p className="text-sm text-muted-foreground">
                      {member.relationship.replaceAll("_", " ").toLowerCase()} ·{" "}
                      <span className="font-mono text-xs">
                        {member.invitedEmailMasked ?? "Contact email needed"}
                      </span>
                    </p>
                    <p className="text-sm leading-6 text-muted-foreground">
                      {invitationState.description}
                    </p>
                  </div>
                  <Button asChild variant="outline" size="sm">
                    <Link href={`/vault/profiles/${member.profileId}/edit`}>
                      Edit profile
                    </Link>
                  </Button>
                </div>
                <MemberActions
                  key={JSON.stringify([
                    member.profileId,
                    consent?.id,
                    consent?.status,
                    invitationState.kind,
                  ])}
                  memberId={member.id}
                  profileId={member.profileId}
                  consentId={consent?.id ?? ""}
                  expectedStatus={consent?.status ?? "NONE"}
                  stateKind={invitationState.kind}
                  profileLabel={member.profile.displayName}
                />
                <div className="border-t border-border pt-3">
                  <ConfirmSubmitButton
                    action={deleteProfileAction}
                    hidden={{ profileId: member.profileId }}
                    label="Delete household profile"
                    title="Delete household profile"
                    description="Erase this profile’s identifiers and related message content. Queued requests are cancelled and files are queued for cleanup."
                    consequences={[
                      "Minimal pseudonymous consent and audit proof is retained.",
                      "Previously accepted messages cannot be recalled.",
                    ]}
                    confirmationPhrase="DELETE"
                    destructive
                  />
                </div>
              </article>
            );
          })}
        </section>
        <InvitationForm />
      </div>
    </div>
  );
}
