/**
 * Supported document languages for privacy request templates.
 *
 * Document language is selectable independently of the app UI language:
 * a user in Germany may write to a US broker in English, or a user with an
 * English UI may write to a French broker in French.
 */

export const SUPPORTED_TEMPLATE_LOCALES = [
  "en",
  "de",
  "fr",
  "es",
  "it",
  "nl",
  "pt",
  "pl",
] as const;

export type TemplateLocale = (typeof SUPPORTED_TEMPLATE_LOCALES)[number];

export interface TemplateLocaleMeta {
  code: TemplateLocale;
  label: string;
  nativeName: string;
  englishName: string;
  /** Honest transparency note; never claims independent legal counsel review. */
  reviewNote: string;
}

export const TEMPLATE_LOCALE_META: Record<TemplateLocale, TemplateLocaleMeta> = {
  en: {
    code: "en",
    label: "English (en)",
    nativeName: "English",
    englishName: "English",
    reviewNote:
      "Maintainer-authored English wording. Not independently reviewed by legal counsel.",
  },
  de: {
    code: "de",
    label: "Deutsch — German (de)",
    nativeName: "Deutsch",
    englishName: "German",
    reviewNote:
      "Localized draft wording (unreviewed translation; not independently reviewed by local legal counsel).",
  },
  fr: {
    code: "fr",
    label: "Français — French (fr)",
    nativeName: "Français",
    englishName: "French",
    reviewNote:
      "Localized draft wording (unreviewed translation; not independently reviewed by local legal counsel).",
  },
  es: {
    code: "es",
    label: "Español — Spanish (es)",
    nativeName: "Español",
    englishName: "Spanish",
    reviewNote:
      "Localized draft wording (unreviewed translation; not independently reviewed by local legal counsel).",
  },
  it: {
    code: "it",
    label: "Italiano — Italian (it)",
    nativeName: "Italiano",
    englishName: "Italian",
    reviewNote:
      "Localized draft wording (unreviewed translation; not independently reviewed by local legal counsel).",
  },
  nl: {
    code: "nl",
    label: "Nederlands — Dutch (nl)",
    nativeName: "Nederlands",
    englishName: "Dutch",
    reviewNote:
      "Localized draft wording (unreviewed translation; not independently reviewed by local legal counsel).",
  },
  pt: {
    code: "pt",
    label: "Português — Portuguese (pt)",
    nativeName: "Português",
    englishName: "Portuguese",
    reviewNote:
      "Localized draft wording (unreviewed translation; not independently reviewed by local legal counsel).",
  },
  pl: {
    code: "pl",
    label: "Polski — Polish (pl)",
    nativeName: "Polski",
    englishName: "Polish",
    reviewNote:
      "Localized draft wording (unreviewed translation; not independently reviewed by local legal counsel).",
  },
};

export function isSupportedTemplateLocale(value: unknown): value is TemplateLocale {
  return (
    typeof value === "string" &&
    (SUPPORTED_TEMPLATE_LOCALES as readonly string[]).includes(value)
  );
}

export function normalizeTemplateLocale(value: unknown): TemplateLocale {
  if (typeof value !== "string") return "en";
  const normalized = value.trim().toLowerCase().slice(0, 2);
  return isSupportedTemplateLocale(normalized) ? normalized : "en";
}

/** Suggest a default document language from country code without forcing it. */
export function defaultTemplateLocaleForCountry(countryCode: string): TemplateLocale {
  switch (countryCode.trim().toUpperCase()) {
    case "DE":
    case "AT":
    case "LI":
    case "CH":
      return "de";
    case "FR":
    case "LU":
      return "fr";
    case "ES":
    case "MX":
    case "AR":
      return "es";
    case "IT":
      return "it";
    case "NL":
    case "BE":
      return "nl";
    case "PT":
    case "BR":
      return "pt";
    case "PL":
      return "pl";
    default:
      return "en";
  }
}
