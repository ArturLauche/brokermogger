/** Report orchestration; all persistence and worker fencing lives in repositories. */
import { PassThrough } from "node:stream";
import PDFDocument from "pdfkit";
import { recordAudit } from "@/lib/audit/service";
import {
  createOwnedReport,
  getOwnedReport,
  listOwnedReports,
  updateOwnedReportJob,
} from "@/lib/db/repositories/reports";
import {
  abandonUnpublishedReportFile,
  beginReportGeneration,
  failReportGeneration,
  loadReportPage,
  publishReportFile,
} from "@/lib/db/repositories/reportGeneration";
import { downloadEvidence } from "@/lib/evidence/service";
import { NotFoundError } from "@/lib/core/errors";
import type { ClaimedJob } from "@/lib/jobs/types";
import { parseJobPayload } from "@/lib/jobs/payloads";
import { requirePermission } from "@/lib/permissions/policy";
import { systemActor, type ActorContext } from "@/lib/permissions/actor";
import { purgePrivateFile, storePrivateFile } from "@/lib/storage/privateFiles";
import { buildReportPayload, reportToJson, type ReportRequestRow } from "./build";

export async function requestReport(actor: ActorContext, input: unknown) {
  const report = await createOwnedReport(actor, input);
  await recordAudit({
    actor,
    action: "report.requested",
    resourceType: "report",
    resourceId: report.id,
  });
  return report;
}
export async function listReports(actor: ActorContext, input: unknown = {}) {
  return listOwnedReports(actor, input);
}
export async function changeReportJob(
  actor: ActorContext,
  input: { id: string; operation: "retry" | "cancel" }
) {
  await updateOwnedReportJob(actor, input);
  await recordAudit({
    actor,
    action: input.operation === "retry" ? "report.retried" : "report.cancelled",
    resourceType: "report",
    resourceId: input.id,
  });
}
export async function downloadReport(actor: ActorContext, id: string) {
  const report = await getOwnedReport(actor, id);
  requirePermission(actor, "evidence:download", { ownerUserId: report.userId });
  if (report.status !== "READY" || !report.evidenceFile)
    throw new NotFoundError("This report is not ready to download.");
  const { body } = await downloadEvidence(actor, report.evidenceFile.id);
  await recordAudit({
    actor,
    action: "report.downloaded",
    resourceType: "report",
    resourceId: report.id,
  });
  return {
    body,
    format: report.format,
    filename: `brokermogger-report-${report.dateFrom.toISOString().slice(0, 10)}-${report.dateTo.toISOString().slice(0, 10)}.${report.format.toLowerCase()}`,
  };
}

const MAX_REPORT_REQUESTS = 25_000;
const OPEN_ACTION_STATUSES = new Set([
  "AWAITING_USER_APPROVAL",
  "MANUAL_REVIEW_REQUIRED",
  "NEEDS_USER_ACTION",
  "BROKER_REQUESTED_VERIFICATION",
]);

