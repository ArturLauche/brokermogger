export function ListResultSummary({
  shown,
  total,
  noun,
  order = "Newest first",
}: {
  shown: number;
  total: number;
  noun: string;
  order?: string;
}) {
  return (
    <p
      aria-live="polite"
      aria-atomic="true"
      className="text-[13px] text-muted-foreground tabular-nums"
    >
      Showing {shown} of {total} matching {noun}
      {total === 1 ? "" : "s"}. {order}.
    </p>
  );
}
