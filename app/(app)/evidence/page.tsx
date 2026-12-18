import { PaperclipIcon } from "lucide-react";
import Link from "next/link";

import { EmptyState } from "@/components/common/empty-state";
import { PageHeader } from "@/components/common/page-header";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { EvidenceUploadForm } from "./upload-form";
import { ConfirmSubmitButton } from "@/components/common/confirm-submit-button";
import { REQUEST_TYPE_LABELS } from "@/lib/requests/labels";
import { REQUEST_STATUS_LABELS } from "@/components/common/status-badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { resolveActiveProfileForRequest } from "@/app/_lib/active-profile";
import { requireActorOrRedirect } from "@/lib/auth";
import { listOwnedRequests, getOwnedRequestChoice } from "@/lib/db/repositories/requests";
import { listEvidence } from "@/lib/evidence/service";
import { getEffectiveFairUse } from "@/lib/config/runtimeSettings";
import { formatIsoDate } from "@/lib/format/datetime";
import { ListNavigation } from "@/components/common/list-navigation";
import { ListFilters } from "@/components/common/list-filters";
import { ListResultSummary } from "@/components/common/list-result-summary";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { evidenceKindSchema } from "@/lib/validation/enums";
import { readListResult } from "@/app/_lib/list-result";
import { ListInputErrorPage } from "@/components/common/list-input-error";
import { isAppError } from "@/lib/core/errors";
import { notFound } from "next/navigation";

import { deleteEvidenceAction } from "./actions";

export const metadata = { title: "Evidence" };
export const dynamic = "force-dynamic";

