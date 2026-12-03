import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ClaimedJob } from "@/lib/jobs/types";

const mocks = vi.hoisted(() => ({
  getSetting: vi.fn(),
  listUnfinishedFilePurges: vi.fn(),
  listRetentionDueEvidence: vi.fn(),
  purgePrivateFile: vi.fn(),
}));

vi.mock("@/lib/config/runtimeSettings", () => ({
  getSetting: mocks.getSetting,
}));

vi.mock("@/lib/db/repositories/evidence", () => ({
  listUnfinishedFilePurges: mocks.listUnfinishedFilePurges,
  listRetentionDueEvidence: mocks.listRetentionDueEvidence,
  listExpiredTemporaryEvidence: vi.fn(),
}));

vi.mock("@/lib/storage/privateFiles", () => ({
  purgePrivateFile: mocks.purgePrivateFile,
}));

const { createJobHandlers } = await import("@/lib/jobs/handlers");

function makeJob(
  overrides: Partial<ClaimedJob<"PURGE_EVIDENCE">> = {}
): ClaimedJob<"PURGE_EVIDENCE"> {
  return {
    id: "job-1",
    leaseToken: "lease-1",
    type: "PURGE_EVIDENCE",
    payload: {},
    attemptCount: 1,
    maxAttempts: 5,
    idempotencyKey: "recurring:PURGE_EVIDENCE",
    relatedUserId: null,
    relatedRequestId: null,
    ...overrides,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getSetting.mockResolvedValue(12);
  mocks.listUnfinishedFilePurges.mockResolvedValue([]);
  mocks.listRetentionDueEvidence.mockResolvedValue([]);
  mocks.purgePrivateFile.mockResolvedValue(undefined);
});

describe("PURGE_EVIDENCE job handler", () => {
  it("never runs instance-wide retention deletion for unfinishedOnly or user-scoped jobs", async () => {
    const handlers = createJobHandlers();
    const unfinished = { id: "file-pending" };
    mocks.listUnfinishedFilePurges.mockResolvedValue([unfinished]);

    await handlers.PURGE_EVIDENCE!(
      makeJob({
        payload: { unfinishedOnly: true },
        idempotencyKey: "export-purge:exp-1",
        relatedUserId: "user-1",
      })
    );
    expect(mocks.listUnfinishedFilePurges).toHaveBeenCalledWith(100, "user-1");
    expect(mocks.listRetentionDueEvidence).not.toHaveBeenCalled();
    expect(mocks.purgePrivateFile).toHaveBeenCalledTimes(1);
    expect(mocks.purgePrivateFile).toHaveBeenCalledWith(unfinished);

    vi.clearAllMocks();
    mocks.listUnfinishedFilePurges.mockResolvedValue([unfinished]);

    // Legacy user-scoped jobs already persisted with olderThanIso = now must also skip retention.
    await handlers.PURGE_EVIDENCE!(
      makeJob({
        payload: { olderThanIso: new Date().toISOString() },
        idempotencyKey: "erasure-files:1",
        relatedUserId: "user-1",
      })
    );
    expect(mocks.listUnfinishedFilePurges).toHaveBeenCalledWith(100, "user-1");
    expect(mocks.listRetentionDueEvidence).not.toHaveBeenCalled();
    expect(mocks.purgePrivateFile).toHaveBeenCalledTimes(1);
  });

  it("heals legacy epoch-0 recurring payloads and clamps newer cutoffs to retentionEvidenceMonths", async () => {
    const handlers = createJobHandlers();
    const before = Date.now();

    await handlers.PURGE_EVIDENCE!(
      makeJob({
        payload: { olderThanIso: new Date(0).toISOString() },
        idempotencyKey: "recurring:PURGE_EVIDENCE",
      })
    );
    expect(mocks.listRetentionDueEvidence).toHaveBeenCalledTimes(1);
    const healedCutoff = mocks.listRetentionDueEvidence.mock.calls[0]![0] as Date;
    expect(healedCutoff.getTime()).toBeGreaterThan(Date.parse("2020-01-01T00:00:00Z"));
    expect(healedCutoff.getTime()).toBeLessThan(before);

    mocks.listRetentionDueEvidence.mockClear();

    await handlers.PURGE_EVIDENCE!(
      makeJob({
        payload: { olderThanIso: new Date(before + 60_000).toISOString() },
        idempotencyKey: "recurring:PURGE_EVIDENCE",
      })
    );
    const clampedCutoff = mocks.listRetentionDueEvidence.mock.calls[0]![0] as Date;
    expect(clampedCutoff.getTime()).toBeLessThan(before - 30 * 24 * 60 * 60 * 1000);
  });

  it("deduplicates overlapping files returned by unfinished and retention queries", async () => {
    const handlers = createJobHandlers();
    const shared = { id: "file-shared" };
    const extra = { id: "file-retention" };
    mocks.listUnfinishedFilePurges.mockResolvedValue([shared]);
    mocks.listRetentionDueEvidence.mockResolvedValue([shared, extra]);

    const result = await handlers.PURGE_EVIDENCE!(makeJob());
    expect(mocks.purgePrivateFile).toHaveBeenCalledTimes(2);
    expect(result.message).toBe("Purged 2 evidence files.");
  });
});
