import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import PDFDocument from "pdfkit";
import type { ClaimedJob } from "@/lib/jobs/types";

const mocks = vi.hoisted(() => ({
  beginReportGeneration: vi.fn(),
  loadReportPage: vi.fn(),
  publishReportFile: vi.fn(),
  failReportGeneration: vi.fn(),
  abandonUnpublishedReportFile: vi.fn(),
  storePrivateFile: vi.fn(),
  purgePrivateFile: vi.fn(),
  recordAudit: vi.fn(),
}));

vi.mock("@/lib/db/repositories/reportGeneration", () => ({
  beginReportGeneration: mocks.beginReportGeneration,
  loadReportPage: mocks.loadReportPage,
  publishReportFile: mocks.publishReportFile,
  failReportGeneration: mocks.failReportGeneration,
  abandonUnpublishedReportFile: mocks.abandonUnpublishedReportFile,
}));

vi.mock("@/lib/storage/privateFiles", () => ({
  storePrivateFile: mocks.storePrivateFile,
  purgePrivateFile: mocks.purgePrivateFile,
}));

vi.mock("@/lib/audit/service", () => ({
  recordAudit: mocks.recordAudit,
}));

const { renderReportForJob } = await import("@/lib/reports/service");

function makeJob(): ClaimedJob<"GENERATE_REPORT"> {
  return {
    id: "job_report_1",
    leaseToken: "lease_1",
    type: "GENERATE_REPORT",
    payload: { reportId: "rep_1" },
    attemptCount: 1,
    maxAttempts: 5,
    idempotencyKey: "report:rep_1",
    relatedUserId: "user_1",
    relatedRequestId: null,
  };
}

function makeRow(index: number) {
  return {
    id: `req_${String(index).padStart(4, "0")}`,
    requestType: "DELETION",
    status: index % 2 === 0 ? "COMPLETED" : "AWAITING_USER_APPROVAL",
    legalBasisText: "CCPA",
    deadlineAt: new Date("2026-12-31T00:00:00Z"),
    deadlineOn: new Date("2026-12-31T00:00:00Z"),
    deadlineIsEstimate: false,
    deadlineBasis: "RECORDED_RECEIPT",
    deadlineNote: "Recorded receipt date.",
    sentAt: new Date("2026-11-15T00:00:00Z"),
    createdAt: new Date("2026-11-15T00:00:00Z"),
    broker: { legalName: index % 2 === 0 ? "Broker A" : "Broker B" },
    manualSubmissions:
      index % 2 === 0 ? [{ submittedOn: new Date("2026-11-15T00:00:00Z") }] : [],
    outboundEmails: [],
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.beginReportGeneration.mockResolvedValue({
    id: "rep_1",
    userId: "user_1",
    profileId: null,
    profileLabel: "All profiles",
    format: "PDF",
    dateFrom: new Date("2026-01-01T00:00:00Z"),
    dateTo: new Date("2026-12-31T00:00:00Z"),
    timeZone: "UTC",
  });
  mocks.storePrivateFile.mockResolvedValue({ id: "file_1" });
  mocks.publishReportFile.mockResolvedValue(true);
  mocks.abandonUnpublishedReportFile.mockResolvedValue(null);
  mocks.recordAudit.mockResolvedValue(undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("PDF report streaming", () => {
  it("counts the same unresolved statuses as the JSON report", async () => {
    const statuses = [
      "REJECTED",
      "ESCALATION_RECOMMENDED",
      "PARTIALLY_COMPLETED",
      "SENT",
      "CLOSED",
    ];
    mocks.loadReportPage.mockResolvedValueOnce(
      statuses.map((status, index) => ({ ...makeRow(index), status }))
    );
    await renderReportForJob(makeJob());
    expect(mocks.publishReportFile).toHaveBeenCalledWith(
      expect.anything(),
      "file_1",
      expect.objectContaining({ openActions: 3 })
    );
  });

  it("fails and stores nothing when the next database page rejects", async () => {
    const job = makeJob();
    const error = new Error("Report page could not be loaded");
    const page = Array.from({ length: 250 }, (_, i) => makeRow(i));
    mocks.loadReportPage.mockResolvedValueOnce(page).mockRejectedValueOnce(error);

    await expect(renderReportForJob(job)).rejects.toBe(error);
    expect(mocks.failReportGeneration).toHaveBeenCalledWith(job);
    expect(mocks.storePrivateFile).not.toHaveBeenCalled();
    expect(mocks.publishReportFile).not.toHaveBeenCalled();
  });

  it("observes a PDF stream error while waiting for a database page", async () => {
    const job = makeJob();
    const error = new Error("PDF stream failed");
    const page = Promise.withResolvers<ReturnType<typeof makeRow>[]>();
    const pageRequested = Promise.withResolvers<void>();
    const document = Promise.withResolvers<PDFKit.PDFDocument>();
    vi.spyOn(PDFDocument.prototype, "text").mockImplementationOnce(function (
      this: PDFKit.PDFDocument
    ) {
      document.resolve(this);
      return this;
    });
    mocks.loadReportPage.mockImplementationOnce(() => {
      pageRequested.resolve();
      return page.promise;
    });

    const rendering = renderReportForJob(job);
    const rejected = expect(rendering).rejects.toBe(error);
    await pageRequested.promise;
    const doc = await document.promise;
    const closed = new Promise<void>((resolve) => doc.once("close", resolve));
    doc.destroy(error);
    await closed;
    const readRow = vi.fn(() => "req_0000");
    page.resolve([
      {
        ...makeRow(0),
        get id() {
          return readRow();
        },
      },
    ]);

    await rejected;
    expect(readRow).not.toHaveBeenCalled();
    expect(mocks.failReportGeneration).toHaveBeenCalledWith(job);
    expect(mocks.storePrivateFile).not.toHaveBeenCalled();
    expect(mocks.publishReportFile).not.toHaveBeenCalled();
  });

  it("streams multi-page PDF reports, yields between pages, and publishes accurate counts", async () => {
    const page1 = Array.from({ length: 250 }, (_, i) => makeRow(i));
    const page2 = Array.from({ length: 10 }, (_, i) => makeRow(250 + i));
    let timerFired = false;

    mocks.loadReportPage
      .mockImplementationOnce(async () => {
        setImmediate(() => {
          timerFired = true;
        });
        return page1;
      })
      .mockResolvedValueOnce(page2);

    const result = await renderReportForJob(makeJob());

    expect(result.message).toBe("Report ready.");
    expect(timerFired).toBe(true);
    expect(mocks.storePrivateFile).toHaveBeenCalledTimes(1);
    const storedBody = mocks.storePrivateFile.mock.calls[0]![1].body as Buffer;
    expect(storedBody.subarray(0, 5).toString("utf8")).toBe("%PDF-");
    expect(mocks.publishReportFile).toHaveBeenCalledWith(expect.anything(), "file_1", {
      requests: 260,
      brokers: 1,
      openActions: 130,
    });
  });

  it("aborts cleanly without storing a file when cancelled mid-stream", async () => {
    const page1 = Array.from({ length: 250 }, (_, i) => makeRow(i));
    mocks.loadReportPage.mockResolvedValueOnce(page1).mockResolvedValueOnce(null);

    const result = await renderReportForJob(makeJob());

    expect(result.message).toMatch(/cancelled|lease/i);
    expect(mocks.storePrivateFile).not.toHaveBeenCalled();
    expect(mocks.publishReportFile).not.toHaveBeenCalled();
  });
});
