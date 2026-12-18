import { describe, expect, it } from "vitest";
import {
  expandShippedFallbackKeys,
  isShippedLocalizedGenericKey,
  LOCALIZED_TEMPLATE_LOCALES,
} from "@/lib/templates/locales";
import {
  selectPublishedTemplateCandidate,
  templateScopes,
  type PublishedTemplateCandidate,
} from "@/lib/templates/scopes";

function makeCandidate(
  overrides: Partial<PublishedTemplateCandidate> & {
    id: string;
    key: string;
    locale?: string;
    versionCreatedById?: string | null;
  }
): PublishedTemplateCandidate {
  const locale = overrides.locale ?? "en";
  return {
    id: overrides.id,
    key: overrides.key,
    jurisdictionId: overrides.jurisdictionId ?? null,
    channel: overrides.channel ?? "EMAIL",
    createdById: overrides.createdById ?? null,
    updatedById: overrides.updatedById ?? null,
    hasOperatorPublication: overrides.hasOperatorPublication ?? false,
    updatedAt: overrides.updatedAt ?? new Date("2026-12-01T00:00:00.000Z"),
    versions: overrides.versions ?? [
      {
        id: `${overrides.id}-v1`,
        version: 1,
        locale,
        createdById: overrides.versionCreatedById ?? null,
      },
    ],
  };
}

describe("expandShippedFallbackKeys & isShippedLocalizedGenericKey", () => {
  it("recognizes shipped localized generic keys without matching base or jurisdiction keys", () => {
    expect(isShippedLocalizedGenericKey("generic.access.fr")).toBe(true);
    expect(isShippedLocalizedGenericKey("generic.deletion.pl")).toBe(true);
    expect(isShippedLocalizedGenericKey("generic.suppression.de")).toBe(true);
    expect(isShippedLocalizedGenericKey("generic.access")).toBe(false);
    expect(isShippedLocalizedGenericKey("generic.access.en")).toBe(false);
    expect(isShippedLocalizedGenericKey("de.postal-suppression")).toBe(false);
    expect(isShippedLocalizedGenericKey("operator.access.fr")).toBe(false);
  });

  it("expands generic base fallback keys to include all shipped non-en locales", () => {
    const expanded = expandShippedFallbackKeys(["de.access", "generic.access"]);
    expect(expanded).toContain("de.access");
    expect(expanded).toContain("generic.access");
    for (const locale of LOCALIZED_TEMPLATE_LOCALES) {
      expect(expanded).toContain(`generic.access.${locale}`);
      expect(expanded).not.toContain(`de.access.${locale}`);
    }
  });
});

