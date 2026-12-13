/** Optimistic edits must invalidate the previous revision even in the same millisecond. */
export function nextRevisionDate(previous: Date | undefined) {
  return new Date(Math.max(Date.now(), (previous?.getTime() ?? 0) + 1));
}
