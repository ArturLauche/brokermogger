import type {
  AccountExportStatus,
  JobStatus,
  ReportStatus,
  StorageObjectState,
} from "@prisma/client";
import { StatusLabel, type StatusTone } from "./status-badge";

type GeneratedFile = {
  status: AccountExportStatus | ReportStatus;
  job: { status: JobStatus } | null;
  evidenceFile: {
    storageState: StorageObjectState;
    deletedAt: Date | null;
    expiresAt?: Date | null;
  } | null;
  // Account copies have a separate, mandatory download window.
  expiresAt?: Date | null;
};

/** A completed job can outlive its file or its download window. */
export function generatedFileStatus(row: GeneratedFile, now: Date) {
  const available =
    row.status === "READY" &&
    row.evidenceFile?.storageState === "READY" &&
    !row.evidenceFile.deletedAt &&
    (!row.evidenceFile.expiresAt || row.evidenceFile.expiresAt > now) &&
    (!("expiresAt" in row) || Boolean(row.expiresAt && row.expiresAt > now));
  const working =
    row.status !== "READY" &&
    Boolean(row.job && ["PENDING", "RUNNING", "RETRYABLE"].includes(row.job.status));
  const state = (label: string, tone: StatusTone) => ({
    available,
    working,
    label,
    tone,
  });
  if (available) return state("Ready", "success");
  if (row.status === "READY") return state("Expired or removed", "neutral");
  if (row.job?.status === "CANCELLED") return state("Cancelled", "neutral");
  if (!working) return state("Could not finish", "warning");
  if (row.job?.status === "RETRYABLE") return state("Retry scheduled", "warning");
  return state(row.status === "GENERATING" ? "Generating" : "Queued", "progress");
}

export function GeneratedFileStatus({
  state,
  name,
}: {
  state: ReturnType<typeof generatedFileStatus>;
  name: string;
}) {
  return (
    <span role="status">
      <StatusLabel label={state.label} srPrefix={name} tone={state.tone} />
    </span>
  );
}
