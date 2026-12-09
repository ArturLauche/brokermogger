import { CircleCheck, CircleMinus } from "lucide-react";
import type { env } from "@/lib/config/env";

export type SendingDeployment = {
  allowExternalSending: boolean;
  provider: typeof env.EMAIL_PROVIDER;
};

export function describeBrokerSending(
  { allowExternalSending, provider }: SendingDeployment,
  switchValue?: string
) {
  const off = "Broker email is off";
  if (provider === "mock")
    return {
      title: off,
      reason: "The mock provider captures messages locally for simulation.",
    };
  if (provider === "sandbox")
    return {
      title: off,
      reason: "The sandbox provider can only deliver to the configured test inbox.",
    };
  if (!allowExternalSending)
    return { title: off, reason: "The deployment blocks external sending." };
  if (switchValue === undefined)
    return {
      title: "Broker email status unavailable",
      reason: "The admin sending switch is unavailable here.",
    };
  if (switchValue === "false")
    return { title: off, reason: "The admin sending switch is disabled." };
  return {
    title: "Instance allows broker email",
    reason: "Both sending switches are on and the provider supports broker delivery.",
    enabled: true,
  };
}

export function BrokerSendingStatus({
  status,
}: {
  status: ReturnType<typeof describeBrokerSending>;
}) {
  const Icon = status.enabled ? CircleCheck : CircleMinus;
  return (
    <div className="flex items-start gap-3 rounded-md border border-border bg-muted/40 px-4 py-3">
      <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <div className="space-y-1">
        <p className="text-sm font-semibold">{status.title}</p>
        <p className="text-sm text-muted-foreground">{status.reason}</p>
      </div>
    </div>
  );
}

export function SendingPrerequisites({ deployment }: { deployment: SendingDeployment }) {
  return (
    <div className="space-y-4">
      <p className="text-sm leading-6 text-muted-foreground">
        Broker email requires both switches, the Resend provider, a sendable broker with a
        verified contact and applicable coverage, approval of the exact message and valid
        consent.
      </p>
      <section aria-labelledby="sending-deployment-heading" className="space-y-2">
        <h3 id="sending-deployment-heading" className="text-sm font-semibold">
          Deployment configuration
        </h3>
        <p className="text-sm text-muted-foreground">
          Read-only here. Update the environment and restart the web and worker processes
          to apply deployment changes.
        </p>
        <dl className="grid gap-px overflow-hidden rounded-md border border-border bg-border text-sm sm:grid-cols-2">
          <div className="min-w-0 space-y-1 bg-card px-3 py-2">
            <dt>External sending</dt>
            <dd className="font-medium">
              {deployment.allowExternalSending ? "Enabled" : "Disabled"}
            </dd>
            <dd className="text-xs text-muted-foreground">
              <code className="[overflow-wrap:anywhere]">ALLOW_EXTERNAL_SENDING</code>
              {" · Default Disabled"}
            </dd>
          </div>
          <div className="min-w-0 space-y-1 bg-card px-3 py-2">
            <dt>Email provider</dt>
            <dd className="font-medium">{deployment.provider}</dd>
            <dd className="text-xs text-muted-foreground">
              <code>EMAIL_PROVIDER</code>
              {" · Default mock"}
            </dd>
          </div>
        </dl>
      </section>
    </div>
  );
}
