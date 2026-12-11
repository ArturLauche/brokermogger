import { describe, expect, it } from "vitest";
import { formatMagicLinkExpiry } from "@/lib/auth/magicLinkExpiry";

describe("formatMagicLinkExpiry", () => {
  it("renders the valid minimum TTL as a singular minute", () => {
    expect(formatMagicLinkExpiry(60)).toBe("1 minute");
  });

  it("keeps values below ninety seconds at one minute", () => {
    expect(formatMagicLinkExpiry(89)).toBe("1 minute");
  });

  it("rounds ninety seconds up to two minutes", () => {
    expect(formatMagicLinkExpiry(90)).toBe("2 minutes");
  });

  it("renders the default fifteen minute lifetime", () => {
    expect(formatMagicLinkExpiry(900)).toBe("15 minutes");
  });

  it("renders eleven minutes in the plural", () => {
    expect(formatMagicLinkExpiry(660)).toBe("11 minutes");
  });

  it("renders the maximum TTL as sixty minutes", () => {
    expect(formatMagicLinkExpiry(3600)).toBe("60 minutes");
  });
});
