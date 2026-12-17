import { JobStatus } from "@prisma/client";
import { z } from "zod";
import { entityIdSchema } from "@/lib/validation/ids";

export const RETRYABLE_STATUSES: readonly JobStatus[] = ["FAILED", "RETRYABLE"];
export const CANCELLABLE_STATUSES: readonly JobStatus[] = [
  "PENDING",
  "RETRYABLE",
  "RUNNING",
];

const instant = z.iso.datetime().transform((value) => new Date(value));

/** A queue action applies to the occurrence and attempt visible at review. */
export const jobActionSchema = z.object({
  jobId: entityIdSchema,
  status: z.enum(JobStatus),
  runAt: instant,
  updatedAt: instant,
  lockedAt: instant.or(z.literal("").transform(() => null)),
  attemptCount: z
    .string()
    .regex(/^\d{1,10}$/)
    .transform(Number),
});

export type JobReview = Omit<z.output<typeof jobActionSchema>, "jobId">;

export function reviewedJobFields(job: JobReview & { id: string }) {
  return {
    jobId: job.id,
    status: job.status,
    runAt: job.runAt.toISOString(),
    updatedAt: job.updatedAt.toISOString(),
    lockedAt: job.lockedAt?.toISOString() ?? "",
    attemptCount: String(job.attemptCount),
  } satisfies z.input<typeof jobActionSchema>;
}
