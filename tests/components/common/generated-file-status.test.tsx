import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import {
  GeneratedFileStatus,
  generatedFileStatus,
} from "@/components/common/generated-file-status";

const now = new Date("2026-03-01T10:00:00Z");
const next = new Date("2026-03-02T10:00:00Z");
const file = { storageState: "READY", deletedAt: null, expiresAt: null } as const;
const report = {
  status: "READY",
  job: { status: "COMPLETED" },
  evidenceFile: file,
} as const;

it("announces a ready report only while its file exists and is available", () => {
  const state = generatedFileStatus(report, now);
  expect(state).toMatchObject({ available: true, working: false });
  render(<GeneratedFileStatus name="March report" state={state} />);
  expect(screen.getByRole("status")).toHaveTextContent("March report: Ready");
  for (const evidenceFile of [
    null,
    { ...file, deletedAt: now },
    { ...file, expiresAt: now },
    { ...file, storageState: "PURGE_PENDING" as const },
  ]) {
    expect(generatedFileStatus({ ...report, evidenceFile }, now)).toMatchObject({
      available: false,
      working: false,
      label: "Expired or removed",
    });
  }
});
it("requires a live export window even if storage cleanup is still pending", () => {
  for (const expiresAt of [null, now, next]) {
    expect(generatedFileStatus({ ...report, expiresAt }, now).available).toBe(
      expiresAt === next
    );
  }
});
it.each([
  ["PENDING", "Queued", true],
  ["RETRYABLE", "Retry scheduled", true],
  ["CANCELLED", "Cancelled", false],
  ["FAILED", "Could not finish", false],
] as const)(
  "shows %s job state separately from availability",
  (status, label, working) => {
    expect(
      generatedFileStatus({ status: "PENDING", job: { status }, evidenceFile: null }, now)
    ).toMatchObject({ label, working, available: false });
  }
);
