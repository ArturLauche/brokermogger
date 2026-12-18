import { describe, expect, it } from "vitest";

import { appendConsentRecord } from "@/lib/db/repositories/consent";
import { scanConsentChains } from "@/lib/db/repositories/consentVerification";
import { consentCanonicalPayloadV1, consentCanonicalPayloadV2 } from "@/lib/consent/hash";
import { chainHash, sha256Hex } from "@/lib/security/crypto";
import { testPrisma } from "../../helpers/db";
import { workflowProfileFixture } from "../../helpers/workflow";

describe("consent record hash chain", () => {
  it("writes v2 records that bind the sending-relevant fields and verify end to end", async () => {
    const fixture = await workflowProfileFixture();
    const input = {
      profileId: fixture.profile.id,
      actorUserId: fixture.user.id,
      purpose: "REQUEST_SUBMISSION" as const,
      method: "SELF_ATTESTATION" as const,
      status: "EXPLICIT_CONSENT_OBTAINED" as const,
      statementText: "I allow this erasure request.",
      evidence: { envelopeHash: "synthetic-digest" },
    };
    const first = await appendConsentRecord(input);
    const second = await appendConsentRecord({
      ...input,
      statementText: "I allow this follow-up too.",
    });

    // The stored hash matches an independently recomputed v2 payload and links
    // to its predecessor.
    const storedFirst = await testPrisma.consentRecord.findUniqueOrThrow({
      where: { id: first.id },
    });
    expect(storedFirst.statementHash).toBe(sha256Hex(input.statementText));
    const stored = await testPrisma.consentRecord.findUniqueOrThrow({
      where: { id: second.id },
    });
    expect(stored.prevHash).toBe(first.hash);
    expect(stored.statementHash).toBe(sha256Hex("I allow this follow-up too."));
    expect(stored.hash).toBe(
      chainHash(
        first.hash,
        consentCanonicalPayloadV2({
          profileId: stored.profileId,
          actorUserId: stored.actorUserId,
          purpose: stored.purpose,
          method: stored.method,
          status: stored.status,
          statementText: stored.statementText,
          statementHash: stored.statementHash,
          householdConsentId: stored.householdConsentId,
          removalRequestId: stored.removalRequestId,
          evidence: stored.evidence,
          createdAt: stored.createdAt,
        })
      )
    );
    expect(stored.statementHash).toBe(sha256Hex("I allow this follow-up too."));

    const scan = await scanConsentChains();
    expect(scan.isValid).toBe(true);
    expect(scan.checkedCount).toBeGreaterThanOrEqual(2);
  });

  it("keeps historical v1 records verifiable next to v2 records", async () => {
    const fixture = await workflowProfileFixture();
    // Onboarding already appended a (v2) record for this profile; clear it
    // through the retention escape hatch so the legacy row can be the genesis,
    // simulating an instance upgraded from the v1 formula.
    await testPrisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(
        `SELECT set_config('brokermogger.allow_append_only_delete', 'on', true)`
      );
      await tx.consentRecord.deleteMany({ where: { profileId: fixture.profile.id } });
    });
    const createdAt = new Date("2025-06-01T00:00:00.000Z");
    const legacyPayload = {
      profileId: fixture.profile.id,
      actorUserId: fixture.user.id,
      purpose: "REQUEST_SUBMISSION" as const,
      method: "SELF_ATTESTATION" as const,
      status: "EXPLICIT_CONSENT_OBTAINED" as const,
      statementText: "Legacy statement.",
      statementHash: sha256Hex("Legacy statement."),
      householdConsentId: null,
      removalRequestId: null,
      evidence: {},
      createdAt,
    };
    await testPrisma.consentRecord.create({
      data: {
        ...legacyPayload,
        evidence: {},
        hash: chainHash(null, consentCanonicalPayloadV1(legacyPayload)),
        prevHash: null,
        grantedAt: createdAt,
      },
    });
    // A v2 record appended after the legacy row links to it and still verifies.
    await appendConsentRecord({
      profileId: fixture.profile.id,
      actorUserId: fixture.user.id,
      purpose: "REQUEST_SUBMISSION",
      method: "SELF_ATTESTATION",
      status: "EXPLICIT_CONSENT_OBTAINED",
      statementText: "New statement.",
    });

    const scan = await scanConsentChains();
    expect(scan.isValid).toBe(true);
  });

  it("detects a tampered consent status end to end", async () => {
    const fixture = await workflowProfileFixture();
    const record = await appendConsentRecord({
      profileId: fixture.profile.id,
      actorUserId: fixture.user.id,
      purpose: "REQUEST_SUBMISSION",
      method: "SELF_ATTESTATION",
      status: "EXPLICIT_CONSENT_OBTAINED",
      statementText: "Tamper detection statement.",
    });
    expect((await scanConsentChains()).isValid).toBe(true);

    // Simulate database-level tampering the append-only trigger normally
    // prevents, the same way the audit chain tests simulate corruption.
    await testPrisma.$executeRawUnsafe(
      'ALTER TABLE "ConsentRecord" DISABLE TRIGGER consent_record_append_only'
    );
    try {
      await testPrisma.$executeRaw`
        UPDATE "ConsentRecord" SET status = 'NOT_ALLOWED' WHERE id = ${record.id}
      `;
    } finally {
      await testPrisma.$executeRawUnsafe(
        'ALTER TABLE "ConsentRecord" ENABLE TRIGGER consent_record_append_only'
      );
    }

    const scan = await scanConsentChains();
    expect(scan.isValid).toBe(false);
    expect(scan.problemKind).toBe("hash_mismatch");
    expect(scan.problemRowId).toBe(record.id);
    expect(scan.problemProfileId).toBe(fixture.profile.id);
  });
});
