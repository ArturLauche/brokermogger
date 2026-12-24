/**
 * ZA POPIA commencement evidence (option A of the ZA design review).
 *
 * Proclamation R.21 of 2020 (GG 43461) commenced the POPIA sections this pack
 * cites on 1 July 2020, but the seed intentionally keeps effectiveFrom at
 * 2021-07-01 as a conservative compatibility date: a back-dated correction is
 * unrepresentable under the current engine/D1 selection semantics and remains
 * blocked pending legal/maintainer design. These tests pin the evidence note
 * only; they do not assert that a legal review happened.
 */
import { describe, expect, it } from "vitest";

import { LEGAL_RULES } from "@/prisma/seeds/data/legal-rules";

const PROCLAMATION_R21_URL =
  "https://inforegulator.org.za/wp-content/uploads/2020/07/20200622-gg43461-rg11136-pr21-POPIAsections.pdf";

function zaPopiaVersion() {
  const rule = LEGAL_RULES.find((row) => row.key === "za-popia-data-subject-rights");
  expect(rule, "za-popia-data-subject-rights seed is missing").toBeDefined();
  expect(rule!.jurisdictionCode).toBe("ZA");
  expect(rule!.basis).toBe("STATUTORY");
  expect(rule!.frameworkKey).toBe("za-popia");
  expect(rule!.versions).toHaveLength(1);
  return rule!.versions[0]!;
}

describe("ZA POPIA commencement evidence note", () => {
  it("cites the verified Proclamation R.21 of 2020 PDF and preserves existing sources", () => {
    const urls = zaPopiaVersion().additionalSources.map((source) => source.url);
    expect(urls).toContain(PROCLAMATION_R21_URL);
    expect(urls).toContain("https://inforegulator.org.za/");
  });

  it("keeps effectiveFrom at the conservative 2021-07-01 compatibility date", () => {
    expect(zaPopiaVersion().effectiveFrom).toBe("2021-07-01T00:00:00.000Z");
  });

  it("records the R.21/GG 43461 commencement split and the cited sections in changeNotes", () => {
    const notes = zaPopiaVersion().changeNotes;
    expect(notes).toMatch(/R\.21/);
    expect(notes).toMatch(/GG 43461/);
    expect(notes).toMatch(/1 July 2020/);
    expect(notes).toMatch(/30 June 2021/);
    expect(notes).toMatch(/11\(2\)\(b\)/);
    expect(notes).toMatch(/23/);
    expect(notes).toMatch(/24/);
    expect(notes).toMatch(/69/);
  });

  it("states the conservative date is pending review and no back-dated correction is made", () => {
    const notes = zaPopiaVersion().changeNotes;
    expect(notes).toMatch(/conservative/i);
    expect(notes).toMatch(/pending legal\/maintainer review/i);
    expect(notes).toMatch(/no back-dated correction/i);
    expect(notes).toMatch(/unverified/i);
  });

  it("keeps LOW confidence and the legal-review flag", () => {
    const version = zaPopiaVersion();
    expect(version.confidence).toBe("LOW");
    expect(version.requiresLegalReview).toBe(true);
  });

  it("does not reset review freshness with the evidence capture", () => {
    const version = zaPopiaVersion();
    // Shared REVIEWED_AT/REVIEWED_BY values; the evidence note must not imply
    // a fresh legal review.
    expect(version.lastReviewedAt).toBe("2026-12-18T00:00:00.000Z");
    expect(version.reviewedBy).toBe("Brokermogger maintainers, unreviewed by counsel");
  });
});
