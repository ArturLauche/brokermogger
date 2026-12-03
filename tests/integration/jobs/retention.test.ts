import { afterEach, describe, expect, it, vi } from "vitest";
import {
  deleteRequestHistoryForRetention,
  deleteConsentRecordsOlderThan,
} from "@/lib/db/repositories/retention";
import { runRetentionSweep } from "@/lib/jobs/retentionSweep";
import { encryptBytes, sha256Hex } from "@/lib/security/crypto";
import { MemoryStorageAdapter, setStorageForTests } from "@/lib/storage";
import { generateRequests } from "@/lib/requests/lifecycle";
import { workflowFixture } from "../../helpers/workflow";
import { testPrisma, waitForBlockedTransaction } from "../../helpers/db";

afterEach(() => setStorageForTests());

async function pendingFiles(count: number) {
  const storage = new MemoryStorageAdapter();
  setStorageForTests(storage);
  const user = await testPrisma.user.create({
    data: { email: "purge-owner@example.org" },
  });
  const body = Buffer.from("%PDF-1.7 synthetic retained evidence");
  const rows = Array.from({ length: count }, (_, index) => ({
    id: `pending-file-${index}`,
    userId: user.id,
    storageKey: `private/${user.id}/${index}`,
    kind: "OTHER" as const,
    storageBackend: storage.backend,
    contentType: "application/pdf",
    byteSize: body.byteLength,
    checksumSha256: sha256Hex(body),
    encryption: "APPLICATION_AES_GCM" as const,
    storageState: "PURGE_PENDING" as const,
  }));
  await Promise.all(
    rows.map((row) =>
      storage.put({
        key: row.storageKey,
        contentType: "application/octet-stream",
        body: encryptBytes(body, {
          table: "EvidenceFile",
          column: "object",
          recordId: row.id,
        }),
      })
    )
  );
  await testPrisma.evidenceFile.createMany({ data: rows });
  return { rows, storage };
}

describe("resumable retention cleanup", () => {
  it("drains unfinished encrypted object purges across more than one page", async () => {
    const { rows, storage } = await pendingFiles(125);
    const result = await runRetentionSweep({ dryRun: false });
    expect(
      await testPrisma.evidenceFile.count({ where: { storageState: "PURGED" } })
    ).toBe(125);
    expect(result.metadata).toMatchObject({
      evidence: 125,
      unfinishedFilePurgesRemaining: 0,
    });
    expect(
      (await Promise.all(rows.map((row) => storage.exists(row.storageKey)))).some(Boolean)
    ).toBe(false);
  });

  it("includes unfinished purges in a dry run without deleting any object", async () => {
    const { rows, storage } = await pendingFiles(3);
    const result = await runRetentionSweep({ dryRun: true });
    expect(result.metadata).toMatchObject({
      unfinishedFilePurgesRemaining: 3,
      evidence: 0,
    });
    expect(
      await testPrisma.evidenceFile.count({ where: { storageState: "PURGE_PENDING" } })
    ).toBe(3);
    expect(
      (await Promise.all(rows.map((row) => storage.exists(row.storageKey)))).every(
        Boolean
      )
    ).toBe(true);
  });

  it("reports the bounded pass backlog and resumes it promptly instead of claiming cleanup is complete", async () => {
    await pendingFiles(2001);
    const result = await runRetentionSweep({ dryRun: false });
    expect(result.metadata).toMatchObject({
      evidence: 2000,
      unfinishedFilePurgesRemaining: 1,
    });
    expect(result.message).toMatch(/remain queued/);
    expect(result.repeatAfterSeconds).toBe(1);
    const resumed = await runRetentionSweep({ dryRun: false });
    expect(resumed.metadata).toMatchObject({
      evidence: 1,
      unfinishedFilePurgesRemaining: 0,
    });
    expect(resumed.repeatAfterSeconds).toBeUndefined();
    expect(
      await testPrisma.evidenceFile.count({ where: { storageState: "PURGED" } })
    ).toBe(2001);
  }, 120_000);
});

