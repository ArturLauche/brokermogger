import { describe, expect, it } from "vitest";
import { profileInputSchema } from "@/lib/profiles/validation";

const profile = {
  displayName: "My profile",
  legalName: "Alex Sample",
  contactEmail: "alex@example.org",
  residencyConfirmed: true,
};

describe("profile locations", () => {
  it.each([
    ["CA", "Québec", "QC"],
    ["CA", "CAN.QC", "QC"],
    ["US", "USA.CA", "CA"],
    ["CA", "", null],
    ["CA", null, null],
    ["DE", "Bavaria", "Bavaria"],
  ])("normalizes %s / %s for storage", (countryCode, region, expected) => {
    expect(profileInputSchema.parse({ ...profile, countryCode, region }).region).toBe(
      expected
    );
  });

  it.each([
    ["CA", "XX"],
    ["US", "QC"],
    ["US", ""],
  ])("links an invalid %s subdivision to the region field", (countryCode, region) => {
    const result = profileInputSchema.safeParse({ ...profile, countryCode, region });
    expect(result.error?.issues[0]?.path).toEqual(["region"]);
  });
});
