import { FileTextIcon, MailIcon, SendIcon } from "lucide-react";
import type { RequestChannel } from "@prisma/client";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import type { messageUseBlocker } from "@/lib/db/repositories/requestApprovedMessage";
import { REQUEST_CHANNEL_LABELS } from "@/lib/requests/labels";

/** Render the sealed destination verbatim. Only a current manual approval can
 * turn a published URL into a route out of the instance. */
export function Destination({
  address,
  channel,
  approved = false,
}: {
  address: string | null;
  channel: RequestChannel;
  approved?: boolean;
}) {
  const portal =
    approved &&
    address &&
    /^https:\/\//i.test(address) &&
    !["EMAIL", "POSTAL"].includes(channel);
  const Icon =
    channel === "POSTAL" ? MailIcon : channel === "EMAIL" ? SendIcon : FileTextIcon;
  return (
    <div className="space-y-3 rounded-md border bg-background px-4 py-3.5 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <p className="font-medium">{approved ? "Approved destination" : "Destination"}</p>
        <p className="flex items-center gap-1.5 text-[13px] text-muted-foreground">
          <Icon aria-hidden="true" className="size-3.5 shrink-0" />
          {REQUEST_CHANNEL_LABELS[channel]}
        </p>
      </div>
      {portal ? (
        <a
          href={address}
          target="_blank"
          rel="noopener noreferrer"
          className="block [overflow-wrap:anywhere] underline"
        >
          {address} (opens a new tab)
        </a>
      ) : (
        <p className="leading-[1.55] font-medium [overflow-wrap:anywhere] whitespace-pre-wrap">
          {address || "No verified destination recorded"}
        </p>
      )}
    </div>
  );
}

export function MessageChanged({
  reason,
}: {
  reason: NonNullable<Awaited<ReturnType<typeof messageUseBlocker>>>;
}) {
  if (reason === "PENDING_REPLY")
    return (
      <Alert className="border-warning/40 bg-warning/5">
        <AlertTitle>Follow-up paused</AlertTitle>
        <AlertDescription>
          You confirmed a reply without changing the request status. Return to the request
          to apply or correct the outcome before using this follow-up.
        </AlertDescription>
      </Alert>
    );
  const consent = reason === "CONSENT_INVALID" || reason === "CONSENT_REQUIRED";
  return (
    <Alert className="border-warning/40 bg-warning/5">
      <AlertTitle>
        {consent ? "Check profile consent" : "This message needs a fresh review"}
      </AlertTitle>
      <AlertDescription>
        {consent
          ? "The current consent does not cover this message. Check the profile before continuing."
          : reason === "BROKER_NOT_SENDABLE"
            ? "The broker contact is no longer available for this request."
            : reason === "LEGAL_RULE_UNAVAILABLE"
              ? "The legal rule for this message changed or is no longer available."
              : "The request or the details used to prepare this message changed."}{" "}
        Do not send the saved version. Check the request and regenerate the draft before
        approving a new version.
      </AlertDescription>
    </Alert>
  );
}
