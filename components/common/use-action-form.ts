"use client";

import { useEffect, useRef, useState } from "react";
import type { ActionState } from "@/lib/validation/actionResult";

export function useActionForm(
  result: Pick<ActionState<Record<string, string>>, "status">
) {
  const ref = useRef<HTMLFormElement>(null);
  const [form, setForm] = useState({ result, key: 0 });
  if (form.result !== result) {
    // Mount from the returned values instead of resetting the submitted form
    // to the browser's original defaults, including for controlled selects.
    setForm({ result, key: form.key + 1 });
  }

  useEffect(() => {
    if (result.status !== "error") return;
    const invalidField = ref.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
    const feedback = ref.current?.querySelector<HTMLElement>(
      '[role="alert"][tabindex="-1"]'
    );
    (invalidField ?? feedback)?.focus();
  }, [result]);

  return { key: form.key, ref };
}
