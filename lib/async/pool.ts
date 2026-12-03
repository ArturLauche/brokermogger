/**
 * Bounded concurrency for independent async work (storage deletes, fan-out).
 * Order of results matches the input order. On failure, stop starting work
 * and wait for in-flight operations before rejecting, so callers can safely
 * release resources or stop renewing their job lease.
 */
export async function mapPool<T, R>(
  items: readonly T[],
  concurrency: number,
  mapper: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  if (items.length === 0) {
    return [];
  }

  const limit = Math.max(1, Math.min(concurrency, items.length));
  const results: R[] = new Array(items.length);
  let nextIndex = 0;
  let failed = false;
  let firstError: unknown;

  async function worker(): Promise<void> {
    while (!failed && nextIndex < items.length) {
      const current = nextIndex;
      nextIndex += 1;
      const item = items[current];
      if (item === undefined) continue;
      try {
        results[current] = await mapper(item, current);
      } catch (error) {
        if (!failed) firstError = error;
        failed = true;
      }
    }
  }

  await Promise.all(Array.from({ length: limit }, () => worker()));
  if (failed) throw firstError;
  return results;
}
