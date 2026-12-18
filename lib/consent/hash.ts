/**
 * Consent record hash chain payloads and verification.
 *
 * Records written before the v2 payload bind only {profileId, purpose,
 * statement, createdAt}. v2 additionally binds the fields that gate outbound
 * sending — the acting account, method, status, household/request links and an
 * evidence digest — so flipping any of them breaks the chain. The verifier
 * accepts either formula per row, which keeps historical chains verifiable
 * while every new record carries the stronger binding.
 */
import { canonicalJson, chainHash, sha256Hex } from "@/lib/security/crypto";

export interface ConsentChainFields {
  profileId: string;
  actorUserId: string;
  purpose: string;
  method: string;
  status: string;
  statementText: string;
  statementHash: string;
  householdConsentId: string | null;
  removalRequestId: string | null;
  evidence: unknown;
  createdAt: Date;
}

/** v1: the historical formula, kept so existing rows remain verifiable. */
export function consentCanonicalPayloadV1(
  fields: Pick<
    ConsentChainFields,
    "profileId" | "purpose" | "statementText" | "createdAt"
  >
): string {
  return canonicalJson({
    profileId: fields.profileId,
    purpose: fields.purpose,
    statement: fields.statementText,
    createdAt: fields.createdAt,
  });
}

/** v2: binds every field that authorizes or describes the consent decision. */
export function consentCanonicalPayloadV2(fields: ConsentChainFields): string {
  return canonicalJson({
    v: 2,
    profileId: fields.profileId,
    actorUserId: fields.actorUserId,
    purpose: fields.purpose,
    method: fields.method,
    status: fields.status,
    statement: fields.statementText,
    statementHash: fields.statementHash,
    householdConsentId: fields.householdConsentId,
    removalRequestId: fields.removalRequestId,
    evidenceHash: sha256Hex(canonicalJson(fields.evidence ?? {})),
    createdAt: fields.createdAt,
  });
}

export interface VerifiableConsentRow extends ConsentChainFields {
  id: string;
  prevHash: string | null;
  hash: string;
}

export type ConsentChainProblemKind = "hash_mismatch" | "broken_link";

/**
 * Walks one profile's chain in write order. The anchor is the expected
 * predecessor hash of the first scanned row: null for a complete chain, or the
 * hash of a retention-trimmed predecessor so a retained prefix boundary is
 * never mistaken for a broken link. A predecessor that still exists but was
 * skipped means rows were removed from the middle — tampering — and stays a
 * broken link.
 */
export class ConsentChainVerifier {
  checkedCount = 0;
  problemRowId: string | null = null;
  problemKind: ConsentChainProblemKind | null = null;
  private previousHash: string | null;

  constructor(anchorHash: string | null = null) {
    this.previousHash = anchorHash;
  }

  consume(rows: readonly VerifiableConsentRow[]): boolean {
    if (this.problemKind) return false;
    for (const row of rows) {
      this.checkedCount += 1;
      if (row.prevHash !== this.previousHash) {
        this.problemRowId = row.id;
        this.problemKind = "broken_link";
        return false;
      }
      const v2 = chainHash(this.previousHash, consentCanonicalPayloadV2(row));
      const v1 = chainHash(this.previousHash, consentCanonicalPayloadV1(row));
      if (row.hash !== v2 && row.hash !== v1) {
        this.problemRowId = row.id;
        this.problemKind = "hash_mismatch";
        return false;
      }
      this.previousHash = row.hash;
    }
    return true;
  }
}
