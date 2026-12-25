import { describe, expect, it } from "vitest";

import {
  germanyPackCommandSchema,
  germanyPackOperationFeedback,
  summarizeGermanyPackResult,
} from "@/lib/catalogue/packs/germanyResult";

const preview = "a".repeat(64);

describe("Germany catalogue pack command boundary", () => {
  it("accepts only the two reviewed Germany packs and a hex preview", () => {
    expect(
      germanyPackCommandSchema.parse({ intent: "preview", pack: "germany" })
    ).toEqual({ intent: "preview", pack: "germany" });
    expect(
      germanyPackCommandSchema.parse({
        intent: "apply",
        pack: "germany-postal-rights",
        preview,
      })
    ).toEqual({ intent: "apply", pack: "germany-postal-rights", preview });
    for (const pack of ["liveramp", "core", "unknown"])
      expect(
        germanyPackCommandSchema.safeParse({ intent: "preview", pack }).success
      ).toBe(false);
    expect(
      germanyPackCommandSchema.safeParse({
        intent: "apply",
        pack: "germany",
        preview: "not-a-preview",
      }).success
    ).toBe(false);
  });
});

describe("summarizeGermanyPackResult", () => {
  it("summarizes preview changes without copying the seed payload into the UI shape", () => {
    const result = summarizeGermanyPackResult({
      status: "eligible",
      target: "db-0123456789ab",
      preview,
      changes: {
        create: [
          {
            slug: "az-direct",
            legalName: "Example broker",
            postalAddress: "Example Street 1",
          },
        ],
        preserve: ["existing-broker"],
        templates: [
          { create: { key: "de.postal-suppression" } },
          { preserve: { id: "template-1", key: "de.access" } },
          { blocked: { key: "de.erase", reason: "Occupied by an operator letter" } },
        ],
      },
    });
    expect(result).toEqual({
      status: "eligible",
      target: "db-0123456789ab",
      preview,
      reason: null,
      create: ["az-direct"],
      preserve: ["existing-broker"],
      templates: [
        { key: "de.postal-suppression", outcome: "create", reason: null },
        { key: "de.access", outcome: "preserve", reason: null },
        {
          key: "de.erase",
          outcome: "blocked",
          reason: "Occupied by an operator letter",
        },
      ],
    });
    expect(JSON.stringify(result)).not.toContain("Example Street");
    expect(JSON.stringify(result)).not.toContain("Example broker");
  });

  it("reads applied and no-change result shapes and deduplicates template outcomes", () => {
    const result = summarizeGermanyPackResult({
      status: "applied",
      target: "db-0123456789ab",
      created: ["new-broker"],
      preserve: ["existing-broker"],
      template: { created: "de.postal-suppression" },
      templates: [
        { created: "de.postal-suppression" },
        { preserved: "de.access" },
        { blocked: { key: "de.erase", reason: "Retired locally" } },
      ],
    });
    expect(result.create).toEqual(["new-broker"]);
    expect(result.preserve).toEqual(["existing-broker"]);
    expect(result.templates).toEqual([
      { key: "de.postal-suppression", outcome: "create", reason: null },
      { key: "de.access", outcome: "preserve", reason: null },
      { key: "de.erase", outcome: "blocked", reason: "Retired locally" },
    ]);
  });

  it("fails closed on an unreadable result instead of hiding changes", () => {
    expect(() =>
      summarizeGermanyPackResult({
        status: "eligible",
        changes: { create: [{ legalName: "Missing slug" }] },
      })
    ).toThrowError(expect.objectContaining({ code: "CONFIGURATION_INVALID" }));
    expect(() =>
      summarizeGermanyPackResult({ status: "eligible", preview: "bad" })
    ).toThrowError(expect.objectContaining({ code: "CONFIGURATION_INVALID" }));
  });
});

describe("germanyPackOperationFeedback", () => {
  const base = {
    status: "eligible",
    target: "db-0123456789ab",
    preview,
    reason: null,
    create: [],
    preserve: [],
    templates: [],
  };

  it("requires review of the exact preview and reports blocked templates", () => {
    const feedback = germanyPackOperationFeedback("preview", {
      ...base,
      templates: [{ key: "de.erase", outcome: "blocked", reason: "Retired locally" }],
    });
    expect(feedback.status).toBe("preview");
    expect(feedback.message).toContain("exact preview");
    expect(feedback.message).toContain("blocked");
  });

  it("reports applied, current, stale, and partially blocked outcomes distinctly", () => {
    expect(
      germanyPackOperationFeedback("apply", { ...base, status: "applied" })
    ).toMatchObject({ status: "success" });
    expect(
      germanyPackOperationFeedback("apply", {
        ...base,
        status: "no-changes",
        preview: null,
      })
    ).toMatchObject({ status: "success" });
    expect(
      germanyPackOperationFeedback("apply", {
        ...base,
        status: "stale",
        preview: null,
        reason: "Run a new dry run.",
      })
    ).toEqual({ status: "error", message: "Run a new dry run." });
    const partial = germanyPackOperationFeedback("apply", {
      ...base,
      status: "applied",
      templates: [{ key: "de.erase", outcome: "blocked", reason: "Retired locally" }],
    });
    expect(partial.status).toBe("error");
    expect(partial.message).toContain("applied");
    expect(partial.message).toContain("blocked");
  });
});
