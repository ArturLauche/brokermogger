import { describe, expect, it } from "vitest";

import {
  assertSafeHttpUrl,
  detectSuspiciousContent,
  extractEmailAddress,
  parseAddress,
  sanitiseHeaderValue,
} from "@/lib/security/sanitize";

describe("header sanitization", () => {
  it("rejects repeated invalid inputs without regular-expression state leaking", () => {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect(() => sanitiseHeaderValue("Name\nOther", "name")).toThrow();
    }
  });

  it("rejects Unicode line separators and RFC 2047 encoded words in headers", () => {
    expect(() => sanitiseHeaderValue("Name\u2028Other", "name")).toThrow();
    expect(() => sanitiseHeaderValue("Name\u2029Other", "name")).toThrow();
    expect(() => sanitiseHeaderValue("=?utf-8?B?SGVsbG8=?=", "subject")).toThrow();
  });

  it("detects markup, event handlers and zero-width obfuscated suspicious payloads", () => {
    expect(detectSuspiciousContent("<sc\u200Bript>alert(1)</script>")).toContain(
      "script_tag"
    );
    expect(detectSuspiciousContent("<svg onload=alert(1)>")).toEqual(
      expect.arrayContaining(["script_tag", "inline_event_handler"])
    );
    expect(detectSuspiciousContent("vbscript:msgbox(1)")).toContain("javascript_url");
    expect(detectSuspiciousContent("=?UTF-8?Q?Bcc:_x@y.com?=")).toContain(
      "encoded_header"
    );
  });

  it("rejects HTTP URLs carrying embedded credentials", () => {
    expect(() =>
      assertSafeHttpUrl("https://user:secret@example.org/privacy", "sourceUrl")
    ).toThrow(/credentials/i);
  });

  it("handles whitespace-only display names in parseAddress and RFC 2047 display names in extractEmailAddress", () => {
    expect(parseAddress('"   " <Privacy@Example.ORG>')).toEqual({
      address: "privacy@example.org",
    });
    expect(
      extractEmailAddress("=?UTF-8?Q?M=C3=BCller?= <bm-abc123@recv.example.org>")
    ).toBe("bm-abc123@recv.example.org");
    expect(extractEmailAddress("bm-abc123@recv.example.org")).toBe(
      "bm-abc123@recv.example.org"
    );
  });
});
