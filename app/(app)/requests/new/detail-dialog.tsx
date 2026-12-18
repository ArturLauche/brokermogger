"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MAX_IDENTIFIER_VALUE_LENGTH } from "@/lib/profiles/limits";
import { addWorkflowDetail, type DetailKind } from "./actions";

export const DETAIL_NAMES = {
  EMPLOYER: "employer name",
  POSTAL_ADDRESS: "postal address",
  EMAIL: "email address",
} satisfies Record<DetailKind, string>;

/** A separate form, not a nested submit inside the draft form. Keep sensitive
 * input in the editor only; the refreshed composer receives masked options. */
export function DetailDialog({
  profileId,
  detail,
  onClose,
}: {
  profileId: string;
  detail: { kind: DetailKind; returnTo: string } | null;
  onClose: () => void;
}) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const focusAfterSave = useRef<string | null>(null);
  const trigger = useRef<HTMLElement | null>(null);
  const focusRetry = useRef<number | null>(null);
  const cancelFocusRetry = () => {
    if (focusRetry.current !== null) {
      window.clearTimeout(focusRetry.current);
      focusRetry.current = null;
    }
  };
  useEffect(
    () => () => {
      if (focusRetry.current !== null) window.clearTimeout(focusRetry.current);
    },
    []
  );
  // The server action refreshes the composer after it returns, so the field
  // that replaces the trigger may mount a few frames after the dialog closes.
  const focusWhenMounted = (id: string, fallback: HTMLElement | null, attempt = 0) => {
    const target = document.getElementById(id);
    if (target) {
      focusRetry.current = null;
      target.focus();
      return;
    }
    if (attempt >= 250) {
      focusRetry.current = null;
      fallback?.focus();
      return;
    }
    focusRetry.current = window.setTimeout(
      () => focusWhenMounted(id, fallback, attempt + 1),
      20
    );
  };
  const close = () => {
    setError(null);
    onClose();
  };
  const name = detail ? DETAIL_NAMES[detail.kind] : "";
  return (
    <Dialog
      open={Boolean(detail)}
      onOpenChange={(open) => {
        if (!open && !pending) close();
      }}
    >
      <DialogContent
        className="max-h-[90dvh] overflow-y-auto"
        showCloseButton={!pending}
        onOpenAutoFocus={() => {
          cancelFocusRetry();
          trigger.current =
            document.activeElement instanceof HTMLElement ? document.activeElement : null;
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          const id = focusAfterSave.current;
          focusAfterSave.current = null;
          if (id) {
            focusWhenMounted(id, trigger.current);
          } else {
            trigger.current?.focus();
          }
        }}
      >
        <DialogHeader>
          <DialogTitle>Add {name}</DialogTitle>
          <DialogDescription>
            Save this detail in the active profile’s vault. You’ll choose whether to
            include it in this letter. Nothing is sent.
          </DialogDescription>
        </DialogHeader>
        <form
          className="min-w-0 space-y-4"
          autoComplete="off"
          aria-busy={pending}
          onSubmit={(event) => {
            event.preventDefault();
            if (!detail || pending) return;
            const values = new FormData(event.currentTarget);
            start(async () => {
              try {
                const result = await addWorkflowDetail(profileId, detail.kind, values);
                if (result.error !== null) return setError(result.error);
                focusAfterSave.current = detail.returnTo;
                close();
              } catch {
                setError("Could not confirm the save. Check the vault before retrying.");
              }
            });
          }}
        >
          <div className="space-y-2">
            <Label htmlFor="detail-value" className="first-letter:uppercase">
              {name}
            </Label>
            <Input
              id="detail-value"
              name="value"
              type={detail?.kind === "EMAIL" ? "email" : "text"}
              maxLength={MAX_IDENTIFIER_VALUE_LENGTH}
              required
              readOnly={pending}
              aria-describedby="detail-hint detail-error"
              aria-invalid={Boolean(error)}
            />
            <p id="detail-hint" className="text-sm text-muted-foreground">
              {detail?.kind === "POSTAL_ADDRESS"
                ? "Include street, number, postcode, city and country on one line."
                : detail?.kind === "EMPLOYER"
                  ? "Use the employer’s name, not a job title."
                  : "Use an address you can safely receive replies at."}
            </p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="detail-label">Private label (optional)</Label>
            <Input name="label" id="detail-label" maxLength={80} readOnly={pending} />
          </div>
          <p
            id="detail-error"
            role="alert"
            className="text-sm text-destructive empty:hidden"
          >
            {error}
          </p>
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" disabled={pending} variant="outline" onClick={close}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? "Saving…" : "Save in vault"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
