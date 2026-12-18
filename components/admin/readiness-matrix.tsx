/**
 * Readiness matrix for the instance setup screen.
 *
 * Renders one row per active jurisdiction and supported request type, grouped
 * by jurisdiction. The row shape mirrors the shared contract type
 * `InstanceReadinessRow` from `@/lib/db/repositories/instanceReadiness`; it is
 * declared locally so this presentational component stays independent of the
 * repository module. Status always carries a text label and an icon shape,
 * never colour alone.
 */
import Link from "next/link";
import type { RequestType } from "@prisma/client";

import { StatusLabel, type StatusTone } from "@/components/common/status-badge";
import { REQUEST_TYPE_LABELS } from "@/lib/requests/labels";

export type RouteReadinessStatus =
  | "ready"
  | "missing-broker-route"
  | "missing-template"
  | "missing-approved-translation"
  | "sending-disabled"
  | "jurisdiction-inactive";

export interface ReadinessRow {
  jurisdictionCode: string;
  jurisdictionName: string;
  requestType: RequestType;
  channel: string | null;
  brokerName: string | null;
  status: RouteReadinessStatus;
  reason: string;
  fixHref: string | null;
}

export const READINESS_STATUS_LABELS: Record<
  RouteReadinessStatus,
  { label: string; tone: StatusTone }
> = {
  ready: { label: "Ready", tone: "success" },
  "missing-broker-route": { label: "No broker route", tone: "warning" },
  "missing-template": { label: "Missing template", tone: "warning" },
  "missing-approved-translation": {
    label: "Translation not approved",
    tone: "warning",
  },
  "sending-disabled": { label: "Sending disabled", tone: "neutral" },
  "jurisdiction-inactive": { label: "Jurisdiction inactive", tone: "neutral" },
};

function requestTypeLabel(requestType: RequestType) {
  return requestType === "DELETION"
    ? "Deletion / erasure"
    : REQUEST_TYPE_LABELS[requestType];
}

export function ReadinessMatrix({
  rows,
  headingLevel = 3,
}: {
  rows: readonly ReadinessRow[];
  headingLevel?: 3 | 4;
}) {
  const groups: { code: string; name: string; rows: ReadinessRow[] }[] = [];
  for (const row of rows) {
    const group = groups.find((entry) => entry.code === row.jurisdictionCode);
    if (group) {
      group.rows.push(row);
    } else {
      groups.push({
        code: row.jurisdictionCode,
        name: row.jurisdictionName,
        rows: [row],
      });
    }
  }
  const Heading = `h${headingLevel}` as const;
  return (
    <div className="min-w-0 space-y-6">
      {groups.map((group) => (
        <section
          key={group.code}
          aria-labelledby={`readiness-${group.code}`}
          className="min-w-0 space-y-2"
        >
          <Heading
            id={`readiness-${group.code}`}
            className="font-heading text-sm font-semibold tracking-[-0.01em]"
          >
            {group.name}
            <span className="ml-2 font-normal text-muted-foreground">{group.code}</span>
          </Heading>
          <ul className="divide-y border-y">
            {group.rows.map((row, index) => {
              const status = READINESS_STATUS_LABELS[row.status];
              const typeLabel = requestTypeLabel(row.requestType);
              return (
                <li
                  key={`${row.jurisdictionCode}:${row.requestType}:${row.channel ?? ""}:${row.brokerName ?? ""}:${index}`}
                  data-testid="readiness-row"
                  data-status={row.status}
                  className="min-w-0 space-y-1.5 py-3"
                >
                  <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
                    <span className="text-sm font-medium capitalize">{typeLabel}</span>
                    <StatusLabel
                      label={status.label}
                      tone={status.tone}
                      status={row.status}
                      srPrefix="Route status"
                    />
                    {row.channel ? (
                      <span className="text-sm text-muted-foreground">{row.channel}</span>
                    ) : null}
                    {row.brokerName ? (
                      <span className="min-w-0 text-sm break-words text-muted-foreground">
                        {row.brokerName}
                      </span>
                    ) : null}
                  </div>
                  <p className="max-w-prose text-sm leading-6 text-muted-foreground">
                    {row.reason}
                  </p>
                  {row.fixHref ? (
                    <Link
                      href={row.fixHref}
                      aria-label={`Fix in admin for ${typeLabel} in ${group.name}`}
                      className="inline-flex min-h-11 items-center text-sm font-medium underline underline-offset-4 pointer-fine:md:min-h-9"
                    >
                      Fix in admin
                    </Link>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
