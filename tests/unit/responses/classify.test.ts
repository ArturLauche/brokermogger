import { describe, expect, it } from "vitest";
import { suggestClassification } from "@/lib/responses/classify";

describe("suggestClassification", () => {
  it("classifies verification requests across English and EU phrasings", () => {
    expect(suggestClassification("Please click the link to verify your request.")).toBe(
      "VERIFICATION_REQUESTED"
    );
    expect(suggestClassification("Bitte lassen Sie uns Ihre Identität bestätigen.")).toBe(
      "VERIFICATION_REQUESTED"
    );
    expect(
      suggestClassification("Merci de vérifier votre identité avant traitement.")
    ).toBe("VERIFICATION_REQUESTED");
  });

  it("classifies partial completion and legal retention caveats", () => {
    expect(
      suggestClassification(
        "Your request was partially fulfilled; some records cannot be deleted due to statutory retention."
      )
    ).toBe("PARTIALLY_COMPLETED");
    expect(
      suggestClassification(
        "You have been suppressed from marketing lists but retained for billing compliance."
      )
    ).toBe("PARTIALLY_COMPLETED");
  });

  it("classifies rejections without confusing them with completion", () => {
    expect(suggestClassification("We have not deleted your data.")).toBe("REJECTED");
    expect(
      suggestClassification("We are unable to locate any matching account to verify.")
    ).toBe("REJECTED");
    expect(
      suggestClassification("Your request has been declined under a statutory exemption.")
    ).toBe("REJECTED");
  });

  it("classifies confirmed completion and opt-out suppression, but not future promises", () => {
    expect(
      suggestClassification("You have been opted out of the sale of personal data.")
    ).toBe("CONFIRMED_COMPLETED");
    expect(
      suggestClassification("Your email has been added to our suppression list.")
    ).toBe("CONFIRMED_COMPLETED");
    expect(
      suggestClassification(
        "We have received your privacy request and your data will be deleted within 30 days."
      )
    ).toBe("AUTO_ACKNOWLEDGEMENT");
  });

  it("does not mistake pending, negated, or ambiguous responses for completion", () => {
    expect(
      suggestClassification(
        "We received your request. You will be opted out of the sale of your personal information."
      )
    ).toBe("AUTO_ACKNOWLEDGEMENT");
    expect(
      suggestClassification("You have not been added to our suppression list.")
    ).toBe("UNCLEAR");
    expect(
      suggestClassification("Your request has been processed and is pending review.")
    ).toBe("UNCLEAR");
  });

  it("classifies acknowledgements, extensions, and out-of-scope bounces conservatively", () => {
    expect(
      suggestClassification(
        "Your ticket number is #4812. We will respond within 30 calendar days."
      )
    ).toBe("AUTO_ACKNOWLEDGEMENT");
    expect(
      suggestClassification(
        "We require an extension of up to 30 days to process your request."
      )
    ).toBe("AUTO_ACKNOWLEDGEMENT");
    expect(
      suggestClassification(
        "Delivery Status Notification (Failure) from Mailer-Daemon: mailbox unavailable."
      )
    ).toBe("OUT_OF_SCOPE");
    expect(suggestClassification("Thank you for contacting us.")).toBe("UNCLEAR");
  });

  it("bounds scan length cleanly on oversized messages", () => {
    const padding = "x".repeat(30_000);
    expect(suggestClassification(`${padding} We have deleted your data.`)).toBe(
      "UNCLEAR"
    );
    expect(suggestClassification(`We have deleted your data. ${padding}`)).toBe(
      "CONFIRMED_COMPLETED"
    );
  });
});
