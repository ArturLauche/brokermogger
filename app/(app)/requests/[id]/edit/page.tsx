import { germanyPostalRight } from "@/lib/brokers/requirements";
import { readApprovalEnvelope } from "@/lib/requests/envelope";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { returnToDraftAction } from "../../actions";
import { PageHeader } from "@/components/common/page-header";
import { loadPrivateRequest } from "@/app/_lib/private-request";
import { requireActorOrRedirect } from "@/lib/auth";
import { requirePermission } from "@/lib/permissions/policy";
import { canTransition } from "@/lib/requests/stateMachine";
import { DraftForm } from "./draft-form";

export const metadata = { title: "Edit request draft" };

export default async function EditDraftPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const actor = await requireActorOrRedirect();
  const request = await loadPrivateRequest(actor, (await params).id);
  requirePermission(actor, "request:update", { ownerUserId: request.userId });
  const snapshot = request.snapshots[0];
  const scopedPostal = Boolean(
    germanyPostalRight(request.broker) ||
    (snapshot?.envelopeHash && readApprovalEnvelope(snapshot).postalReply)
  );
  const editable =
    (request.status === "DRAFT" || canTransition(request.status, "DRAFT", "USER")) &&
    !request.outboundEmails.length &&
    !request.currentSnapshotSubmitted;
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-5">
      <Link
        href={`/requests/${request.id}`}
        className="w-fit text-xs font-medium text-muted-foreground underline underline-offset-4 transition-colors hover:text-foreground"
      >
        Back to request
      </Link>
      <PageHeader
        title="Edit request draft"
        description={`${request.broker.legalName} · If you save changes, you will need to review and approve the new text before it can be sent.`}
      />
      {!editable ? (
        <p className="rounded-lg border border-border bg-card p-5 text-sm leading-6 text-muted-foreground">
          This draft can no longer be edited — it may already have been submitted, or the
          request is closed. Return to the request page to see its history and the next
          steps available.
        </p>
      ) : request.status === "APPROVED" ? (
        <form
          action={returnToDraftAction}
          className="space-y-4 rounded-lg border border-border bg-card p-5"
        >
          <input name="requestId" type="hidden" value={request.id} />
          <p className="text-sm leading-6 text-muted-foreground">
            You have already approved this message, so it cannot be edited as it stands.
            Withdraw your approval to make changes. If sending has already started, check
            its outcome on the request page first.
          </p>
          <Button>Withdraw approval and edit</Button>
        </form>
      ) : snapshot ? (
        <div className="rounded-lg border border-border bg-card p-5 md:p-6">
          <DraftForm
            initial={{
              requestId: request.id,
              previousSnapshotId: snapshot.id,
              subject: scopedPostal ? "" : snapshot.subject,
              body: scopedPostal ? "" : snapshot.body,
            }}
            canRegenerate
            regenerateOnly={scopedPostal}
          />
        </div>
      ) : (
        <p className="rounded-lg border border-border bg-card p-5 text-sm text-muted-foreground">
          There is no saved message text for this request. Return to the request page and
          start a new draft.
        </p>
      )}
    </div>
  );
}
