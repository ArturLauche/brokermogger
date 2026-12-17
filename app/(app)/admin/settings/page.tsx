import type { ReactNode } from "react";
import { PageHeader } from "@/components/common/page-header";

import { requireAdminPage } from "@/app/_lib/admin-page";
import { env } from "@/lib/config/env";
import type { RuntimeSettingName } from "@/lib/config/runtimeSettings";
import { SETTINGS } from "@/lib/config/systemSettings";
import {
  getAdminDeadlineWatchWindow,
  listAdminSettings,
} from "@/lib/db/repositories/adminSettings";
import {
  BrokerSendingStatus,
  describeBrokerSending,
  SendingPrerequisites,
} from "./broker-sending";
import { fields } from "./setting-fields";
import { SettingForm } from "./setting-form";

export const metadata = { title: "Instance settings" };

const groups = [
  {
    id: "sending",
    label: "Broker sending",
    description: "Control broker email and how often the instance attempts delivery.",
    fields: ["sendingMaxPerBrokerPerHour", "fairUseSendsPerDestinationDomainPerHour"],
  },
  {
    id: "fair_use",
    label: "Request limits",
    description:
      "Fair-use defaults apply to new requests. Account-specific quotas can override the creation limits and repeat-request review threshold.",
    fields: [
      "fairUseRequestsPerDay",
      "fairUseRequestsPerMonth",
      "fairUseRequestsPerBrokerPer30Days",
      "fairUseAccountAgeHoursForBulk",
    ],
  },
  {
    id: "follow_up",
    label: "Reminders and follow-ups",
    linkLabel: "Follow-ups",
    description:
      "The worker uses these rules when it scans deadlines or prepares follow-ups. Follow-up drafts still require approval.",
    fields: [
      "followUpDeadlineWarningDays",
      "followUpFirstReminderDays",
      "followUpMaxAttempts",
    ],
  },
  {
    id: "retention",
    label: "Data retention",
    description:
      "Cleanup jobs apply these windows when they run. Shortening a window can make existing records eligible for deletion.",
    fields: [
      "retentionEvidenceMonths",
      "retentionClosedRequestMonths",
      "retentionTemporaryIdFileDays",
      "retentionConsentRecordMonths",
      "retentionAuditLogMonths",
      "retentionJobLogDays",
      "retentionEmailLogMonths",
      "retentionNotificationMonths",
    ],
  },
  {
    id: "instance",
    label: "Instance details",
    description:
      "Update the dashboard note and the name and links that visitors see on public pages.",
    fields: [
      "instanceDisplayName",
      "instanceOperatorNote",
      "instanceRepositoryUrl",
      "instanceDocumentationUrl",
    ],
  },
] as const satisfies readonly {
  id: string;
  label: string;
  linkLabel?: string;
  description: string;
  fields: readonly RuntimeSettingName[];
}[];

function SettingsGroup({
  group,
  children,
}: {
  group: (typeof groups)[number];
  children: ReactNode;
}) {
  return (
    <section
      id={group.id}
      tabIndex={-1}
      aria-labelledby={`${group.id}-heading`}
      className="min-w-0 scroll-mt-24 space-y-4 border-t pt-5 first:border-t-0 first:pt-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
    >
      <div className="space-y-1">
        <h2
          id={`${group.id}-heading`}
          className="font-heading text-base font-semibold tracking-[-0.01em]"
        >
          {group.label}
        </h2>
        <p className="text-sm text-muted-foreground">{group.description}</p>
      </div>
      {children}
    </section>
  );
}

export default async function AdminSettingsPage() {
  const actor = await requireAdminPage("admin:settings:read");
  const [settings, deadlineWindow] = await Promise.all([
    listAdminSettings(actor),
    getAdminDeadlineWatchWindow(actor),
  ]);
  const byKey = new Map(settings.map((setting) => [setting.key, setting]));
  const deployment = {
    allowExternalSending: env.ALLOW_EXTERNAL_SENDING,
    provider: env.EMAIL_PROVIDER,
  };
  const sending = byKey.get(SETTINGS.sendingEnabledByAdmin.key);

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <PageHeader
        title="Instance settings"
        description="Settings saved here need no restart. Other web and worker processes can take up to 15 seconds to read the new values."
      />
      <div className="grid min-w-0 items-start gap-6 lg:grid-cols-[11rem_minmax(0,1fr)] xl:gap-10">
        <nav
          aria-label="Setting groups"
          className="flex flex-wrap gap-x-4 gap-y-1 border-y py-2 lg:sticky lg:top-20 lg:flex-col lg:items-start lg:border-y-0 lg:border-l lg:py-0 lg:pl-4 [@media(max-height:34rem)]:static"
        >
          {groups.map((group) => (
            <a
              key={group.id}
              href={`#${group.id}`}
              className="inline-flex min-h-11 items-center text-sm font-medium underline-offset-4 hover:underline pointer-fine:md:min-h-8"
            >
              {"linkLabel" in group ? group.linkLabel : group.label}
            </a>
          ))}
          <p className="w-full pt-1 text-xs leading-5 text-muted-foreground">
            Each field saves separately. Check the effective value after saving.
          </p>
        </nav>
        <div className="min-w-0 space-y-5">
          {groups.map((group) => (
            <SettingsGroup key={group.id} group={group}>
              {group.id === "sending" &&
                (sending ? (
                  <SettingForm
                    setting={sending}
                    field={fields.sendingEnabledByAdmin}
                    deployment={deployment}
                    prerequisites={<SendingPrerequisites deployment={deployment} />}
                  />
                ) : (
                  <>
                    <BrokerSendingStatus status={describeBrokerSending(deployment)} />
                    <SendingPrerequisites deployment={deployment} />
                  </>
                ))}
              {!env.RATE_LIMIT_ENABLED && group.id === "sending" && (
                <p className="text-sm text-muted-foreground">
                  The deployment has disabled timed rate counters. Delivery limits are
                  saved for when those counters are enabled.
                </p>
              )}
              {!env.RATE_LIMIT_ENABLED && group.id === "fair_use" && (
                <p className="text-sm text-muted-foreground">
                  The deployment has disabled timed rate counters. The smaller of the two
                  new-request limits still caps a single batch.
                </p>
              )}
              <div className="divide-y divide-border border-t border-border">
                {group.id === "sending" && (
                  <h3 className="pt-4 pb-2 text-sm font-semibold">Delivery limits</h3>
                )}
                {group.fields.map((name) => {
                  const setting = byKey.get(SETTINGS[name].key);
                  if (!setting) return null;
                  const props =
                    name === "followUpDeadlineWarningDays"
                      ? {
                          field: {
                            ...fields[name],
                            description:
                              deadlineWindow === null
                                ? "The recurring scan does not have a valid warning window."
                                : `The recurring scan looks up to ${deadlineWindow} days ahead. A higher saved value cannot extend that window.`,
                          },
                          deadlineWindow,
                        }
                      : { field: fields[name] };
                  return (
                    <SettingForm
                      key={setting.key}
                      setting={setting}
                      throttleDisabled={group.id === "sending" && !env.RATE_LIMIT_ENABLED}
                      {...props}
                    />
                  );
                })}
              </div>
            </SettingsGroup>
          ))}
        </div>
      </div>
    </div>
  );
}
