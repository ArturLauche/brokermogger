import { REQUEST_CHANNEL_LABELS, REQUEST_TYPE_LABELS } from "@/lib/requests/labels";
import { germanyPostalRight } from "@/lib/brokers/requirements";
import { hasReviewedInputs } from "@/lib/requests/identity";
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
  const postalReply = snapshot?.envelopeHash
    ? readApprovalEnvelope(snapshot).postalReply
    : undefined;
  const needsReplyChoice = Boolean(
    snapshot && germanyPostalRight(request.broker) && !postalReply
  );
  const regenerateOnly = postalReply
    ? "postal"
    : snapshot && !hasReviewedInputs(snapshot.variables)
      ? "legacy"
      : null;
  const editable =
    (request.status === "DRAFT" || canTransition(request.status, "DRAFT", "USER")) &&
    !request.outboundEmails.length &&
    !request.currentSnapshotSubmitted;
  return (
    <div className="mx-auto w-full max-w-5xl space-y-6">
      <PageHeader
        breadcrumb={
          <Link href={`/requests/${request.id}`} className="underline underline-offset-4">
            Back to request
          </Link>
        }
        title="Edit request draft"
        description={`${request.broker.legalName} · ${REQUEST_TYPE_LABELS[request.requestType]}`}
      />
      <div className="grid min-w-0 items-start gap-6 border-t pt-5 lg:grid-cols-[minmax(0,1.9fr)_minmax(16rem,1fr)]">
        <aside
          aria-labelledby="draft-info"
          className="space-y-3 lg:col-start-2 lg:row-start-1 lg:border-l lg:pl-6"
        >
          <h2 id="draft-info" className="font-heading text-base font-semibold">
            {snapshot ? `Version ${snapshot.version}` : "Draft details"}
          </h2>
          <dl className="grid gap-3 text-sm [overflow-wrap:anywhere] sm:grid-cols-2 lg:grid-cols-1">
            <div>
              <dt className="text-[13px] text-muted-foreground">Profile</dt>
              <dd>{request.profile.displayName}</dd>
            </div>
            <div>
              <dt className="text-[13px] text-muted-foreground">Delivery</dt>
              <dd>{REQUEST_CHANNEL_LABELS[request.channel]}</dd>
            </div>
          </dl>
          {editable && !needsReplyChoice && (
            <p className="text-sm leading-6 text-muted-foreground">
              Saving a draft never submits it. Even if you approved a previous letter, you
              must approve the new version separately.
            </p>
          )}
        </aside>
        <div className="min-w-0 lg:col-start-1 lg:row-start-1">
          {!editable ? (
            <p className="rounded-lg border border-border bg-card p-5 text-sm leading-6 text-muted-foreground">
              This draft can no longer be edited. Return to the request to check for a
              submission, a pending send or a closed request.
            </p>
          ) : needsReplyChoice ? (
            <div className="space-y-4 rounded-lg border border-border p-5 text-sm leading-6">
              <p>
                This older postal draft has no saved reply contact. Start a new request to
                choose where the broker should reply. Check the active profile before
                continuing. The earlier letter stays in this request’s history.
              </p>
              <Button asChild>
                <Link
                  href={`/requests/new?${new URLSearchParams({ brokers: request.brokerId, type: request.requestType })}`}
                >
                  Start a new request
                </Link>
              </Button>
            </div>
          ) : request.status === "APPROVED" ? (
            <form
              action={returnToDraftAction}
              className="space-y-4 rounded-lg border border-border bg-card p-5"
            >
              <input name="requestId" type="hidden" value={request.id} />
              <p className="text-sm leading-6 text-muted-foreground">
                You have already approved this message, so it cannot be edited as it
                stands. Withdraw your approval to make changes. If sending has already
                started, check its outcome on the request page first.
              </p>
              <Button>Withdraw approval and edit</Button>
            </form>
          ) : snapshot ? (
            <DraftForm
              initial={{
                requestId: request.id,
                previousSnapshotId: snapshot.id,
                subject: regenerateOnly ? "" : snapshot.subject,
                body: regenerateOnly ? "" : snapshot.body,
              }}
              regenerateOnly={regenerateOnly}
              locale={snapshot.locale}
            />
          ) : (
            <p className="rounded-lg border border-border bg-card p-5 text-sm text-muted-foreground">
              There is no saved message text for this request. Return to the request page
              and start a new draft.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
