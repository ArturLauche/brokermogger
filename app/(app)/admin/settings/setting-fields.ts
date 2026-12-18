import type { RuntimeSettingName } from "@/lib/config/runtimeSettings";

export type SettingField = {
  label: string;
  unit?: "days" | "months" | "hours" | "requests" | "emails" | "follow-ups" | "files";
  description?: string;
};

export const fields = {
  sendingEnabledByAdmin: {
    label: "Admin sending switch",
    description:
      "This switch applies to the whole instance. Dispatch checks it again before contacting the email provider.",
  },
  sendingMaxPerBrokerPerHour: {
    label: "Send limit per broker per hour",
    unit: "emails",
    description: "Counts first dispatch attempts across all accounts.",
  },
  fairUseSendsPerDestinationDomainPerHour: {
    label: "Send limit per recipient domain per hour",
    unit: "emails",
    description: "Counts first dispatch attempts across all accounts.",
  },
  fairUseRequestsPerDay: {
    label: "New requests per account per day",
    unit: "requests",
    description: "Caps new drafts each UTC day.",
  },
  fairUseRequestsPerMonth: {
    label: "New requests per account in 30 days",
    unit: "requests",
    description:
      "Counts drafts in the rolling 30-day history and the current 30-day rate-limit window.",
  },
  fairUseRequestsPerBrokerPer30Days: {
    label: "Repeat-request review threshold per broker",
    unit: "requests",
    description:
      "Flags a new draft for review when the account has created this many requests for the broker in the last 30 days.",
  },
  fairUseAccountAgeHoursForBulk: {
    label: "Minimum account age for bulk creation",
    unit: "hours",
  },
  fairUseEvidenceUploadsPerDay: {
    label: "Evidence uploads per account per day",
    unit: "files",
    description:
      "Caps user-initiated evidence uploads each UTC day. Generated reports and exports do not count.",
  },
  followUpDeadlineWarningDays: { label: "Deadline warning lead time", unit: "days" },
  followUpFirstReminderDays: {
    label: "Delay before the first follow-up",
    unit: "days",
    description:
      "Days after the response deadline. New schedules use this delay, and queued preparation keeps its existing schedule.",
  },
  followUpMaxAttempts: { label: "Follow-up limit per request", unit: "follow-ups" },
  retentionEvidenceMonths: {
    label: "Evidence files",
    unit: "months",
    description:
      "Measured from request closure for attached files and from upload for unassigned files.",
  },
  retentionClosedRequestMonths: { label: "Closed requests", unit: "months" },
  retentionTemporaryIdFileDays: {
    label: "Temporary identity documents",
    unit: "days",
    description:
      "Maximum lifetime for new uploads. Existing uploads keep their expiry. Documents can be deleted earlier when no longer needed.",
  },
  retentionConsentRecordMonths: { label: "Consent records", unit: "months" },
  retentionAuditLogMonths: { label: "Audit logs", unit: "months" },
  retentionJobLogDays: { label: "Background job logs", unit: "days" },
  retentionEmailLogMonths: { label: "Email delivery records", unit: "months" },
  retentionNotificationMonths: { label: "In-app notifications", unit: "months" },
  instanceDisplayName: { label: "Public instance name" },
  instanceOperatorNote: { label: "Operator note" },
  instanceRepositoryUrl: { label: "Source code URL" },
  instanceDocumentationUrl: { label: "Documentation URL" },
} satisfies Record<RuntimeSettingName, SettingField>;
