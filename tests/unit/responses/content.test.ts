import { describe, expect, it } from "vitest";

import { correspondenceText } from "@/lib/responses/content";

/**
 * HTML compatibility slice for the correspondenceText parity oracle.
 * Implements fixture rows PC1-PC3 (positive controls) and the H1/H2 wrapper
 * input-guard boundary pair (layer L-WRAP-IN) from the accepted HTML fixture
 * design (FIXTURE-DESIGN-V2.md §4-PC, §4-H). All five rows are INV-class:
 * wrapper-level and candidate-independent. The exact converter outputs they
 * reference (A1, E2b trailing-slash) carry preliminary P1/P2 probe evidence
 * pending the gate-G3 real-module baseline under the repo Node pin.
 */

// Guard messages from lib/responses/content.ts:26-36. The two messages are
// disjoint, so message identity proves which guard layer fired.
const INPUT_GUARD_MESSAGE = /This reply exceeds the automatic import limit/;
const OUTPUT_GUARD_MESSAGE = /The converted reply exceeds the automatic import limit/;

describe("correspondenceText HTML compatibility slice", () => {
  it("PC1: mutated A1 expectation fails while the true output passes", () => {
    const html = "<div><p>Hello <b>bold <i>both</i></b> world</p></div>";
    const output = correspondenceText({ text: null, html });
    // The unmutated A1 expectation passes, and the deliberately mutated
    // expectation must not match: the oracle discriminates output drift.
    expect(output).toBe("Hello bold both world");
    expect(output).not.toBe("Hello bold both world!");
  });

  it("PC2: trailing-slash mutant defeats E2 suppression; bracket form appears", () => {
    const html = '<a href="https://example.org/">https://example.org</a>';
    const output = correspondenceText({ text: null, html });
    // hideLinkHrefIfSameAsText compares exactly, so the trailing slash defeats
    // suppression: E2's exact expectation must fail on this input, and the
    // href must appear in bracket form instead.
    expect(output).not.toBe("https://example.org");
    expect(output).toContain("[https://example.org/]");
  });

  it("PC3: off-by-one mutant fails H4 pass-assertion, passes H3 throw-assertion", () => {
    const mutant = { text: "a".repeat(100_001), html: null };
    const act = () => correspondenceText(mutant);
    // H3 throw-assertion passes: untrimmed text length 100_001 exceeds 100_000.
    expect(act).toThrowError(INPUT_GUARD_MESSAGE);
    expect(act).toThrow(expect.objectContaining({ code: "VALIDATION_FAILED" }));
    // H4's pass-assertion (a 100_000-length return) must fail on the mutant.
    expect(() => expect(correspondenceText(mutant)).toHaveLength(100_000)).toThrow();
  });

  it("H1: 2_000_000 html chars pass L-WRAP-IN and trip the L-WRAP-OUT guard", () => {
    // "<p>" + "a"*(2_000_000-7) + "</p>" is exactly 2_000_000 chars: the strict
    // `>` input guard passes, conversion runs, and the ~2M-char output trips
    // the output guard. Message identity proves which layer fired.
    const html = `<p>${"a".repeat(2_000_000 - 7)}</p>`;
    expect(html).toHaveLength(2_000_000);
    const act = () => correspondenceText({ text: null, html });
    expect(act).toThrowError(OUTPUT_GUARD_MESSAGE);
    expect(act).toThrow(expect.objectContaining({ code: "VALIDATION_FAILED" }));
  });

  it("H2: 2_000_001 html chars are refused by L-WRAP-IN before conversion", () => {
    const html = `<p>${"a".repeat(2_000_001 - 7)}</p>`;
    expect(html).toHaveLength(2_000_001);
    const act = () => correspondenceText({ text: null, html });
    // The input-guard message (not the output-guard message) proves the input
    // guard fired before any conversion ran.
    expect(act).toThrowError(INPUT_GUARD_MESSAGE);
    expect(act).toThrow(expect.objectContaining({ code: "VALIDATION_FAILED" }));
  });
});
