/** Destructive fixtures and migrations share this check, before either connects. */
export function requireTestDatabaseUrl(value: string | undefined): string {
  const message =
    "Set TEST_DATABASE_URL to a dedicated PostgreSQL database whose name ends in _test.";
  if (!value) throw new Error(message);
  let target: URL;
  try {
    target = new URL(value);
  } catch {
    throw new Error(message);
  }
  if (
    !["postgresql:", "postgres:"].includes(target.protocol) ||
    !/^\/[A-Za-z0-9_]+_test$/.test(target.pathname) ||
    target.searchParams.has("dbname") ||
    target.searchParams.has("database")
  ) {
    throw new Error(message);
  }
  return value;
}
