import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { listOwnedRequests } from "@/lib/db/repositories/requests";
import {
  listOwnedEvidence,
  getOwnedEvidenceForDownload,
} from "@/lib/db/repositories/evidence";
import { listRequestEvidenceChoices } from "@/lib/db/repositories/requestEvidence";
import { loadAccountExportPage } from "@/lib/db/repositories/accountExportData";
import { recordResponse, confirmResponse } from "@/lib/responses/service";
import { testPrisma as db } from "../../helpers/db";
import { submittedRequest } from "../../helpers/submitted";
import { workflowProfileFixture } from "../../helpers/workflow";

async function fileFor(
  userId: string,
  profileId: string | null,
  removalRequestId: string | null
) {
  return db.evidenceFile.create({
    data: {
      userId,
      profileId,
      removalRequestId,
      kind: "OTHER",
      storageKey: randomUUID(),
      storageBackend: "memory",
      contentType: "application/pdf",
      byteSize: 100,
      checksumSha256: "a".repeat(64),
      filenameMasked: "s•••••.pdf",
    },
  });
}

it("finds the reference printed on the letter inside the selected owner and profile", async () => {
  const f = await submittedRequest();
  const other = await workflowProfileFixture();
  const search = (await f.current()).externalReference!.toLowerCase();
  expect(search).toMatch(/^bm-/);
  expect((await listOwnedRequests(other.actor, other.profile.id, { search })).total).toBe(
    0
  );
  expect((await listOwnedRequests(f.actor, other.profile.id, { search })).total).toBe(0);
  expect(
    (await listOwnedRequests(f.actor, f.profile.id, { search })).items.map((r) => r.id)
  ).toEqual([f.id]);
});

it("does not show a different owner's request via an inconsistent imported file", async () => {
  const f = await submittedRequest();
  const other = await workflowProfileFixture();
  const file = await fileFor(other.user.id, other.profile.id, f.id);
  const list = await listOwnedEvidence(other.actor, other.profile.id);
  expect.soft(list.total).toBe(0);
  expect.soft(list.items.some((row) => row.removalRequest?.id === f.id)).toBe(false);
  const exported = await loadAccountExportPage(other.actor, {
    userId: other.user.id,
    mode: "MASKED",
    section: "evidenceFiles",
    cutoff: new Date(),
  });
  expect
    .soft(exported)
    .not.toContainEqual(expect.objectContaining({ removalRequestId: f.id }));
  await expect(getOwnedEvidenceForDownload(other.actor, file.id)).rejects.toMatchObject({
    code: "NOT_FOUND",
  });
});

it("hides a foreign profile on an owned file and preserves legacy files attached by request alone", async () => {
  const f = await submittedRequest();
  const other = await workflowProfileFixture();
  const legacy = await fileFor(f.user.id, null, f.id);
  const invalid = await fileFor(f.user.id, other.profile.id, f.id);
  const choices = await listRequestEvidenceChoices(f.actor, f.id);
  expect.soft(choices.items.map((f) => f.id)).toEqual([legacy.id]);
  expect((await getOwnedEvidenceForDownload(f.actor, legacy.id)).id).toBe(legacy.id);
  await expect(getOwnedEvidenceForDownload(f.actor, invalid.id)).rejects.toMatchObject({
    code: "NOT_FOUND",
  });
});

it("does not use a file that has lost its request link to change a request outcome", async () => {
  const f = await submittedRequest();
  const file = await fileFor(f.user.id, f.profile.id, f.id);
  const reply = await recordResponse(f.actor, {
    requestId: f.id,
    submissionKey: randomUUID(),
    receivedOn: f.today,
    channel: "POSTAL",
    subject: "Synthetic reply",
    body: "",
    fromAddress: "",
    evidenceFileId: file.id,
  });
  const input = {
    responseId: reply.id,
    expectedRevision: 0,
    expectedRequestStatus: (await f.current()).status,
    classification: "CONFIRMED_COMPLETED",
    applyToRequest: true,
    confirmationAccepted: true,
  };
  await db.evidenceFile.update({
    where: { id: file.id },
    data: { removalRequestId: null },
  });
  await expect(confirmResponse(f.actor, input)).rejects.toMatchObject({
    code: "CONFLICT",
  });
  expect((await f.current()).status).toBe(input.expectedRequestStatus);
  await db.evidenceFile.update({
    where: { id: file.id },
    data: { removalRequestId: f.id },
  });
  await confirmResponse(f.actor, input);
  expect((await f.current()).status).toBe("COMPLETED");
});

it("keeps a reply in the export without following an imported attachment into another account", async () => {
  const f = await submittedRequest();
  const other = await workflowProfileFixture();
  const file = await fileFor(other.user.id, other.profile.id, null);
  const reply = await db.brokerResponse.create({
    data: {
      userId: f.user.id,
      removalRequestId: f.id,
      brokerId: f.brokers[0]!.id,
      receivedAt: new Date(),
      evidenceFileId: file.id,
    },
  });
  const exported = await loadAccountExportPage(f.actor, {
    userId: f.user.id,
    mode: "MASKED",
    section: "responses",
    cutoff: new Date(),
  });
  expect(exported).toContainEqual(
    expect.objectContaining({ id: reply.id, evidenceFileId: null })
  );
});
