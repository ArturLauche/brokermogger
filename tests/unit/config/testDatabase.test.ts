import { expect, it } from "vitest";
import { requireTestDatabaseUrl } from "../../setup/test-database";

it("requires a dedicated test database before migrations or resets", () => {
  const valid = "postgresql://test@docker:5433/brokermogger_test?schema=isolated";
  expect(requireTestDatabaseUrl(valid)).toBe(valid);
  for (const target of [
    undefined,
    "malformed-private-value",
    valid.replace("_test?", "?"),
    valid.replace("postgresql:", "https:"),
    valid + "&database=live",
  ]) {
    expect(() => requireTestDatabaseUrl(target)).toThrow(
      /^Set TEST_DATABASE_URL to a dedicated PostgreSQL database whose name ends in _test\.$/
    );
  }
});
