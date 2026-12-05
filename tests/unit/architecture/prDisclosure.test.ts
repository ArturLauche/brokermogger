import { describe, expect, it } from "vitest";

import { checkPrDisclosure } from "../../../scripts/pr-disclosure/check";

describe("pull request agent disclosure", () => {
  it("accepts a complete disclosure", () => {
    const report = checkPrDisclosure(
      [
        "Model: gpt-5.1-codex",
        "Agent: Codex CLI 1.2",
        "Scope: lib/requests and its tests",
        "Human review: yes",
      ].join("\n")
    );
    expect(report.issues).toEqual([]);
  });

  it("accepts an honestly unknown slug with a reason", () => {
    const report = checkPrDisclosure(
      "Model: unknown (the harness does not report a slug)\nScope: docs only"
    );
    expect(report.issues).toEqual([]);
  });

  it("rejects a missing model or scope", () => {
    const report = checkPrDisclosure("Agent: some harness\n");
    expect(report.issues).toEqual(["Model: is required", "Scope: is required"]);
  });

  it("rejects an unknown slug without a reason", () => {
    const report = checkPrDisclosure("Model: unknown\nScope: something changed");
    expect(report.issues).toEqual([
      "Model: unknown needs a reason, for example `Model: unknown (slug not reported)`",
    ]);
  });

  it("rejects a friendly model name with spaces", () => {
    const report = checkPrDisclosure("Model: GPT 5.1 Codex\nScope: something changed");
    expect(report.issues).toEqual([
      "Model: must be one slug token, or `unknown` with a reason",
    ]);
  });
});
