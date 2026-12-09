"use client";

import { useState } from "react";

export function useActionFormKey(result: object) {
  const [form, setForm] = useState({ result, key: 0 });
  if (form.result !== result) {
    // Mount from the returned values instead of resetting the submitted form
    // to the browser's original defaults, including for controlled selects.
    setForm({ result, key: form.key + 1 });
  }
  return form.key;
}
