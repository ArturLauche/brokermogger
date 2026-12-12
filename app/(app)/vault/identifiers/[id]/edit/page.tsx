import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { PageHeader } from "@/components/common/page-header";
import { requireActorOrRedirect } from "@/lib/auth";
import { isAppError } from "@/lib/core/errors";
import { getIdentifierEditorSummary } from "@/lib/db/repositories/profiles";
import { IDENTIFIER_TYPE_LABELS } from "@/lib/requests/labels";
import { IdentifierEditor } from "../../../identifier-form";
export const metadata = { title: "Edit identifier" };
export default async function EditIdentifierPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const actor = await requireActorOrRedirect();
  const row = await getIdentifierEditorSummary(actor, (await params).id).catch(
    (error) => {
      if (
        isAppError(error) &&
        ["NOT_FOUND", "FORBIDDEN", "VALIDATION_FAILED"].includes(error.code)
      )
        notFound();
      throw error;
    }
  );
  if (row.isPrimary && ["FULL_NAME", "EMAIL"].includes(row.type))
    redirect(`/vault/profiles/${row.profileId}/edit`);
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5">
      <PageHeader
        title="Edit identifier"
        description={row.profile.displayName}
        breadcrumb={
          <Link href="/vault" className="underline underline-offset-4">
            Back to data vault
          </Link>
        }
      />
      <div className="space-y-2 border-y py-4 text-sm">
        <p className="font-medium">{IDENTIFIER_TYPE_LABELS[row.type]}</p>
        <p className="font-mono [overflow-wrap:anywhere]">{row.maskedPreview}</p>
        <p className="leading-6 text-muted-foreground">
          A change requires fresh review of any affected drafts. It does not change
          messages you already sent.
        </p>
      </div>
      <IdentifierEditor key={row.id} identifierId={row.id} />
    </div>
  );
}
