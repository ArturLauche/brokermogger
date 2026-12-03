import pino from "pino";
import { describe, expect, it } from "vitest";

import { ValidationError } from "@/lib/core/errors";
import {
  buildLoggerOptions,
  safeError,
  safeMeta,
  shouldUsePrettyTransport,
} from "@/lib/observability/logger";

it("keeps error diagnostics without logging query arguments or nested causes", () => {
  const error = Object.assign(new Error("Query failed for private@example.org"), {
    code: "P2002",
    cause: new Error("secret token"),
  });
  expect(safeError(error)).toEqual({ type: "Error", code: "P2002" });
});

it("preserves Error and AppError subclass names through Pino formatters and serializers", () => {
  const lines: string[] = [];
  const log = pino(buildLoggerOptions(true), {
    write(chunk) {
      lines.push(chunk);
    },
  });

  log.error(
    {
      err: new ValidationError("Bad email private@example.org"),
      error: new TypeError("Unexpected token"),
      nested: { cause: new RangeError("secret"), name: "Alice" },
    },
    "Operation failed"
  );

  expect(lines).toHaveLength(1);
  const parsed = JSON.parse(lines[0]!) as Record<string, unknown>;
  expect(parsed.err).toEqual({ type: "ValidationError", code: "VALIDATION_FAILED" });
  expect(parsed.error).toEqual({ type: "TypeError" });
  expect(parsed.nested).toEqual({
    cause: { type: "RangeError" },
    name: "[redacted]",
  });
  expect(lines[0]).not.toContain("private@example.org");
  expect(lines[0]).not.toContain("Alice");
});

describe("shouldUsePrettyTransport", () => {
  it("is only for local development Node processes", () => {
    expect(
      shouldUsePrettyTransport({ APP_ENV: "development", NODE_ENV: "development" })
    ).toBe(true);
    expect(
      shouldUsePrettyTransport({ APP_ENV: "development", NODE_ENV: "production" })
    ).toBe(false);
    expect(shouldUsePrettyTransport({ APP_ENV: "development", NODE_ENV: "test" })).toBe(
      false
    );
    expect(
      shouldUsePrettyTransport({ APP_ENV: "production", NODE_ENV: "production" })
    ).toBe(false);
  });
});

describe("safeMeta", () => {
  it("keeps allow-listed primitives and drops everything else", () => {
    expect(
      safeMeta(
        {
          requestId: "req-1",
          attempt: 2,
          ok: true,
          email: "ada@example.org",
          nested: { token: "secret" },
        },
        ["requestId", "attempt", "ok"]
      )
    ).toEqual({ requestId: "req-1", attempt: 2, ok: true });
  });

  it("truncates long strings so an identifier cannot fill the log", () => {
    const value = "a".repeat(250);
    expect(safeMeta({ value }, ["value"]).value).toBe(`${"a".repeat(200)}...`);
    expect(safeMeta({ tags: [value] }, ["tags"]).tags).toEqual([`${"a".repeat(200)}...`]);
  });
});
