import { describe, expect, it } from "vitest";

import {
  ConsentChainVerifier,
  consentCanonicalPayloadV1,
  consentCanonicalPayloadV2,
  type VerifiableConsentRow,
} from "@/lib/consent/hash";
import { chainHash, sha256Hex } from "@/lib/security/crypto";

const base = {
  id: "row-1",
  profileId: "profile-1",
  actorUserId: "user-1",
  purpose: "REQUEST_SUBMISSION",
  method: "SELF_ATTESTATION",
  status: "EXPLICIT_CONSENT_OBTAINED",
  statementText: "I allow this request.",
  statementHash: sha256Hex("I allow this request."),
  householdConsentId: null,
  removalRequestId: "request-1",
  evidence: { envelopeHash: "abc123" },
  createdAt: new Date("2026-01-01T00:00:00.000Z"),
};

function v2Row(overrides: Partial<VerifiableConsentRow> = {}): VerifiableConsentRow {
  const row = { ...base, ...overrides };
  return {
    ...row,
    prevHash: overrides.prevHash ?? null,
    hash: chainHash(overrides.prevHash ?? null, consentCanonicalPayloadV2(row)),
  };
}

function v1Row(overrides: Partial<VerifiableConsentRow> = {}): VerifiableConsentRow {
  const row = { ...base, ...overrides };
  return {
    ...row,
    prevHash: overrides.prevHash ?? null,
    hash: chainHash(overrides.prevHash ?? null, consentCanonicalPayloadV1(row)),
  };
}

describe("consent chain verifier", () => {
  it("accepts a chain of v2 records", () => {
    const first = v2Row();
    const second = v2Row({
      id: "row-2",
      prevHash: first.hash,
      createdAt: new Date("2026-01-02T00:00:00.000Z"),
    });
    const verifier = new ConsentChainVerifier();
    expect(verifier.consume([first, second])).toBe(true);
    expect(verifier.checkedCount).toBe(2);
    expect(verifier.problemKind).toBeNull();
  });

  it("accepts historical v1 records and mixed v1/v2 chains", () => {
    const first = v1Row();
    const second = v2Row({ id: "row-2", prevHash: first.hash });
    const verifier = new ConsentChainVerifier();
    expect(verifier.consume([first, second])).toBe(true);
  });

  it("detects a tampered status on a v2 record", () => {
    const row = v2Row();
    const tampered = { ...row, status: "NOT_ALLOWED" };
    const verifier = new ConsentChainVerifier();
    expect(verifier.consume([tampered])).toBe(false);
    expect(verifier.problemKind).toBe("hash_mismatch");
    expect(verifier.problemRowId).toBe(row.id);
  });

  it("detects a tampered actor, method or evidence digest on a v2 record", () => {
    for (const tampered of [
      { ...v2Row(), actorUserId: "user-2" },
      { ...v2Row(), method: "DOUBLE_OPT_IN_EMAIL" },
      { ...v2Row(), evidence: { envelopeHash: "tampered" } },
      { ...v2Row(), removalRequestId: "request-2" },
    ]) {
      const verifier = new ConsentChainVerifier();
      expect(verifier.consume([tampered])).toBe(false);
      expect(verifier.problemKind).toBe("hash_mismatch");
    }
  });

  it("detects a broken link between records", () => {
    const first = v2Row();
    const second = v2Row({ id: "row-2", prevHash: "not-the-first-hash" });
    const verifier = new ConsentChainVerifier();
    expect(verifier.consume([first, second])).toBe(false);
    expect(verifier.problemKind).toBe("broken_link");
  });

  it("detects a genesis row that claims a predecessor", () => {
    const row = v2Row({ prevHash: "phantom" });
    // Recompute so the hash itself is consistent with the claimed predecessor.
    const consistent = {
      ...row,
      hash: chainHash("phantom", consentCanonicalPayloadV2(row)),
    };
    const verifier = new ConsentChainVerifier();
    expect(verifier.consume([consistent])).toBe(false);
    expect(verifier.problemKind).toBe("broken_link");
  });

  it("accepts a retained prefix anchored on the trimmed predecessor", () => {
    // Retention deleted the oldest rows; the first retained row points at the
    // deleted predecessor's hash and must not be flagged as a broken link.
    const trimmedPredecessorHash = "hash-of-deleted-row";
    const first = v2Row({ id: "row-9", prevHash: trimmedPredecessorHash });
    const second = v2Row({ id: "row-10", prevHash: first.hash });
    const verifier = new ConsentChainVerifier(trimmedPredecessorHash);
    expect(verifier.consume([first, second])).toBe(true);
  });

  it("still flags a skipped predecessor that exists as tampering", () => {
    // The predecessor hash exists but the scan starts after it: rows were
    // removed from the middle, which the null anchor exposes as a broken link.
    const first = v2Row({ id: "row-9", prevHash: "existing-predecessor" });
    const verifier = new ConsentChainVerifier(null);
    expect(verifier.consume([first])).toBe(false);
    expect(verifier.problemKind).toBe("broken_link");
  });
});
