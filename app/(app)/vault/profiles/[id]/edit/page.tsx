import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/common/page-header";
import { getSessionUser, requireActorOrRedirect } from "@/lib/auth";
import { isAppError } from "@/lib/core/errors";
import { getProfileEditorSummary } from "@/lib/db/repositories/profiles";
import { maskEmail } from "@/lib/security/masking";
import { StatusBadge } from "@/components/common/status-badge";
import { ProfileEditor } from "./profile-form";
export const metadata = { title: "Edit profile" };
export default async function EditProfilePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const actor = await requireActorOrRedirect();
  const profile = await getProfileEditorSummary(actor, (await params).id).catch(
    (error) => {
      if (
        isAppError(error) &&
        ["NOT_FOUND", "FORBIDDEN", "VALIDATION_FAILED"].includes(error.code)
      )
        notFound();
      throw error;
    }
  );
  const user = profile.kind === "SELF" ? await getSessionUser() : null;
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-5">
      <PageHeader
        title="Edit profile"
        breadcrumb={
          <Link href="/vault" className="underline underline-offset-4">
            Back to data vault
          </Link>
        }
        description={profile.displayName}
        actions={<StatusBadge kind="consent" status={profile.consentStatus} />}
      />
      <div className="space-y-2 border-y py-4 text-sm">
        <p className="font-medium">Matching and reply details</p>
        <p className="[overflow-wrap:anywhere] text-muted-foreground">
          Profile contact email · {profile.contactEmailMasked ?? "Not recorded"}
        </p>
        <p className="max-w-prose leading-6 text-muted-foreground">
          Changes to matching details require a new review of affected drafts.
          {profile.kind === "HOUSEHOLD_ADULT"
            ? " Changing this adult’s name, contact address or residence also requires a new consent invitation."
            : ""}
        </p>
      </div>
      <ProfileEditor
        key={profile.id}
        profileId={profile.id}
        household={profile.kind === "HOUSEHOLD_ADULT"}
        maskedSignInEmail={user ? maskEmail(user.email) : undefined}
      />
    </div>
  );
}