function yieldEventLoop(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

function mapReportRow(
  row: NonNullable<Awaited<ReturnType<typeof loadReportPage>>>[number]
): ReportRequestRow {
  return {
    id: row.id,
    brokerName: row.broker.legalName,
    requestType: row.requestType,
    status: row.status,
    legalBasis: row.legalBasisText,
    deadlineAt: row.deadlineOn?.toISOString().slice(0, 10) ?? null,
    deadlineOn: row.deadlineOn?.toISOString().slice(0, 10) ?? null,
    deadlineIsEstimate: row.deadlineIsEstimate,
    deadlineBasis: row.deadlineBasis,
    deadlineNote: row.deadlineNote,
    sentAt: row.sentAt?.toISOString() ?? null,
    contactedAt:
      row.manualSubmissions[0]?.submittedOn.toISOString().slice(0, 10) ??
      row.outboundEmails[0]?.sentAt?.toISOString() ??
      null,
  };
}

function buildReportLimitations(
  totalRequests: number,
  completedRequests: number,
  truncated: boolean
): string[] {
  const limitations = [
    "This report lists what this instance prepared, approved and sent. It is not a measurement of remaining copies of your data.",
    "Brokers can refuse, ignore or keep records they are legally allowed to keep.",
    "Brokermogger is not a law firm and does not guarantee removal.",
    "The range includes requests created on these calendar dates in the recorded account timezone. Statuses are read during generation and may change afterwards.",
    "Brokers contacted counts recorded manual submissions and real provider acceptance. Simulated sends and drafts are excluded; acceptance does not prove delivery.",
    `${completedRequests} of ${totalRequests} listed requests are marked completed.`,
  ];
  if (truncated) {
    limitations.push(
      `This report includes at most ${MAX_REPORT_REQUESTS} requests in the selected date range. Additional matching requests were omitted.`
    );
  }
  return limitations;
}

const REPORT_NEXT_STEPS = [
  "Review requests that still need your approval or a manual channel.",
  "Keep evidence files only as long as you need them.",
  "Do not send identity documents unless a specific request asked for them.",
] as const;

async function streamPdfReport(
  job: ClaimedJob<"GENERATE_REPORT">,
  report: NonNullable<Awaited<ReturnType<typeof beginReportGeneration>>>
): Promise<
  | {
      cancelled: true;
    }
  | {
      cancelled: false;
      body: Buffer;
      summary: { requests: number; brokers: number; openActions: number };
    }
> {
  const doc = new PDFDocument({ margin: 50, size: "A4", compress: true });
  const stream = new PassThrough();
  const chunks: Buffer[] = [];
  let streamError: unknown;
  const done = new Promise<Buffer>((resolve, reject) => {
    const fail = (error: unknown) => {
      streamError = error;
      stream.destroy();
      reject(error);
    };
    doc.on("error", fail);
    stream.on("data", (chunk: Buffer) => chunks.push(chunk));
    stream.on("end", () => resolve(Buffer.concat(chunks)));
    stream.on("error", fail);
  });
  doc.pipe(stream);

  let fontSize = 0;
  const setFontSize = (size: number) => {
    if (fontSize !== size) {
      doc.fontSize(size);
      fontSize = size;
    }
  };

  setFontSize(16);
  doc.text("Brokermogger privacy request report");
  doc.moveDown();
  setFontSize(11);
  doc.text(`Generated: ${new Date().toISOString()}`);
  doc.text(
    `Range: ${report.dateFrom.toISOString().slice(0, 10)} to ${report.dateTo.toISOString().slice(0, 10)} (${report.timeZone})`
  );
  doc.text(`Profile: ${report.profileLabel}`);
  doc.moveDown();
  setFontSize(13);
  doc.text("Requests");

  let requestCount = 0;
  let completedCount = 0;
  let openActionsCount = 0;
  const brokersContacted = new Set<string>();
  let cursor: string | undefined;
  let truncated = false;

  try {
    for (;;) {
      const page = await loadReportPage(job, cursor);
      if (!page) {
        doc.end();
        await done.catch(() => undefined);
        return { cancelled: true };
      }
      if (streamError) throw streamError;

      for (const raw of page) {
        if (requestCount >= MAX_REPORT_REQUESTS) {
          truncated = true;
          break;
        }
        const row = mapReportRow(raw);
        requestCount += 1;
        if (row.status === "COMPLETED") completedCount += 1;
        if (row.contactedAt) brokersContacted.add(row.brokerName);
        if (OPEN_ACTION_STATUSES.has(row.status)) openActionsCount += 1;

        setFontSize(11);
        doc.text(
          `${row.brokerName} — ${row.requestType.toLowerCase().replaceAll("_", " ")} — ${row.status}`
        );
        if (row.legalBasis || row.deadlineOn || row.deadlineNote) {
          setFontSize(9);
          if (row.legalBasis) doc.text(row.legalBasis, { indent: 12 });
          if (row.deadlineOn)
            doc.text(
              `Response target: ${row.deadlineOn}${row.deadlineIsEstimate ? " (estimate)" : " (recorded receipt)"}`,
              { indent: 12 }
            );
          if (row.deadlineNote) doc.text(row.deadlineNote, { indent: 12 });
        }
      }

      if (truncated || page.length < 250) break;
      cursor = page.at(-1)!.id;
      // Yield between pages so worker lease heartbeats stay responsive on large reports.
      await yieldEventLoop();
    }

    doc.moveDown();
    setFontSize(13);
    doc.text("Brokers contacted");
    setFontSize(11);
    doc.text([...brokersContacted].join(", ") || "None");
    doc.moveDown();
    setFontSize(13);
    doc.text("Limitations");
    setFontSize(11);
    for (const line of buildReportLimitations(requestCount, completedCount, truncated)) {
      doc.text(`• ${line}`);
    }
    doc.moveDown();
    setFontSize(13);
    doc.text("Suggested next steps");
    setFontSize(11);
    for (const line of REPORT_NEXT_STEPS) {
      doc.text(`• ${line}`);
    }
    doc.end();
    const body = await done;
    return {
      cancelled: false,
      body,
      summary: {
        requests: requestCount,
        brokers: brokersContacted.size,
        openActions: openActionsCount,
      },
    };
  } catch (error) {
    stream.destroy();
    await done.catch(() => undefined);
    throw error;
  }
}

export async function renderReportForJob(
  job: ClaimedJob<"GENERATE_REPORT">
): Promise<{ message: string }> {
  parseJobPayload("GENERATE_REPORT", job.payload);
  const report = await beginReportGeneration(job);
  if (!report)
    return { message: "This report is complete, cancelled or owned by another worker." };
  let fileId: string | undefined;
  try {
    let body: Buffer;
    let summary: { requests: number; brokers: number; openActions: number };

    if (report.format === "PDF") {
      const rendered = await streamPdfReport(job, report);
      if (rendered.cancelled)
        return { message: "Report generation was cancelled or its lease changed." };
      body = rendered.body;
      summary = rendered.summary;
    } else {
      const requests: ReportRequestRow[] = [];
      let cursor: string | undefined;
      let truncated = false;
      for (;;) {
        const page = await loadReportPage(job, cursor);
        if (!page)
          return { message: "Report generation was cancelled or its lease changed." };
        for (const row of page) {
          if (requests.length >= MAX_REPORT_REQUESTS) {
            truncated = true;
            break;
          }
          requests.push(mapReportRow(row));
        }
        if (truncated || page.length < 250) break;
        cursor = page.at(-1)!.id;
      }
      const payload = buildReportPayload({
        dateFrom: report.dateFrom,
        dateTo: report.dateTo,
        timeZone: report.timeZone,
        profileLabel: report.profileLabel,
        requests,
        truncated,
        requestCountCap: MAX_REPORT_REQUESTS,
      });
      body = reportToJson(payload);
      summary = {
        requests: requests.length,
        brokers: payload.brokersContacted.length,
        openActions: payload.openActions.length,
      };
    }

    const file = await storePrivateFile(systemActor(job.id), {
      userId: report.userId,
      profileId: report.profileId,
      kind: "REPORT",
      filename: `report.${report.format.toLowerCase()}`,
      contentType: report.format === "PDF" ? "application/pdf" : "application/json",
      body,
      deferReady: true,
    });
    fileId = file.id;
    const published = await publishReportFile(job, file.id, summary);
    if (!published)
      return { message: "Report generation was cancelled before publication." };
    await recordAudit({
      actor: systemActor(job.id),
      action: "report.generated",
      resourceType: "report",
      resourceId: report.id,
      targetUserId: report.userId,
    });
    return { message: "Report ready." };
  } catch (error) {
    await failReportGeneration(job);
    throw error;
  } finally {
    // If a commit response was lost, the linked file stays intact. Otherwise a
    // durable purge intent survives storage failure or process interruption.
    if (fileId) {
      const abandoned = await abandonUnpublishedReportFile(fileId);
      if (abandoned) await purgePrivateFile(abandoned).catch(() => undefined);
    }
  }
}
