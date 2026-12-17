import type { BrokerResponse, RemovalRequest } from "@prisma/client";
import { z } from "zod";
import { dateInTimeZone, formatIsoDate } from "@/lib/format/datetime";
import { entityIdSchema } from "@/lib/validation/ids";

export const findingOutcome = z.enum(["HOLDS_DATA", "NO_RECORD", "UNCONFIRMED"]);
export type FindingOutcome = z.infer<typeof findingOutcome>;
export const FINDING_LABELS: Record<FindingOutcome, string> = {
  HOLDS_DATA: "Broker confirmed it holds data",
  NO_RECORD: "Broker reported no record",
  UNCONFIRMED: "Possible, not confirmed",
};

export const findingSchema = z
  .object({
    requestId: entityIdSchema,
    responseId: entityIdSchema,
    expectedReviewRevision: z.coerce.number().int().positive(),
    expectedFindingRevision: z.coerce.number().int().nonnegative(),
    outcome: findingOutcome,
    confirmationAccepted: z.literal(true, {
      error: "Confirm that you checked this reply before saving.",
    }),
  })
  .strict();

/** The review revision still fences every edit. Only a change of meaning retires a finding. */
export function findingIsCurrent(
  response: Pick<
    BrokerResponse,
    "classificationRevision" | "classificationSinceRevision"
  >,
  finding: { reviewRevision: number }
) {
  return (
    finding.reviewRevision >=
      (response.classificationSinceRevision ?? response.classificationRevision) &&
    finding.reviewRevision <= response.classificationRevision
  );
}

export type FindingSource = Pick<
  BrokerResponse,
  | "brokerId"
  | "userId"
  | "confirmedAt"
  | "confirmedById"
  | "classification"
  | "receivedOn"
  | "receivedOnTimezone"
  | "receivedAt"
>;
export type SubmittedRequest = Pick<
  RemovalRequest,
  "brokerId" | "requestType" | "deadlineBasis" | "sentAt"
> & {
  broker: { isDemoData: boolean };
  user: { timezone: string };
};

/** A user must explicitly attest to the answer, even after confirming the classification. */
export function findingBlocker(
  request: SubmittedRequest,
  response: FindingSource,
  hasSource: boolean,
  manualSubmissionDay: Date | null
) {
  if (request.requestType !== "ACCESS" || request.brokerId !== response.brokerId)
    return "A finding needs a reply from the broker on this access request.";
  if (request.broker.isDemoData || request.deadlineBasis === "SIMULATED_DISPATCH")
    return "Practice requests and simulated deliveries cannot establish a finding.";
  if (!request.sentAt) return "Record submission before recording a finding.";
  // A postal or portal day has no time of day. A dispatch stays an exact
  // instant even after its provider log has expired or a later draft changes route.
  // A receipt correction can change the deadline timezone. It cannot change
  // the calendar used to enter this reply. Legacy dates have no saved zone.
  const day = (date: Date) =>
    dateInTimeZone(date, response.receivedOnTimezone ?? request.user.timezone);
  const sentOn = manualSubmissionDay
    ? formatIsoDate(manualSubmissionDay)
    : day(request.sentAt);
  const receivedOn = response.receivedOn
    ? formatIsoDate(response.receivedOn)
    : day(response.receivedAt);
  if (
    !manualSubmissionDay && !response.receivedOn
      ? response.receivedAt < request.sentAt
      : receivedOn < sentOn
  )
    return "This reply predates the request. Record a reply received after submission.";
  if (!hasSource)
    return "A full reply or available evidence file is required. A preview is insufficient.";
  if (!response.confirmedAt || response.confirmedById !== response.userId)
    return "Review and confirm this reply first. That step alone never records a finding.";
  if (
    response.classification !== "CONFIRMED_COMPLETED" &&
    response.classification !== "PARTIALLY_COMPLETED"
  )
    return "This classification does not establish a finding. You need a clear answer to the access request, including an explicit no-record reply.";
  return null;
}