describe("selectPublishedTemplateCandidate", () => {
  const genericEn = makeCandidate({
    id: "tpl-gen-en",
    key: "generic.access",
    locale: "en",
    updatedAt: new Date("2026-12-01T00:00:00.000Z"),
  });
  const genericFr = makeCandidate({
    id: "tpl-gen-fr",
    key: "generic.access.fr",
    locale: "fr",
    updatedAt: new Date("2026-12-01T00:00:01.000Z"),
  });
  const genericPl = makeCandidate({
    id: "tpl-gen-pl",
    key: "generic.access.pl",
    locale: "pl",
    updatedAt: new Date("2026-12-01T00:00:09.000Z"),
  });
  const deEmailEn = makeCandidate({
    id: "tpl-de-en",
    key: "de.access",
    jurisdictionId: "jur-de",
    channel: "EMAIL",
    locale: "en",
    updatedAt: new Date("2026-12-01T00:00:00.000Z"),
  });
  const dePostalEn = makeCandidate({
    id: "tpl-de-postal",
    key: "de.postal-access",
    jurisdictionId: "jur-de",
    channel: "POSTAL",
    locale: "en",
    updatedAt: new Date("2026-12-01T00:00:00.000Z"),
  });

  it("selects English generic template when locale is omitted, never leaking a newer localized generic template", () => {
    const scopes = templateScopes("jur-fr", "WEB_FORM");
    const result = selectPublishedTemplateCandidate(
      [genericEn, genericFr, genericPl],
      scopes
    );
    expect(result?.template.key).toBe("generic.access");
    expect(result?.version.locale).toBe("en");
  });

  it("selects the requested localized generic template when no more specific scope exists", () => {
    const scopes = templateScopes("jur-fr", "WEB_FORM");
    const result = selectPublishedTemplateCandidate(
      [genericEn, genericFr, genericPl],
      scopes,
      "fr"
    );
    expect(result?.template.key).toBe("generic.access.fr");
    expect(result?.version.locale).toBe("fr");
  });

  it("falls back explicitly to English (not Polish or French) when an unsupported locale is requested", () => {
    const scopes = templateScopes("jur-jp", "WEB_FORM");
    const result = selectPublishedTemplateCandidate(
      [genericEn, genericFr, genericPl],
      scopes,
      "ja"
    );
    expect(result?.template.key).toBe("generic.access");
    expect(result?.version.locale).toBe("en");
  });

  it("preserves jurisdiction and channel specificity over a generic localized template", () => {
    const scopes = templateScopes("jur-de", "POSTAL");
    const genericDe = makeCandidate({
      id: "tpl-gen-de",
      key: "generic.access.de",
      locale: "de",
      updatedAt: new Date("2026-12-02T00:00:00.000Z"),
    });

    // Jurisdiction + POSTAL beats Jurisdiction + EMAIL and Generic localized DE
    const postalResult = selectPublishedTemplateCandidate(
      [genericEn, genericDe, genericPl, deEmailEn, dePostalEn],
      scopes,
      "de"
    );
    expect(postalResult?.template.key).toBe("de.postal-access");

    // Jurisdiction + EMAIL beats Generic localized DE
    const emailResult = selectPublishedTemplateCandidate(
      [genericEn, genericDe, genericPl, deEmailEn],
      templateScopes("jur-de", "EMAIL"),
      "de"
    );
    expect(emailResult?.template.key).toBe("de.access");
  });

  it("preserves operator-authored scoped templates in non-English locales even when locale is omitted", () => {
    const operatorDe = makeCandidate({
      id: "tpl-op-de",
      key: "de.custom-example",
      jurisdictionId: "jur-de",
      channel: "EMAIL",
      locale: "de",
      createdById: "user-maintainer",
      hasOperatorPublication: true,
      versionCreatedById: "user-maintainer",
      updatedAt: new Date("2026-12-03T00:00:00.000Z"),
    });
    const result = selectPublishedTemplateCandidate(
      [genericEn, genericPl, operatorDe],
      templateScopes("jur-de", "POSTAL")
    );
    expect(result?.template.key).toBe("de.custom-example");
    expect(result?.version.locale).toBe("de");
  });

  it("preserves operator overrides in the generic scope over unmodified shipped templates", () => {
    const operatorGeneric = makeCandidate({
      id: "tpl-op-gen",
      key: "operator.access",
      jurisdictionId: null,
      channel: "EMAIL",
      locale: "en",
      createdById: "user-maintainer",
      hasOperatorPublication: true,
      versionCreatedById: "user-maintainer",
      updatedAt: new Date("2026-12-05T00:00:00.000Z"),
    });
    const result = selectPublishedTemplateCandidate(
      [genericEn, genericFr, genericPl, operatorGeneric],
      templateScopes("jur-fr", "EMAIL")
    );
    expect(result?.template.key).toBe("operator.access");
  });

  it("returns null rather than leaking an unrelated shipped localized generic template when English is absent", () => {
    const result = selectPublishedTemplateCandidate(
      [genericPl, genericFr],
      templateScopes("jur-us", "EMAIL"),
      "en"
    );
    expect(result).toBeNull();
  });
});
