"use client";

import { useRef, useState, useTransition } from "react";

import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { Button } from "@/components/ui/button";

function isNextRedirectError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "digest" in error &&
    typeof (error as { digest?: unknown }).digest === "string" &&
    (error as { digest: string }).digest.startsWith("NEXT_REDIRECT")
  );
}

type ConfirmationProps = {
  action: (formData: FormData) => Promise<void>;
  hidden: Record<string, string>;
  label: string;
  triggerLabel?: string;
  title: string;
  description: string;
  consequences?: readonly string[];
  confirmationPhrase?: string;
  destructive?: boolean;
};

// A refreshed server component can keep the trigger in place while replacing
// its hidden revision. Never carry an open confirmation across that change.
export function ConfirmSubmitButton(props: ConfirmationProps) {
  return <Confirmation key={JSON.stringify([props.label, props.hidden])} {...props} />;
}

function Confirmation({
  action,
  hidden,
  label,
  triggerLabel,
  title,
  description,
  consequences,
  confirmationPhrase,
  destructive = false,
}: ConfirmationProps) {
  const [open, setOpen] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const triggerRef = useRef<HTMLButtonElement>(null);

  return (
    <>
      <Button
        ref={triggerRef}
        aria-label={triggerLabel}
        aria-haspopup="dialog"
        type="button"
        variant={destructive ? "destructive" : "outline"}
        disabled={pending}
        onClick={() => {
          setErrorMessage(null);
          setOpen(true);
        }}
      >
        {label}
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        returnFocusRef={triggerRef}
        title={title}
        description={description}
        {...(consequences ? { consequences } : {})}
        {...(confirmationPhrase ? { confirmationPhrase } : {})}
        confirmLabel={pending ? "Working…" : label}
        pending={pending}
        keepOpenOnConfirm
        errorMessage={errorMessage}
        destructive={destructive}
        onConfirm={() => {
          const formData = new FormData();
          for (const [key, value] of Object.entries(hidden)) {
            formData.set(key, value);
          }
          startTransition(async () => {
            setErrorMessage(null);
            try {
              await action(formData);
              setOpen(false);
            } catch (error) {
              if (isNextRedirectError(error)) {
                setOpen(false);
                throw error;
              }
              setErrorMessage(
                "We could not confirm that this action completed. Check the current state before trying again."
              );
            }
          });
        }}
      />
    </>
  );
}
