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

  it("detects event handlers in every tag form without flagging plain prose", () => {
    for (const attack of [
      "<img src=x onerror=alert(1)>",
      "<svg/onload=alert(1)>",
      '<div onclick = "steal()">x</div>',
      '<a href="/x" onmouseover=alert(1)>link</a>',
      "<input onfocus=alert(1) autofocus>",
      "<img src=x ONERROR=alert(1)>",
      "<details open ontoggle=alert(1)>",
      // ">" inside a quoted attribute value must not hide a later handler.
      '<img title=">" onerror=alert(1)>',
      "<img title='>' onerror=alert(1)>",
      '<img title="a>b" onerror=alert(1)>',
      '<div data-x=">" onclick=steal()>x</div>',
      // A quote inside an UNQUOTED value is a literal character per HTML5
      // parse-error recovery, so it must not hide a later handler either.
      '<img src=x" onerror=alert(1)>',
      "<img src=x' onerror=alert(1)>",
      '<img title=">" src=x" onerror=alert(1)>',
      // Handler names are not length-capped: long on* names still count.
      "<img oncontentvisibilityautostatechange=alert(1)>",
    ]) {
      expect(detectSuspiciousContent(attack)).toContain("inline_event_handler");
    }
    for (const prose of [
      "The online = form was confusing.",
      'He said "only = wrong" in the reply.',
      "once = twice: einmal = zweimal",
      "onboarding = the first step",
      "A plain letter about your data.",
      'He said "a > b" and left.',
      // "<" followed by whitespace is text, not a tag opener (HTML5 tag-open state).
      "a < b and online = x",
      "2 < 3 and 5 > 4",
      // An unterminated quoted value runs to EOF in browsers, so a handler
      // inside it is inert and must not be flagged.
      '<img title="unterminated onerror=alert(1)>',
      // Handler-like text outside a tag is inert.
      "Use <code>onerror=</code> carefully",
      "<b>bold</b> and online = x",
    ]) {
      expect(detectSuspiciousContent(prose)).not.toContain("inline_event_handler");
    }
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