it("purges later consent prefixes when the oldest profile retains protected proof", async () => {
  const cutoff = new Date("2025-01-01");
  const user = await testPrisma.user.create({ data: { email: "consent@example.org" } });
  await testPrisma.userProfile.createMany({
    data: ["a-protected", "b-expired"].map((id) => ({
      id,
      ownerUserId: user.id,
      displayName: "Household member",
      kind: "HOUSEHOLD_ADULT",
      countryCode: "US",
      consentStatus: "PENDING_CONSENT",
    })),
  });
  const fixtures = [
    { id: "in-use", profileId: "a-protected", createdAt: new Date("2024-01-01") },
    { id: "after-in-use", profileId: "a-protected", createdAt: new Date("2024-02-01") },
    { id: "expired", profileId: "b-expired", createdAt: new Date("2024-01-01") },
  ];
  await testPrisma.consentRecord.createMany({
    data: fixtures.map((row) => ({
      ...row,
      actorUserId: user.id,
      purpose: "PROFILE_MANAGEMENT",
      method: "DOUBLE_OPT_IN_EMAIL",
      status: "EXPLICIT_CONSENT_OBTAINED",
      statementText: "Synthetic household consent",
      statementHash: sha256Hex("Synthetic household consent"),
      hash: sha256Hex(row.id),
    })),
  });
  await testPrisma.evidenceFile.create({
    data: {
      userId: user.id,
      profileId: "a-protected",
      kind: "OTHER",
      storageKey: "synthetic-consent-proof",
      storageBackend: "memory",
      contentType: "application/pdf",
      byteSize: 1,
      checksumSha256: sha256Hex("x"),
      identityConsentRecordId: "in-use",
    },
  });
  expect(await deleteConsentRecordsOlderThan(cutoff, 1)).toBe(1);
  expect(
    await testPrisma.consentRecord.findMany({
      select: { id: true },
      orderBy: { id: "asc" },
    })
  ).toEqual([{ id: "after-in-use" }, { id: "in-use" }]);
});

it("retries an ad hoc sweep after storage fails and reports remaining files", async () => {
  const { storage } = await pendingFiles(2);
  const remove = storage.delete.bind(storage);
  const failure = vi.spyOn(storage, "delete").mockImplementation(async (key) => {
    if (key.endsWith("/0")) throw new Error("Synthetic storage outage");
    await remove(key);
  });
  const result = await runRetentionSweep({ dryRun: false });
  expect(result).toMatchObject({
    retryAfterSeconds: 60,
    metadata: { unfinishedFilePurgesRemaining: 1, evidence: 1 },
  });
  expect(result.metadata?.filePurgeFailures).toBeGreaterThan(0);
  expect(
    await testPrisma.auditLog.findFirst({ where: { action: "system.retention_sweep" } })
  ).toMatchObject({
    outcome: "ERROR",
    metadata: {
      filePurgeFailures: result.metadata?.filePurgeFailures,
      unfinishedFilePurgesRemaining: 1,
    },
  });
  failure.mockRestore();
  expect((await runRetentionSweep({ dryRun: false })).metadata).toMatchObject({
    unfinishedFilePurgesRemaining: 0,
    evidence: 1,
  });
});

it("erases history committed by a callback holding the closed request lock", async () => {
  const fixture = await workflowFixture();
  const generated = await generateRequests(fixture.actor, fixture.input);
  const id = generated.requestIds[0]!;
  const closedAt = new Date("2020-01-01");
  await testPrisma.removalRequest.update({
    where: { id },
    data: { status: "CLOSED", closedAt },
  });
  let cleanup: ReturnType<typeof deleteRequestHistoryForRetention> | undefined;
  try {
    await testPrisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT 1 FROM "RemovalRequest" WHERE id = ${id} FOR UPDATE`;
      cleanup = deleteRequestHistoryForRetention([id], new Date("2021-01-01"));
      await waitForBlockedTransaction(tx);
      await tx.removalRequestEvent.create({
        data: {
          removalRequestId: id,
          type: "EMAIL_DELIVERED",
          actorType: "SYSTEM",
          hash: "late-delivery-fixture",
        },
      });
    });
    expect(await cleanup).toMatchObject({ requests: 1 });
    expect(
      await testPrisma.removalRequestEvent.count({ where: { removalRequestId: id } })
    ).toBe(0);
  } finally {
    await cleanup;
  }
});
