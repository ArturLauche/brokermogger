import type { DeadlinePolicy } from "@/lib/jurisdiction/deadlines";
import { US_CA_STATE_HOLIDAYS_2026_2027 } from "@/lib/jurisdiction/calendars";

/** Primary-source timing review: 2026-09-30. Holiday coverage is deliberately not invented. */
export const GDPR_RESPONSE_POLICY: DeadlinePolicy = {
  version: 1,
  unit: "CALENDAR_MONTHS",
  period: 1,
  startsFrom: "RECEIPT",
  sourceUrl:
    "https://www.edpb.europa.eu/system/files/documents/2023-04/edpb_guidelines_202201_data_subject_rights_access_v2_en.pdf",
  verified: true,
  rollForward: "NEXT_WORKING_DAY",
  calendar: null,
  extension: {
    unit: "CALENDAR_MONTHS",
    period: 2,
    noticeRequired: true,
    conditions:
      "A necessary extension for complexity or number of requests requires reasons and notice within the first month. The extension is not automatic.",
  },
  conditions: [
    "Respond without undue delay. The baseline response period runs from receipt, not draft creation or approval.",
    "End on the corresponding date in the next month, or its last day where that date is absent. A weekend or public holiday moves the target to the next working day.",
    "Identity doubts, clarification and applicable national rules can affect timing. Brokermogger does not infer pauses.",
  ],
  notes:
    "EDPB Guidelines 01/2022, paragraphs 157–161, and GDPR Article 12(3). A country and locality's public holidays need separate verification; calculated dates remain estimates without that coverage.",
};

export const UK_GDPR_RESPONSE_POLICY: DeadlinePolicy = {
  ...GDPR_RESPONSE_POLICY,
  sourceUrl:
    "https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/individual-rights/right-of-access/what-should-we-consider-when-responding-to-a-request/",
  conditions: [
    "The baseline is one calendar month from receipt. Identity or authority information can affect the start, and justified clarification can pause a subject access request.",
    "Use the corresponding date in the next month or its last day, then move a weekend or public holiday to the next working day.",
    "For subject access only, reasonably required clarification about the requested information pauses the clock on the day clarification is requested and resumes it the day after the reply. Same-day clarification still pauses one day; asking about the response format does not pause the clock.",
    "An extension for complexity or multiple requests needs timely notice. Pauses and extensions require an explicit review and are not applied automatically.",
  ],
  notes:
    "ICO response-timing guidance, reviewed on 2026-10-01, including Data (Use and Access) Act 2025 section 76 and the transitional provisions in SI 2026/82. The new timing provisions apply to requests received from 2026-02-05; earlier requests require separate review. Bank-holiday coverage varies within the UK and is not inferred from the account timezone.",
};

export const CCPA_RESPONSE_POLICY: DeadlinePolicy = {
  version: 1,
  unit: "CALENDAR_DAYS",
  period: 45,
  startsFrom: "RECEIPT",
  sourceUrl: "https://oag.ca.gov/privacy/ccpa",
  verified: true,
  rollForward: "NONE",
  calendar: null,
  extension: {
    unit: "CALENDAR_DAYS",
    period: 45,
    noticeRequired: true,
    conditions:
      "A further 45 days requires notice and an explanation within the initial response period.",
  },
  conditions: [
    "Only eligible California residents and covered businesses. Verification and legal exemptions can affect the outcome.",
  ],
  notes:
    "California Attorney General CCPA FAQs for requests to know, delete and correct. This response target is not a promise of deletion.",
};

export const CCPA_OPT_OUT_POLICY: DeadlinePolicy = {
  ...CCPA_RESPONSE_POLICY,
  unit: "BUSINESS_DAYS",
  period: 15,
  calendar: US_CA_STATE_HOLIDAYS_2026_2027,
  extension: null,
  conditions: [
    "Sale or sharing opt-out must be implemented as soon as feasible. It is distinct from deletion.",
  ],
  notes:
    "California Attorney General CCPA opt-out FAQ. The 15-business-day period uses the verified California state holiday calendar for 2026–2027 (sos.ca.gov/state-holidays); dates outside that declared coverage revert to estimated targets.",
};

export const PIPEDA_RESPONSE_POLICY: DeadlinePolicy = {
  version: 1,
  unit: "CALENDAR_DAYS",
  period: 30,
  startsFrom: "RECEIPT",
  sourceUrl: "https://laws-lois.justice.gc.ca/eng/acts/p-8.6/page-2.html",
  verified: true,
  rollForward: "NONE",
  calendar: null,
  extension: {
    unit: "CALENDAR_DAYS",
    period: 30,
    noticeRequired: true,
    conditions:
      "PIPEDA section 8(4) allows an extension of up to 30 additional days if meeting the time limit would unreasonably interfere with the organization's activities, or if time is needed for consultations or conversion to an alternative format, with written notice within the initial 30 days.",
  },
  conditions: [
    "Applies to commercial organizations subject to federal PIPEDA. Substantially similar provincial laws (Quebec Law 25, Alberta PIPA, British Columbia PIPA) may apply instead for intra-provincial matters.",
    "PIPEDA provides statutory rights of access, correction and consent withdrawal; it does not grant a general unconditional erasure right.",
  ],
  notes:
    "PIPEDA section 8(3)–(4) response timing for access requests. Correction and consent withdrawal follow reasonable-time principles; verify provincial scope and legal retention exceptions.",
};
