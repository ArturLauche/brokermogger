"use client";

import Link from "next/link";
import { useActionState } from "react";
import { BellIcon } from "lucide-react";
import { FieldError, FormFeedback } from "@/components/common/form-feedback";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { initialActionState } from "@/lib/validation/actionResult";
import { reminderAction, type ReminderFields } from "./reminder-action";

export function PersonalReminder({
  initial,
  timeZone,
  earliest,
  scheduledZone,
  saved,
  failed,
}: {
  initial: ReminderFields;
  timeZone: string;
  earliest: string;
  scheduledZone: string | null;
  saved: string | undefined;
  failed: boolean;
}) {
  const [state, action, pending] = useActionState(
    reminderAction,
    initialActionState(initial)
  );
  const active = Boolean(initial.remindOn);
  return (
    <section
      id="personal-reminder"
      tabIndex={-1}
      aria-labelledby="personal-title"
      className="scroll-mt-20 space-y-3"
    >
      <h2
        id="personal-title"
        className="flex items-center gap-2 font-semibold tracking-tight"
      >
        <BellIcon aria-hidden="true" className="size-4" />
        One-time reminder
      </h2>
      <p className="text-sm leading-5" role="status">
        {active
          ? `${saved === "reminder" ? "Saved. " : ""}Scheduled for ${initial.remindOn} (${scheduledZone}).`
          : failed
            ? "The last reminder failed. An operator can retry it. Choose a new date or cancel it to stop retries."
            : saved === "reminder-off"
              ? "Reminder cancelled."
              : "Off. Choose when to check this request."}
      </p>
      <form action={action} className="space-y-2.5">
        <input type="hidden" name="requestId" value={initial.requestId} />
        <input type="hidden" name="snapshotId" value={initial.snapshotId} />
        <input type="hidden" name="expectedOutcomeId" value={initial.expectedOutcomeId} />
        <input type="hidden" name="expectedStatus" value={initial.expectedStatus} />
        <input type="hidden" name="expectedVersion" value={initial.expectedVersion} />
        <FormFeedback state={state} />
        <Label htmlFor="remind-on">Remind me on ({timeZone})</Label>
        <Input
          type="date"
          id="remind-on"
          name="remindOn"
          required
          min={earliest}
          defaultValue={state.values.remindOn}
          aria-invalid={Boolean(state.fieldErrors.remindOn)}
          aria-describedby="remind-hint remind-error"
        />
        <FieldError id="remind-error" message={state.fieldErrors.remindOn} />
        <p id="remind-hint" className="text-sm leading-5 text-muted-foreground">
          This date is for your own reminder. It changes no legal deadline and sends
          nothing to the broker. A confirmed outcome or a new draft stops the reminder.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            type="submit"
            name="intent"
            value="save"
            variant="outline"
            disabled={pending}
          >
            {pending ? "Saving…" : active ? "Move reminder" : "Set reminder"}
          </Button>
          {active || failed ? (
            <Button
              type="submit"
              name="intent"
              value="cancel"
              variant="ghost"
              formNoValidate
              disabled={pending}
            >
              Cancel reminder
            </Button>
          ) : null}
        </div>
      </form>
      <p className="text-xs leading-5 text-muted-foreground">
        In your inbox, with email only if enabled in{" "}
        <Link className="underline underline-offset-2" href="/notifications">
          notification settings
        </Link>
        .
      </p>
    </section>
  );
}
