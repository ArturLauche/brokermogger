import { randomUUID } from "node:crypto";
import type { BrokerResponseClassification, JobType } from "@prisma/client";
import { claimDueJobs, markJobCompleted } from "@/lib/db/repositories/jobs";
import { getOwnedRequest } from "@/lib/db/repositories/requests";
import { createJobHandlers } from "@/lib/jobs/handlers";
import type { ClaimedJob } from "@/lib/jobs/types";
import { approveRequest, generateRequests } from "@/lib/requests/lifecycle";
import { recordManualSubmission } from "@/lib/requests/manual";
import { recordResponse, confirmResponse } from "@/lib/responses/service";
import { testPrisma as db } from "./db";
import { workflowFixture } from "./workflow";

export async function takeJob<T extends JobType>(type: T) {
  const jobs = await claimDueJobs("synthetic-worker", 10);
  const job = jobs.find((candidate) => candidate.type === type);
  if (!job) throw Error(`No due ${type} job`);
  return job as ClaimedJob<T>;
}

export async function submittedRequest(
  channel: "EMAIL" | "POSTAL" = "POSTAL",
  requestType: "ACCESS" | "DELETION" = "ACCESS"
) {
  const f = await workflowFixture();
  if (channel === "POSTAL")
    await db.brokerContactMethod.updateMany({
      where: { brokerId: f.brokers[0]!.id },
      data: { type: channel, value: "Example fixture, 00000 Example Town" },
    });
  const {
    requestIds: [requestId],
  } = await generateRequests(f.actor, { ...f.input, requestType });
  const id = requestId!;
  const current = () => getOwnedRequest(f.actor, id);
  const today = new Date().toISOString().slice(0, 10);
  async function approve() {
    const draft = await current();
    await approveRequest(f.actor, {
      requestId: id,
      envelopeHash: draft.snapshots[0]!.envelopeHash!,
      confirmationAccepted: true,
    });
  }
  async function submit() {
    const request = await current();
    if (channel === "EMAIL") {
      const job = await takeJob("SEND_REQUEST");
      await createJobHandlers().SEND_REQUEST!(job);
      await markJobCompleted(job, { message: "Mock only" }, 1);
    } else {
      await recordManualSubmission(f.actor, {
        requestId: id,
        snapshotId: request.currentSnapshotId,
        submittedOn: today,
        receivedOn: null,
        evidenceFileId: null,
        confirmationAccepted: true,
      });
    }
  }
  const reply = async (
    classification: BrokerResponseClassification,
    applyToRequest = false
  ) => {
    const { id: responseId } = await recordResponse(f.actor, {
      requestId: id,
      submissionKey: randomUUID(),
      receivedOn: today,
      channel: "EMAIL",
      fromAddress: "privacy@example.org",
      subject: "Reply to your request",
      body: "Synthetic private reply for the account holder.",
      evidenceFileId: null,
    });
    await confirmResponse(f.actor, {
      responseId,
      expectedRevision: 0,
      expectedRequestStatus: (await current()).status,
      classification,
      applyToRequest,
      confirmationAccepted: true,
    });
    return responseId;
  };
  await approve();
  await submit();
  return { ...f, id, current, approve, submit, today, reply };
}