export default async function EvidencePage({
  searchParams,
}: {
  searchParams: Promise<{
    stored?: string;
    removed?: string;
    error?: string;
    code?: string;
    requestId?: string;
    search?: string;
    kind?: string;
    expiry?: string;
    cursor?: string;
    requestSearch?: string;
    requestCursor?: string;
  }>;
}) {
  const actor = await requireActorOrRedirect();
  const params = await searchParams;
  const fairUse = await getEffectiveFairUse(actor.userId);
  const selection = await readListResult(
    params.requestId
      ? getOwnedRequestChoice(actor, params.requestId).catch((error) => {
          if (isAppError(error) && ["NOT_FOUND", "FORBIDDEN"].includes(error.code))
            notFound();
          throw error;
        })
      : Promise.resolve(null)
  );
  if (!selection.ok) return <ListInputErrorPage title="Evidence" path="/evidence" />;
  const selected = selection.value;
  // A deep link can point at another profile on the same account. Keep both
  // result pages on its profile without silently changing the profile cookie.
  const profile =
    selected?.profile ?? (await resolveActiveProfileForRequest(actor)).active;
  const result = await readListResult(
    Promise.all([
      listEvidence(actor, profile?.id ?? null, params),
      listOwnedRequests(actor, profile?.id ?? null, {
        search: params.requestSearch,
        cursor: params.requestCursor,
      }),
    ])
  );
  if (!result.ok) return <ListInputErrorPage title="Evidence" path="/evidence" />;
  const [page, requestPage] = result.value;
  const requests = [
    ...new Map(
      [...(selected ? [selected] : []), ...requestPage.items].map((row) => [row.id, row])
    ).values(),
  ];

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <PageHeader
        title="Evidence"
        description={
          selected
            ? `${profile?.displayName} · ${selected.broker.legalName} · ${selected.externalReference ?? selected.id}`
            : profile
              ? `Files for ${profile.displayName} and unlinked account files.`
              : "Screenshots and files stored on your account."
        }
        actions={
          <>
            {selected ? (
              <Button asChild variant="outline">
                <Link href="/evidence">All files for active profile</Link>
              </Button>
            ) : null}
            <Button asChild>
              <a href="#upload-evidence">Upload evidence</a>
            </Button>
          </>
        }
      />
      {params.removed === "1" ? (
        <Alert role="status">
          <AlertTitle>File deleted.</AlertTitle>
        </Alert>
      ) : null}
      {params.stored === "1" ? (
        <Alert role="status">
          <AlertTitle>File stored.</AlertTitle>
        </Alert>
      ) : null}
      {params.error ? (
        <Alert variant="destructive">
          <AlertTitle>
            {params.error === "delete"
              ? params.code === "STORAGE_FAILED"
                ? "File removal is pending"
                : "File deletion could not be confirmed"
              : "The file could not be stored"}
          </AlertTitle>
          <AlertDescription>
            {params.error === "delete"
              ? params.code === "STORAGE_FAILED"
                ? "The file is blocked from further downloads. Removal is pending and cleanup will retry."
                : "Reload the file list and try again."
              : "Choose a PNG, JPEG, or PDF up to 8 MB. Identity documents require a recorded verification request and consent."}
            {params.code ? (
              <>
                {" "}
                Error code: <code>{params.code}</code>
              </>
            ) : null}
          </AlertDescription>
        </Alert>
      ) : null}

      <ListFilters
        path="/evidence"
        prefix="evidence"
        searchLabel="Broker name or masked filename"
        resetHref={selected ? `/evidence?requestId=${selected.id}` : "/evidence"}
        values={params}
        hidden={{
          requestId: params.requestId,
          requestSearch: params.requestSearch,
          requestCursor: params.requestCursor,
        }}
        selects={[
          {
            name: "kind",
            label: "File kind",
            options: [
              { value: "all", label: "All kinds" },
              ...evidenceKindSchema.options.map((value) => ({
                value,
                label: value.toLowerCase().replaceAll("_", " "),
              })),
            ],
          },
          {
            name: "expiry",
            label: "Availability",
            options: [
              { value: "all", label: "All stored files" },
              { value: "available", label: "Available" },
              { value: "expired", label: "Expired" },
            ],
          },
        ]}
      />
      <ListResultSummary shown={page.items.length} total={page.total} noun="file" />
      {page.items.length === 0 ? (
        <EmptyState
          icon={PaperclipIcon}
          title={
            params.search ||
            (params.kind && params.kind !== "all") ||
            (params.expiry && params.expiry !== "all") ||
            params.cursor
              ? "No matching files"
              : "No files stored"
          }
          description="Upload a screenshot of a broker page or a PDF reply. Do not upload identity documents unless asked."
        />
      ) : (
        <Table scrollLabel="Stored evidence" reflow>
          <TableHeader>
            <TableRow>
              <TableHead>File</TableHead>
              <TableHead>Request</TableHead>
              <TableHead>Created</TableHead>
              <TableHead>Expiry</TableHead>
              <TableHead>Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {page.items.map((file) => (
              <TableRow key={file.id}>
                <TableCell>
                  <span className="font-medium">
                    {file.filenameMasked ?? "Stored file"}
                  </span>
                  <p className="text-xs text-muted-foreground">
                    {file.kind.replaceAll("_", " ").toLowerCase()} ·{" "}
                    {Math.ceil(file.byteSize / 1024)} KB
                  </p>
                </TableCell>
                <TableCell>
                  {file.removalRequest ? (
                    <Link
                      className="underline"
                      href={`/requests/${file.removalRequest.id}`}
                    >
                      <span>
                        {file.removalRequest.broker.legalName}
                        {file.removalRequest.externalReference ? (
                          <span className="mt-1 block font-mono text-xs">
                            {file.removalRequest.externalReference}
                          </span>
                        ) : null}
                      </span>
                    </Link>
                  ) : (
                    "No linked request"
                  )}
                </TableCell>
                <TableCell mobileLabel="Created">
                  {formatIsoDate(file.createdAt)}
                </TableCell>
                <TableCell mobileLabel="Expiry">
                  {file.expiresAt ? formatIsoDate(file.expiresAt) : "No date set"}
                </TableCell>
                <TableCell>
                  <div className="flex flex-wrap items-center gap-2">
                    {file.expiresAt && file.expiresAt <= new Date() ? (
                      <span className="inline-flex min-h-11 items-center text-sm text-muted-foreground">
                        Expired · download unavailable
                      </span>
                    ) : (
                      <Button asChild variant="outline" size="sm">
                        <a href={`/api/evidence/${file.id}/download`}>Download</a>
                      </Button>
                    )}
                    <ConfirmSubmitButton
                      action={deleteEvidenceAction}
                      hidden={{ evidenceId: file.id, requestId: selected?.id ?? "" }}
                      label="Delete"
                      title="Delete this file?"
                      description={`Remove ${file.filenameMasked ?? "the file"} stored on ${formatIsoDate(file.createdAt)}${file.removalRequest ? " for " + file.removalRequest.broker.legalName : ""}? This cannot be undone.`}
                      consequences={[
                        "You will lose access to this file. Any data finding supported only by this attachment will also be removed.",
                        "Separately recorded reply text and the request history remain.",
                      ]}
                      destructive
                    />
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <ListNavigation
        path="/evidence"
        filters={{
          search: params.search,
          kind: params.kind,
          expiry: params.expiry,
          requestId: params.requestId,
          requestSearch: params.requestSearch,
          requestCursor: params.requestCursor,
        }}
        cursor={params.cursor}
        nextCursor={page.nextCursor}
        label="Evidence results"
      />

      <section
        id="upload-evidence"
        tabIndex={-1}
        className="mt-2 grid min-w-0 scroll-mt-20 gap-5 border-t pt-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:gap-9"
        aria-labelledby="upload-heading"
      >
        <div className="min-w-0 space-y-3">
          <h2 id="upload-heading" className="text-base font-semibold">
            Upload evidence
          </h2>
          <p className="text-sm text-muted-foreground">
            {profile
              ? `Find a request for ${profile.displayName} before choosing a file. `
              : "Choose a file to keep in your account. "}
            Unlinked files are available across your profiles. Files stay here until you
            delete them or the retention period ends.
          </p>
          <form
            key={params.requestSearch ?? ""}
            method="get"
            action="/evidence#upload-evidence"
            className="flex flex-wrap items-end gap-2"
          >
            {(["search", "kind", "expiry", "cursor", "requestId"] as const).map((key) =>
              params[key] ? (
                <input key={key} type="hidden" name={key} value={params[key]} />
              ) : null
            )}
            <div className="min-w-0 flex-[1_1_16rem] space-y-2">
              <Label htmlFor="upload-request-search">
                Find a request by broker name or reference
              </Label>
              <Input
                id="upload-request-search"
                name="requestSearch"
                type="search"
                maxLength={100}
                defaultValue={params.requestSearch ?? ""}
              />
            </div>
            <Button type="submit" variant="outline">
              Find requests
            </Button>
          </form>
          <ListResultSummary
            shown={requestPage.items.length}
            total={requestPage.total}
            noun="request"
          />
          <ListNavigation
            path="/evidence"
            filters={{
              search: params.search,
              kind: params.kind,
              expiry: params.expiry,
              cursor: params.cursor,
              requestId: params.requestId,
              requestSearch: params.requestSearch,
            }}
            cursor={params.requestCursor}
            cursorName="requestCursor"
            nextCursor={requestPage.nextCursor}
            label="Upload request choices"
          />
        </div>
        <EvidenceUploadForm
          profileName={profile?.displayName ?? ""}
          dailyUploadLimit={fairUse.evidenceUploadsPerDay}
          key={`${params.requestCursor ?? ""}:${params.requestSearch ?? ""}:${params.requestId ?? ""}:${page.total}:${page.items[0]?.id ?? ""}`}
          requestId={selected?.id ?? ""}
          requests={requests.map((request) => ({
            id: request.id,
            label: `${request.broker.legalName} · ${request.externalReference ?? request.id} · ${REQUEST_TYPE_LABELS[request.requestType]} · ${REQUEST_STATUS_LABELS[request.status]}`,
          }))}
        />
      </section>
    </div>
  );
}
