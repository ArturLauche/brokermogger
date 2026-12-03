import { describe, expect, it } from "vitest";

import {
  maskEmail,
  maskIdentifier,
  maskName,
  maskPhone,
  maskPostalAddress,
} from "@/lib/security/masking";

describe("masking helpers", () => {
  it("redacts postal addresses without exposing house numbers, postcodes or oversized suffixes", () => {
    expect(maskPostalAddress("123 Main St")).toBe("******");
    expect(maskPostalAddress("123 Main St, 10001 New York")).toBe(
      "******, ***** New York"
    );
    expect(maskPostalAddress("123 Main St, Berlin")).toBe("******, Berlin");
    expect(maskPostalAddress("123 Main St, Very Long District Name Exceeding Cap")).toBe(
      "******"
    );
    expect(maskPostalAddress("1234")).toBe("****");
  });

  it("masks email, phone, name and generic identifiers consistently", () => {
    expect(maskEmail("alex@example.org")).toBe("a***@e******.org");
    expect(maskPhone("+1 (555) 123-4567")).toBe("+*******4567");
    expect(maskName("Alex Morgan")).toBe("A*** M*****");
    expect(maskIdentifier("POSTAL_ADDRESS", "45 Oak Rd, 90210 Beverly")).toBe(
      "******, ***** Beverly"
    );
  });
});
