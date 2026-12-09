import { MAX_IDENTIFIER_VALUE_LENGTH } from "@/lib/profiles/limits";

export const emailIdentifierExample = "alex.old@example.com";
export const phoneIdentifierExample = "+1 (202) 555-0142";

export const emailIdentifierFormat = `Use email addresses a broker may already have, such as a former or alternate address. Each address can have up to ${MAX_IDENTIFIER_VALUE_LENGTH} characters.`;
export const phoneIdentifierFormat =
  "Include the country code if you know it. Use 7 to 40 characters, plus an optional leading +. Digits, spaces, parentheses, periods and hyphens are accepted.";
