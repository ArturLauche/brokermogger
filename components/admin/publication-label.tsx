import type { PublicationStatus } from "@prisma/client";
import { StatusLabel } from "@/components/common/status-badge";

/** Publication state is independent of route availability and user approval. */
export function PublicationLabel({
  version,
  now,
}: {
  version: {
    status: PublicationStatus;
    effectiveFrom?: Date;
    effectiveUntil?: Date | null;
  };
  now?: Date;
}) {
  if (version.status === "PUBLISHED" && now) {
    if (version.effectiveFrom && version.effectiveFrom > now)
      return <StatusLabel label="scheduled" tone="progress" />;
    if (version.effectiveUntil && version.effectiveUntil <= now)
      return <StatusLabel label="expired" tone="warning" />;
  }
  return (
    <StatusLabel
      label={version.status.toLowerCase()}
      tone={
        version.status === "DRAFT"
          ? "progress"
          : version.status === "PUBLISHED"
            ? "success"
            : "neutral"
      }
    />
  );
}
