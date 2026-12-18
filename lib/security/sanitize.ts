/**
 * Input sanitisation for everything that can end up in an outbound message.
 *
 * Threat model:
 *  - Email header injection through newlines in names, subjects or addresses.
 *  - Hidden instruction injection through bidirectional or zero width unicode.
 *  - HTML or script injection into the HTML rendering of a request.
 *  - Oversized values used to break rendering or exhaust storage.
 */
import { AppError } from "@/lib/core/errors";

/** Control characters except tab and newline. */
const CONTROL_CHARACTERS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
/** Bidi overrides, zero width characters, soft hyphens, tag chars, byte order mark. */
const INVISIBLE_CHARACTERS =
  /[\u00AD\u061C\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;
const NEWLINES = /[\r\n\u2028\u2029]/;
/** RFC 2047 MIME encoded-word syntax can smuggle control chars or headers past filters. */
const RFC2047_ENCODED_WORD = /=\?[^?\s]+\?[bBqQ]\?[^?\s]*\?=/;

const EMAIL_PATTERN = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;

export const MAX_INLINE_VARIABLE_LENGTH = 200;
export const MAX_BLOCK_VARIABLE_LENGTH = 2000;
export const MAX_SUBJECT_LENGTH = 200;

/**
 * Patterns that indicate an attempt to smuggle protocol level content into a
 * message. Hits do not silently pass: the caller either rejects the value or
 * escalates the request to manual review.
 */
const SUSPICIOUS_PATTERNS: { pattern: RegExp; label: string }[] = [
  {
    pattern: /^\s*(bcc|cc|to|from|reply-to|content-type|mime-version)\s*:/im,
    label: "email_header",
  },
  { pattern: RFC2047_ENCODED_WORD, label: "encoded_header" },
  { pattern: /<\s*(?:script|svg|object|embed|style|form)\b/i, label: "script_tag" },
  { pattern: /(?:java|vb)script\s*:/i, label: "javascript_url" },
  { pattern: /data\s*:\s*text\/html/i, label: "data_url" },
  { pattern: /<\s*iframe\b/i, label: "iframe_tag" },
];

/**
 * Linear scan for inline event handler attributes inside HTML tags.
 *
 * A single regex cannot tokenize HTML attribute state reliably: a ">" may sit
 * inside a quoted value (title=">") and a quote may sit inside an unquoted
 * value (src=x"), where browsers treat it as a literal character rather than
 * a state change. This walks the string once, mirroring browser tokenization:
 * a tag opens only at "<" immediately followed by an ASCII letter, attribute
 * values are quoted or unquoted, and a quote inside an unquoted value is
 * literal. Any attribute named "on" + letters that carries a value is treated
 * as a handler; unknown on* names are inert in browsers, but flagging them is
 * the safe direction. Prose without a real tag opener is never flagged.
 */
export function containsInlineEventHandler(value: string): boolean {
  const isSpace = (c: string | undefined): boolean =>
    c === " " || c === "\t" || c === "\n" || c === "\r" || c === "\f";
  const isTagNameChar = (c: string | undefined): boolean =>
    c !== undefined && /[A-Za-z0-9-]/.test(c);

  const n = value.length;
  let i = 0;
  while (i < n) {
    const lt = value.indexOf("<", i);
    if (lt === -1) return false;
    const first = value[lt + 1];
    if (first === undefined || !/[A-Za-z]/.test(first)) {
      // "<" not followed by a letter is text per HTML5 tag-open state.
      i = lt + 1;
      continue;
    }
    i = lt + 1;
    while (i < n && isTagNameChar(value[i])) i++; // tag name
    while (i < n) {
      while (i < n && (isSpace(value[i]) || value[i] === "/")) i++;
      if (i >= n || value[i] === ">") break;
      const nameStart = i;
      while (
        i < n &&
        !isSpace(value[i]) &&
        value[i] !== "=" &&
        value[i] !== "/" &&
        value[i] !== ">"
      ) {
        i++;
      }
      const name = value.slice(nameStart, i);
      while (i < n && isSpace(value[i])) i++;
      const hasValue = value[i] === "=";
      if (hasValue) {
        i++;
        while (i < n && isSpace(value[i])) i++;
        const quote = value[i];
        if (quote === '"' || quote === "'") {
          i++;
          while (i < n && value[i] !== quote) i++;
          if (i < n) i++; // closing quote; unterminated value runs to EOF
        } else {
          // Unquoted value: a quote here is a literal character, not a delimiter.
          while (i < n && !isSpace(value[i]) && value[i] !== ">") i++;
        }
      }
      if (hasValue && /^on[a-z]+$/i.test(name)) return true;
    }
    if (i < n && value[i] === ">") i++;
  }
  return false;
}

export function stripInvisible(value: string): string {
  return value.replace(INVISIBLE_CHARACTERS, "");
}

export function stripControlCharacters(value: string): string {
  return value.replace(CONTROL_CHARACTERS, "");
}

export function normaliseWhitespace(value: string): string {
  return value
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export interface SanitiseOptions {
  /** Inline values must not contain newlines (names, subjects, addresses). */
  multiline?: boolean;
  maxLength?: number;
  fieldName?: string;
}

/**
 * Cleans a user supplied value for use inside a rendered request.
 * Throws when the value is empty after cleaning or exceeds the length budget.
 */
export function sanitiseText(value: string, options: SanitiseOptions = {}): string {
  const multiline = options.multiline ?? false;
  const maxLength =
    options.maxLength ??
    (multiline ? MAX_BLOCK_VARIABLE_LENGTH : MAX_INLINE_VARIABLE_LENGTH);
  const fieldName = options.fieldName ?? "value";

  let cleaned = stripInvisible(stripControlCharacters(value));
  cleaned = multiline
    ? cleaned.replace(/\r\n?|[\u2028\u2029]/g, "\n")
    : cleaned.replace(/[\r\n\u2028\u2029]/g, " ");
  cleaned = normaliseWhitespace(cleaned);

  if (cleaned.length === 0) {
    throw new AppError({
      code: "UNSAFE_INPUT",
      message: `The field "${fieldName}" is empty after removing unsupported characters.`,
      details: { fieldName },
    });
  }

  if (cleaned.length > maxLength) {
    throw new AppError({
      code: "UNSAFE_INPUT",
      message: `The field "${fieldName}" is longer than the allowed ${maxLength} characters.`,
      details: { fieldName, maxLength },
    });
  }

  return cleaned;
}

/** Returns the labels of all suspicious patterns found in a value. */
export function detectSuspiciousContent(value: string): string[] {
  // Check both raw and stripped forms so zero-width or control characters
  // inserted inside forbidden tokens cannot evade detection.
  const stripped = stripInvisible(stripControlCharacters(value));
  const labels = SUSPICIOUS_PATTERNS.filter(
    ({ pattern }) => pattern.test(value) || pattern.test(stripped)
  ).map(({ label }) => label);
  if (containsInlineEventHandler(value) || containsInlineEventHandler(stripped)) {
    labels.push("inline_event_handler");
  }
  return labels;
}

/**
 * Sanitises a value that becomes part of an email header.
 * Any newline, control character or overlong value is rejected outright.
 */
export function sanitiseHeaderValue(
  value: string,
  fieldName: string,
  maxLength = MAX_SUBJECT_LENGTH
): string {
  if (NEWLINES.test(value)) {
    throw new AppError({
      code: "UNSAFE_INPUT",
      message: `The field "${fieldName}" must not contain line breaks.`,
      details: { fieldName, reason: "newline_in_header" },
    });
  }
  if (RFC2047_ENCODED_WORD.test(stripInvisible(stripControlCharacters(value)))) {
    throw new AppError({
      code: "UNSAFE_INPUT",
      message: `The field "${fieldName}" contains unsupported encoded header syntax.`,
      details: { fieldName, reason: "encoded_header" },
    });
  }

  return sanitiseText(value, {
    multiline: false,
    maxLength,
    fieldName,
  });
}

export function isValidEmailAddress(value: string): boolean {
  const trimmed = value.trim();
  return (
    trimmed.length <= 254 &&
    EMAIL_PATTERN.test(trimmed) &&
    !NEWLINES.test(trimmed) &&
    stripInvisible(trimmed) === trimmed
  );
}

export function assertValidEmailAddress(value: string, fieldName: string): string {
  const trimmed = value.trim();
  if (!isValidEmailAddress(trimmed)) {
    throw new AppError({
      code: "UNSAFE_INPUT",
      message: `"${fieldName}" is not a valid email address.`,
      details: { fieldName },
    });
  }
  return trimmed.toLowerCase();
}

/**
 * Parses `Display Name <address@example.org>` or a bare address.
 * The display name is stripped of anything that could break a header.
 */
export function parseAddress(input: string): { displayName?: string; address: string } {
  const match = /^\s*(?:"?([^"<]*?)"?\s*)?<([^>]+)>\s*$/.exec(input);
  if (match) {
    const [, rawName, rawAddress] = match;
    const address = assertValidEmailAddress(rawAddress ?? "", "address");
    const trimmedName = rawName?.trim();
    const displayName = trimmedName
      ? sanitiseHeaderValue(trimmedName, "displayName")
      : undefined;
    return displayName ? { displayName, address } : { address };
  }

  return { address: assertValidEmailAddress(input, "address") };
}

/**
 * Extracts and validates the email address from an inbound `Name <addr>` or
 * bare address header without applying outbound display-name restrictions
 * (such as rejecting RFC 2047 encoded words in sender-supplied display names).
 */
export function extractEmailAddress(input: string): string {
  const match = /<([^<>]+)>\s*$/.exec(input);
  if (match) {
    return assertValidEmailAddress(match[1] ?? "", "address");
  }
  return assertValidEmailAddress(input, "address");
}

export function formatAddress(address: string, displayName?: string): string {
  const safeAddress = assertValidEmailAddress(address, "address");
  if (!displayName) {
    return safeAddress;
  }
  const safeName = sanitiseHeaderValue(displayName, "displayName").replace(/["\\]/g, "");
  return `"${safeName}" <${safeAddress}>`;
}

const HTML_ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
  "/": "&#x2F;",
};

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"'/]/g, (character) => HTML_ESCAPES[character] ?? character);
}

/** Extracts the registrable domain part of an email address, lowercased. */
export function emailDomain(address: string): string {
  const atIndex = address.lastIndexOf("@");
  return atIndex === -1
    ? ""
    : address
        .slice(atIndex + 1)
        .trim()
        .toLowerCase();
}

/** Rejects URLs that are not plain https (or http on localhost during development). */
export function assertSafeHttpUrl(value: string, fieldName: string): string {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new AppError({
      code: "UNSAFE_INPUT",
      message: `"${fieldName}" is not a valid URL.`,
      details: { fieldName },
    });
  }
  if (parsed.username || parsed.password) {
    throw new AppError({
      code: "UNSAFE_INPUT",
      message: `"${fieldName}" must not contain embedded credentials.`,
      details: { fieldName },
    });
  }

  const isLocalhost = parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
  if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && isLocalhost)) {
    throw new AppError({
      code: "UNSAFE_INPUT",
      message: `"${fieldName}" must use https.`,
      details: { fieldName, protocol: parsed.protocol },
    });
  }

  return parsed.toString();
}
