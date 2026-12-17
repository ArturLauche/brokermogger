"use client";

import { ErrorState, type ErrorStateProps } from "@/components/common/error-state";

export type RouteErrorProps = { error: Error & { digest?: string } };

// A React boundary reset can render the same failed Server Component payload.
// A new GET keeps the current filters without resubmitting a previous form.
// Strip the fragment so this cannot turn into a same-document navigation.
function requestFreshPage() {
  const url = new URL(location.href);
  url.hash = "";
  location.replace(url.href);
}

export function RouteError({
  error,
  fallbackCode,
  ...props
}: RouteErrorProps &
  Pick<ErrorStateProps, "title" | "description" | "action"> & { fallbackCode: string }) {
  return (
    <ErrorState
      {...props}
      headingLevel={1}
      errorCode={error.digest ?? fallbackCode}
      onRetry={requestFreshPage}
      className="w-full max-w-2xl"
    />
  );
}
