/**
 * Primary-source legal rule packs for Switzerland, Canadian provincial
 * private-sector statutes (Quebec, Alberta, British Columbia), New Zealand,
 * Mexico, Argentina, South Africa, Japan, and South Korea.
 *
 * Pure data: no database access, no runtime side effects. Every version carries
 * a primary statutory or regulator URL, explicit scope limits, LOW confidence,
 * and `requiresLegalReview: true`.
 */
import type { LegalRuleSeed } from "./legal-rules";

const REVIEWED_AT = "2026-12-18T00:00:00.000Z";
const REVIEWED_BY = "Brokermogger maintainers, unreviewed by counsel";
const INITIAL_CHANGE_NOTES =
  "Initial primary-source statutory pack. Requires independent counsel review for sector exemptions and territorial scope.";

const STANDARD_CLAUSES = [
  "request-identification",
  "legal-basis",
  "identifier-list",
  "scope-limitation",
  "verification-minimisation",
  "confirmation-request",
  "household-consent-statement",
] as const;

export function createGlobalPrivacyPacks(): LegalRuleSeed[] {
  return [
    // -----------------------------------------------------------------------
    // Switzerland — FADP (SR 235.1)
    // -----------------------------------------------------------------------
    {
      jurisdictionCode: "CH",
      key: "ch-fadp-access",
      basis: "STATUTORY",
      frameworkKey: "ch-fadp",
      lawName: "Federal Act on Data Protection (FADP / DSG / LPD, SR 235.1)",
      shortName: "Swiss FADP access right",
      description:
        "Right to obtain confirmation of whether personal data is being processed and access to the personal data and source information under Art. 25 FADP.",
      isActive: true,
      versions: [
        {
          version: 1,
          status: "PUBLISHED",
          supportedRequestTypes: ["ACCESS", "FOLLOW_UP", "FINAL_REMINDER", "ESCALATION"],
          legalBasisText:
            "Article 25 of the Swiss Federal Act on Data Protection (FADP, SR 235.1), which entitles any person to request information from the controller on whether personal data concerning them is being processed and to receive the statutory information needed to assert their rights",
          deadlineDays: 30,
          deadlineRule: {
            policy: {
              version: 1,
              sourceUrl: "https://www.fedlex.admin.ch/eli/cc/2022/491/en",
              rollForward: "NONE",
              conditions: [],
              unit: "CALENDAR_DAYS",
              period: 30,
              startsFrom: "RECEIPT",
              calendar: null,
              extension: null,
              verified: true,
              notes:
                "Article 18 of the Data Protection Ordinance (DPO, SR 235.11) sets a 30-day response period from receipt; if information cannot be provided within 30 days, the controller must notify the requester and state when it will be provided.",
            },
            baseDays: 30,
            dayType: "CALENDAR",
            startsFrom: "receipt of the request",
            extension: {
              possible: true,
              additionalDays: null,
              maxTotalDays: null,
              noticeRequired: true,
              conditions: [
                "Under Art. 18(2) DPO, if the controller cannot provide the information within 30 days, it must inform the data subject and state the expected timeframe.",
              ],
            },
            conditions: [
              "Restrictions or deferrals may apply under Art. 26 FADP (overriding third-party or controller interests, statutory secrecy).",
            ],
            verified: true,
            notes:
              "30 calendar days from receipt under Art. 18 DPO; controller notice is required if delayed.",
          },
          verificationRequirements: {
            identityVerificationExpected: true,
            governmentIdExpected: false,
            accountRequired: false,
            authorisedAgentSupported: null,
            notarisationExpected: false,
            dataMinimisationNote:
              "Provide only identifiers proportionate to locating the record. Do not send a government ID unless the controller demonstrates a specific necessity.",
          },
          escalationPath:
            "If the controller does not respond or refuses without valid grounds, the individual may notify the Federal Data Protection and Information Commissioner (FDPIC) or pursue civil remedies under Art. 32 FADP. The individual decides whether to escalate.",
          escalationAuthority:
            "Federal Data Protection and Information Commissioner (FDPIC)",
          escalationUrl: "https://www.edoeb.admin.ch/",
          templateClauses: [...STANDARD_CLAUSES],
          riskNotes:
            "Applies to private controllers processing personal data with effects in Switzerland (Art. 3 FADP). Cantonal public bodies are governed by cantonal laws. Exceptions in Art. 26 FADP may restrict disclosure. Not reviewed by counsel.",
          requiresLegalReview: true,
          confidence: "LOW",
          sourceUrl: "https://www.fedlex.admin.ch/eli/cc/2022/491/en",
          sourceTitle:
            "Fedlex, Federal Act on Data Protection (FADP) of 25 September 2020 (SR 235.1)",
          additionalSources: [
            {
              title: "Fedlex, Ordinance on Data Protection (DPO, SR 235.11)",
              url: "https://www.fedlex.admin.ch/eli/cc/2022/568/en",
            },
            {
              title: "Federal Data Protection and Information Commissioner (FDPIC)",
              url: "https://www.edoeb.admin.ch/",
            },
          ],
          lastReviewedAt: REVIEWED_AT,
          reviewedBy: REVIEWED_BY,
          effectiveFrom: "2023-09-01T00:00:00.000Z",
          changeNotes: INITIAL_CHANGE_NOTES,
        },
      ],
    },
    {
      jurisdictionCode: "CH",
      key: "ch-fadp-personality-rights",
      basis: "STATUTORY",
      frameworkKey: "ch-fadp",
      lawName: "Federal Act on Data Protection (FADP / DSG / LPD, SR 235.1)",
      shortName: "Swiss FADP rectification, deletion & objection",
      description:
        "Rectification of inaccurate data (Art. 32(1) FADP), objection to processing or disclosure to third parties, and deletion where processing infringes personality rights without justification (Arts. 30–32 FADP).",
      isActive: true,
      versions: [
        {
          version: 1,
          status: "PUBLISHED",
          supportedRequestTypes: [
            "CORRECTION",
            "DELETION",
            "OBJECTION",
            "OPT_OUT",
            "SUPPRESSION",
            "CONSENT_WITHDRAWAL",
            "FOLLOW_UP",
            "FINAL_REMINDER",
            "ESCALATION",
          ],
          legalBasisText:
            "Articles 30 to 32 of the Swiss Federal Act on Data Protection (FADP, SR 235.1), which protect against unlawful breaches of personality rights, allow individuals to object to processing or disclosure to third parties, and provide for rectification or erasure where no overriding justification applies",
          deadlineDays: null,
          deadlineRule: {
            policy: {
              version: 1,
              sourceUrl: "https://www.fedlex.admin.ch/eli/cc/2022/491/en",
              rollForward: "NONE",
              conditions: [],
              unit: "NONE",
              period: null,
              startsFrom: "RECEIPT",
              calendar: null,
              extension: null,
              verified: false,
              notes:
                "The FADP does not set a fixed statutory day count for rectification, objection or deletion requests outside Art. 25 access; Brokermogger does not assert a statutory deadline.",
            },
            baseDays: null,
            dayType: "CALENDAR",
            startsFrom: "receipt of the request",
            extension: {
              possible: false,
              additionalDays: null,
              maxTotalDays: null,
              noticeRequired: false,
              conditions: [],
            },
            conditions: [
              "Private controllers may rely on overriding private or public interests or statutory obligations under Art. 31 FADP.",
            ],
            verified: false,
            notes:
              "No fixed statutory day count is claimed for non-access FADP rights; courtesy follow-ups are used.",
          },
          verificationRequirements: {
            identityVerificationExpected: true,
            governmentIdExpected: false,
            accountRequired: false,
            authorisedAgentSupported: null,
            notarisationExpected: false,
            dataMinimisationNote:
              "Provide only identifiers needed to match the record. Do not attach an identity document unless proportionate and specifically required.",
          },
          escalationPath:
            "Unresolved disputes over personality rights, rectification or deletion may be raised with the FDPIC or brought before a Swiss civil court under Art. 32 FADP. The individual decides whether to escalate.",
          escalationAuthority:
            "Federal Data Protection and Information Commissioner (FDPIC)",
          escalationUrl: "https://www.edoeb.admin.ch/",
          templateClauses: [
            ...STANDARD_CLAUSES,
            "direct-marketing-objection",
            "consent-withdrawal",
          ],
          riskNotes:
            "Under Swiss law, deletion and objection against private controllers depend on whether processing breaches personality rights without justification under Art. 31 FADP. Outcomes are not guaranteed. Not reviewed by counsel.",
          requiresLegalReview: true,
          confidence: "LOW",
          sourceUrl: "https://www.fedlex.admin.ch/eli/cc/2022/491/en",
          sourceTitle:
            "Fedlex, Federal Act on Data Protection (FADP) of 25 September 2020 (SR 235.1)",
          additionalSources: [
            {
              title: "Federal Data Protection and Information Commissioner (FDPIC)",
              url: "https://www.edoeb.admin.ch/",
            },
          ],
          lastReviewedAt: REVIEWED_AT,
          reviewedBy: REVIEWED_BY,
          effectiveFrom: "2023-09-01T00:00:00.000Z",
          changeNotes: INITIAL_CHANGE_NOTES,
        },
      ],
    },

    // -----------------------------------------------------------------------
    // Canada — Quebec (Law 25 / Private Sector Act, CQLR c P-39.1)
    // -----------------------------------------------------------------------
    {
      jurisdictionCode: "CA-QC",
      key: "ca-qc-private-sector-rights",
      basis: "STATUTORY",
      frameworkKey: "ca-qc-law25",
      lawName:
        "Act respecting the protection of personal information in the private sector (CQLR c P-39.1, as amended by Law 25)",
      shortName: "Quebec Law 25 (Private Sector Act)",
      description:
        "Access, rectification, cessation of dissemination / de-indexation (conditional), and consent withdrawal for Quebec residents against private-sector enterprises.",
      isActive: true,
      versions: [
        {
          version: 1,
          status: "PUBLISHED",
          supportedRequestTypes: [
            "ACCESS",
            "CORRECTION",
            "DELETION",
            "SUPPRESSION",
            "CONSENT_WITHDRAWAL",
            "FOLLOW_UP",
            "FINAL_REMINDER",
            "ESCALATION",
          ],
          legalBasisText:
            "sections 27, 28, 28.1 and 32 of the Quebec Act respecting the protection of personal information in the private sector (CQLR c P-39.1, as amended by Law 25), providing rights of access, rectification, cessation of dissemination or de-indexation where statutory conditions are met, and consent withdrawal",
          deadlineDays: 30,
          deadlineRule: {
            policy: {
              version: 1,
              sourceUrl: "https://www.legisquebec.gouv.qc.ca/en/document/cs/p-39.1",
              rollForward: "NONE",
              conditions: [],
              unit: "CALENDAR_DAYS",
              period: 30,
              startsFrom: "RECEIPT",
              calendar: null,
              extension: null,
              verified: true,
              notes:
                "Section 32 requires the enterprise to respond in writing not later than 30 days after the date of receipt of a written access or rectification request.",
            },
            baseDays: 30,
            dayType: "CALENDAR",
            startsFrom: "receipt of the written request",
            extension: {
              possible: false,
              additionalDays: null,
              maxTotalDays: null,
              noticeRequired: false,
              conditions: [],
            },
            conditions: [
              "Cessation of dissemination and de-indexation under s. 28.1 apply only when dissemination contravenes the law or a court order, or causes serious injury to reputation or privacy.",
              "Federal undertakings in Quebec may remain subject to federal PIPEDA instead.",
            ],
            verified: true,
            notes:
              "30 calendar days from receipt under s. 32 for written access and rectification requests.",
          },
          verificationRequirements: {
            identityVerificationExpected: true,
            governmentIdExpected: false,
            accountRequired: false,
            authorisedAgentSupported: null,
            notarisationExpected: false,
            dataMinimisationNote:
              "Section 30 requires proof of identity for access or rectification; start with matching contact details and avoid sending government ID unless strictly necessary.",
          },
          escalationPath:
            "If an enterprise refuses or fails to respond within 30 days, the individual may apply for review to the Commission d'accès à l'information du Québec (CAI). The individual decides whether to escalate.",
          escalationAuthority: "Commission d'accès à l'information du Québec (CAI)",
          escalationUrl: "https://www.cai.gouv.qc.ca/",
          templateClauses: [...STANDARD_CLAUSES, "consent-withdrawal"],
          riskNotes:
            "Applies to private-sector enterprises carrying on an enterprise in Quebec; federally regulated businesses are covered by PIPEDA. De-indexation and deletion under s. 28.1 are conditional on statutory criteria. Not reviewed by counsel.",
          requiresLegalReview: true,
          confidence: "LOW",
          sourceUrl: "https://www.legisquebec.gouv.qc.ca/en/document/cs/p-39.1",
          sourceTitle:
            "LégisQuébec, Act respecting the protection of personal information in the private sector (CQLR c P-39.1)",
          additionalSources: [
            {
              title: "Commission d'accès à l'information du Québec (CAI)",
              url: "https://www.cai.gouv.qc.ca/",
            },
          ],
          lastReviewedAt: REVIEWED_AT,
          reviewedBy: REVIEWED_BY,
          effectiveFrom: "2023-09-22T00:00:00.000Z",
          changeNotes: INITIAL_CHANGE_NOTES,
        },
      ],
    },

    // -----------------------------------------------------------------------
    // Canada — Alberta (PIPA, SA 2003, c P-6.5)
    // -----------------------------------------------------------------------
    {
      jurisdictionCode: "CA-AB",
      key: "ca-ab-pipa-rights",
      basis: "STATUTORY",
      frameworkKey: "ca-ab-pipa",
      lawName: "Personal Information Protection Act (Alberta, SA 2003, c P-6.5)",
      shortName: "Alberta PIPA",
      description:
        "Access, correction and consent withdrawal under Alberta's private-sector privacy statute. Does not provide a general statutory right to erasure.",
      isActive: true,
      versions: [
        {
          version: 1,
          status: "PUBLISHED",
          supportedRequestTypes: [
            "ACCESS",
            "CORRECTION",
            "CONSENT_WITHDRAWAL",
            "FOLLOW_UP",
            "FINAL_REMINDER",
            "ESCALATION",
          ],
          legalBasisText:
            "sections 9, 24, 25 and 28 of the Alberta Personal Information Protection Act (SA 2003, c P-6.5), providing rights to request access to personal information, request correction of errors or omissions, and withdraw or vary consent on reasonable notice",
          deadlineDays: 45,
          deadlineRule: {
            policy: {
              version: 1,
              sourceUrl: "https://oipc.ab.ca/legislation/pipa/",
              rollForward: "NONE",
              conditions: [],
              unit: "CALENDAR_DAYS",
              period: 45,
              startsFrom: "RECEIPT",
              calendar: null,
              extension: {
                unit: "CALENDAR_DAYS",
                period: 30,
                noticeRequired: true,
                conditions:
                  "Section 31 permits an extension of up to 30 additional days (or longer with Commissioner permission) with written notice to the applicant.",
              },
              verified: true,
              notes:
                "Section 28 requires a response not later than 45 days from receipt of a written access or correction request, extendable by 30 days under s. 31.",
            },
            baseDays: 45,
            dayType: "CALENDAR",
            startsFrom: "receipt of the written request",
            extension: {
              possible: true,
              additionalDays: 30,
              maxTotalDays: 75,
              noticeRequired: true,
              conditions: [
                "An organisation may extend for up to 30 days under s. 31 where meeting the limit would unreasonably interfere with operations or third-party consultation is required.",
              ],
            },
            conditions: [
              "Applies to private-sector organisations in Alberta; federally regulated entities and interprovincial transfers may fall under PIPEDA.",
              "Does not create a general standalone deletion right.",
            ],
            verified: true,
            notes: "45 calendar days under s. 28, extendable by 30 days under s. 31.",
          },
          verificationRequirements: {
            identityVerificationExpected: true,
            governmentIdExpected: false,
            accountRequired: false,
            authorisedAgentSupported: null,
            notarisationExpected: false,
            dataMinimisationNote:
              "Provide only identifiers necessary to verify identity and locate the record.",
          },
          escalationPath:
            "If an organisation refuses access or correction or misses the statutory deadline, the individual may request a review by the Office of the Information and Privacy Commissioner of Alberta (OIPC AB). The individual decides whether to escalate.",
          escalationAuthority:
            "Office of the Information and Privacy Commissioner of Alberta (OIPC)",
          escalationUrl: "https://oipc.ab.ca/",
          templateClauses: [...STANDARD_CLAUSES, "consent-withdrawal"],
          riskNotes:
            "Alberta PIPA applies to private-sector organisations in Alberta and does not establish a general erasure right. Federally regulated organisations remain subject to PIPEDA. Not reviewed by counsel.",
          requiresLegalReview: true,
          confidence: "LOW",
          sourceUrl: "https://oipc.ab.ca/legislation/pipa/",
          sourceTitle:
            "OIPC Alberta, Personal Information Protection Act (SA 2003, c P-6.5)",
          additionalSources: [
            {
              title: "Office of the Information and Privacy Commissioner of Alberta",
              url: "https://oipc.ab.ca/",
            },
          ],
          lastReviewedAt: REVIEWED_AT,
          reviewedBy: REVIEWED_BY,
          effectiveFrom: "2004-01-01T00:00:00.000Z",
          changeNotes: INITIAL_CHANGE_NOTES,
        },
      ],
    },

    // -----------------------------------------------------------------------
    // Canada — British Columbia (PIPA, SBC 2003, c 63)
    // -----------------------------------------------------------------------
    {
      jurisdictionCode: "CA-BC",
      key: "ca-bc-pipa-rights",
      basis: "STATUTORY",
      frameworkKey: "ca-bc-pipa",
      lawName: "Personal Information Protection Act (British Columbia, SBC 2003, c 63)",
      shortName: "British Columbia PIPA",
      description:
        "Access, correction and consent withdrawal under British Columbia's private-sector privacy statute. Does not provide a general statutory right to erasure.",
      isActive: true,
      versions: [
        {
          version: 1,
          status: "PUBLISHED",
          supportedRequestTypes: [
            "ACCESS",
            "CORRECTION",
            "CONSENT_WITHDRAWAL",
            "FOLLOW_UP",
            "FINAL_REMINDER",
            "ESCALATION",
          ],
          legalBasisText:
            "sections 9, 23, 24 and 29 of the British Columbia Personal Information Protection Act (SBC 2003, c 63), providing rights to request access to personal information, request correction of errors or omissions, and withdraw consent on reasonable notice",
          deadlineDays: 30,
          deadlineRule: {
            policy: {
              version: 1,
              sourceUrl:
                "https://www.bclaws.gov.bc.ca/civix/document/id/complete/statreg/03063_01",
              rollForward: "NONE",
              conditions: [],
              unit: "BUSINESS_DAYS",
              period: 30,
              startsFrom: "RECEIPT",
              calendar: null,
              extension: {
                unit: "BUSINESS_DAYS",
                period: 30,
                noticeRequired: true,
                conditions:
                  "Section 31 permits an extension of up to 30 additional business days with written notice to the applicant.",
              },
              verified: true,
              notes:
                "Section 29 requires a response not later than 30 business days after receipt of a written request; statutory holidays in BC are not modelled automatically.",
            },
            baseDays: 30,
            dayType: "BUSINESS",
            startsFrom: "receipt of the written request",
            extension: {
              possible: true,
              additionalDays: 30,
              maxTotalDays: 60,
              noticeRequired: true,
              conditions: [
                "An organisation may extend by up to 30 business days under s. 31 with written notice.",
              ],
            },
            conditions: [
              "Applies to private-sector organisations in British Columbia; federally regulated entities may remain subject to PIPEDA.",
              "Does not create a general standalone deletion right.",
            ],
            verified: true,
            notes:
              "30 business days under s. 29, extendable by 30 business days under s. 31.",
          },
          verificationRequirements: {
            identityVerificationExpected: true,
            governmentIdExpected: false,
            accountRequired: false,
            authorisedAgentSupported: null,
            notarisationExpected: false,
            dataMinimisationNote:
              "Provide only identifiers necessary to confirm identity and locate the record.",
          },
          escalationPath:
            "If an organisation refuses access or correction or misses the statutory deadline, the individual may request a review by the Office of the Information and Privacy Commissioner for British Columbia (OIPC BC). The individual decides whether to escalate.",
          escalationAuthority:
            "Office of the Information and Privacy Commissioner for British Columbia (OIPC BC)",
          escalationUrl: "https://www.oipc.bc.ca/",
          templateClauses: [...STANDARD_CLAUSES, "consent-withdrawal"],
          riskNotes:
            "BC PIPA applies to private-sector organisations in British Columbia and does not provide a general erasure right. Provincial statutory holidays are not modelled automatically. Not reviewed by counsel.",
          requiresLegalReview: true,
          confidence: "LOW",
          sourceUrl:
            "https://www.bclaws.gov.bc.ca/civix/document/id/complete/statreg/03063_01",
          sourceTitle: "BC Laws, Personal Information Protection Act (SBC 2003, c 63)",
          additionalSources: [
            {
              title:
                "Office of the Information and Privacy Commissioner for British Columbia",
              url: "https://www.oipc.bc.ca/",
            },
          ],
          lastReviewedAt: REVIEWED_AT,
          reviewedBy: REVIEWED_BY,
          effectiveFrom: "2004-01-01T00:00:00.000Z",
          changeNotes: INITIAL_CHANGE_NOTES,
        },
      ],
    },

    // -----------------------------------------------------------------------
    // New Zealand — Privacy Act 2020
    // -----------------------------------------------------------------------
    {
      jurisdictionCode: "NZ",
      key: "nz-privacy-act-access-correction",
      basis: "STATUTORY",
      frameworkKey: "nz-privacy-act",
      lawName: "Privacy Act 2020 (New Zealand, 2020 No 31)",
      shortName: "New Zealand Privacy Act 2020",
      description:
        "Access to personal information (IPP 6) and correction of personal information (IPP 7). Deliberately excludes a general erasure right.",
      isActive: true,
      versions: [
        {
          version: 1,
          status: "PUBLISHED",
          supportedRequestTypes: [
            "ACCESS",
            "CORRECTION",
            "FOLLOW_UP",
            "FINAL_REMINDER",
            "ESCALATION",
          ],
          legalBasisText:
            "Information Privacy Principles 6 and 7 and Part 4 of the New Zealand Privacy Act 2020 (2020 No 31), which entitle individuals to request confirmation and access to personal information held by an agency and to request correction of inaccurate information",
          deadlineDays: 20,
          deadlineRule: {
            policy: {
              version: 1,
              sourceUrl:
                "https://www.legislation.govt.nz/act/public/2020/0031/latest/LMS23223.html",
              rollForward: "NONE",
              conditions: [],
              unit: "BUSINESS_DAYS",
              period: 20,
              startsFrom: "RECEIPT",
              calendar: null,
              extension: {
                unit: "CALENDAR_DAYS",
                period: 20,
                noticeRequired: true,
                conditions:
                  "Section 48 permits a reasonable time extension with written notice if the request involves a large quantity of information or necessary consultations.",
              },
              verified: true,
              notes:
                "Sections 44 and 60 require a decision as soon as reasonably practicable and not later than 20 working days after receipt. New Zealand public holidays and the statutory December–January working-day exclusion are not modelled automatically.",
            },
            baseDays: 20,
            dayType: "BUSINESS",
            startsFrom: "receipt of the request",
            extension: {
              possible: true,
              additionalDays: null,
              maxTotalDays: null,
              noticeRequired: true,
              conditions: [
                "Section 48 allows a reasonable extension with notice explaining the period and reasons.",
              ],
            },
            conditions: [
              "Withholding grounds in sections 49–53 may apply.",
              "The Privacy Act 2020 does not create a general right to erasure.",
            ],
            verified: true,
            notes:
              "20 working days under ss. 44 and 60; NZ statutory holiday exclusions require manual verification.",
          },
          verificationRequirements: {
            identityVerificationExpected: true,
            governmentIdExpected: false,
            accountRequired: false,
            authorisedAgentSupported: null,
            notarisationExpected: false,
            dataMinimisationNote:
              "Under s. 57, an agency must be satisfied of the requester's identity before granting access; start with contact identifiers rather than identity documents.",
          },
          escalationPath:
            "If an agency refuses access or correction or does not respond within 20 working days, the individual may complain to the Office of the Privacy Commissioner (OPC). The individual decides whether to escalate.",
          escalationAuthority: "Office of the Privacy Commissioner (New Zealand)",
          escalationUrl: "https://www.privacy.org.nz/",
          templateClauses: [...STANDARD_CLAUSES],
          riskNotes:
            "The New Zealand Privacy Act 2020 provides access (IPP 6) and correction (IPP 7) rights, not a general statutory right to deletion. NZ working-day exclusions (including 25 Dec–15 Jan) are not modelled automatically. Not reviewed by counsel.",
          requiresLegalReview: true,
          confidence: "LOW",
          sourceUrl:
            "https://www.legislation.govt.nz/act/public/2020/0031/latest/LMS23223.html",
          sourceTitle: "New Zealand Legislation, Privacy Act 2020 (2020 No 31)",
          additionalSources: [
            {
              title: "Office of the Privacy Commissioner (New Zealand)",
              url: "https://www.privacy.org.nz/",
            },
          ],
          lastReviewedAt: REVIEWED_AT,
          reviewedBy: REVIEWED_BY,
          effectiveFrom: "2020-12-01T00:00:00.000Z",
          changeNotes: INITIAL_CHANGE_NOTES,
        },
      ],
    },

    // -----------------------------------------------------------------------
    // Mexico — LFPDPPP (ARCO rights)
    // -----------------------------------------------------------------------
    {
      jurisdictionCode: "MX",
      key: "mx-lfpdppp-arco-rights",
      basis: "STATUTORY",
      frameworkKey: "mx-lfpdppp",
      lawName:
        "Ley Federal de Protección de Datos Personales en Posesión de los Particulares (LFPDPPP)",
      shortName: "Mexico LFPDPPP (ARCO rights)",
      description:
        "Access, rectification, cancellation (deletion), opposition and consent withdrawal (ARCO rights) against private-sector controllers in Mexico.",
      isActive: true,
      versions: [
        {
          version: 1,
          status: "PUBLISHED",
          supportedRequestTypes: [
            "ACCESS",
            "CORRECTION",
            "DELETION",
            "OBJECTION",
            "OPT_OUT",
            "CONSENT_WITHDRAWAL",
            "FOLLOW_UP",
            "FINAL_REMINDER",
            "ESCALATION",
          ],
          legalBasisText:
            "the Ley Federal de Protección de Datos Personales en Posesión de los Particulares (LFPDPPP), which grants data subjects ARCO rights of Access (Acceso), Rectification (Rectificación), Cancellation (Cancelación) and Opposition (Oposición), as well as revocation of consent",
          deadlineDays: 20,
          deadlineRule: {
            policy: {
              version: 1,
              sourceUrl: "https://www.diputados.gob.mx/LeyesBiblio/ref/lfpdppp.htm",
              rollForward: "NONE",
              conditions: [],
              unit: "BUSINESS_DAYS",
              period: 20,
              startsFrom: "RECEIPT",
              calendar: null,
              extension: {
                unit: "BUSINESS_DAYS",
                period: 20,
                noticeRequired: true,
                conditions:
                  "The statutory 20-business-day determination period may be extended once for an equal period when justified by the circumstances of the case, followed by 15 business days to execute a granted request.",
              },
              verified: true,
              notes:
                "20 business days to communicate determination, plus 15 business days to make effective if granted; Mexican public holidays are not modelled automatically.",
            },
            baseDays: 20,
            dayType: "BUSINESS",
            startsFrom: "receipt of the ARCO request",
            extension: {
              possible: true,
              additionalDays: 20,
              maxTotalDays: 40,
              noticeRequired: true,
              conditions: [
                "May be extended once for an equal period where justified; execution of a granted request takes up to 15 additional business days.",
              ],
            },
            conditions: [
              "Statutory exceptions apply where retention is required by law or contractual necessity.",
            ],
            verified: true,
            notes:
              "20 business days to determine under LFPDPPP, with one possible 20-business-day extension.",
          },
          verificationRequirements: {
            identityVerificationExpected: true,
            governmentIdExpected: false,
            accountRequired: false,
            authorisedAgentSupported: null,
            notarisationExpected: false,
            dataMinimisationNote:
              "Many Mexican controllers request identity verification under LFPDPPP; do not upload government ID into Brokermogger and only share what is necessary directly with the controller.",
          },
          escalationPath:
            "Following Mexico's 2024–2025 institutional reform transferring INAI's private-sector data protection functions to the federal executive (Secretaría Anticorrupción y Buen Gobierno), verify the current federal complaint procedure before filing. The individual decides whether to escalate.",
          escalationAuthority: "Secretaría Anticorrupción y Buen Gobierno (Mexico)",
          escalationUrl: "https://www.gob.mx/buengobierno",
          templateClauses: [
            ...STANDARD_CLAUSES,
            "direct-marketing-objection",
            "consent-withdrawal",
          ],
          riskNotes:
            "Mexico enacted reforms replacing INAI and updating the LFPDPPP institutional framework in 2025; verify current statutory citations, authority procedures and Mexican public-holiday calendars before relying on deadlines. Not reviewed by counsel.",
          requiresLegalReview: true,
          confidence: "LOW",
          sourceUrl: "https://www.diputados.gob.mx/LeyesBiblio/ref/lfpdppp.htm",
          sourceTitle:
            "Cámara de Diputados, Ley Federal de Protección de Datos Personales en Posesión de los Particulares",
          additionalSources: [
            {
              title: "Gobierno de México — Secretaría Anticorrupción y Buen Gobierno",
              url: "https://www.gob.mx/buengobierno",
            },
          ],
          lastReviewedAt: REVIEWED_AT,
          reviewedBy: REVIEWED_BY,
          effectiveFrom: "2010-07-06T00:00:00.000Z",
          changeNotes: INITIAL_CHANGE_NOTES,
        },
      ],
    },

    // -----------------------------------------------------------------------
    // Argentina — Ley 25.326
    // -----------------------------------------------------------------------
    {
      jurisdictionCode: "AR",
      key: "ar-ley-25326-access",
      basis: "STATUTORY",
      frameworkKey: "ar-ley-25326",
      lawName: "Ley de Protección de los Datos Personales (Argentina, Ley 25.326)",
      shortName: "Argentina Ley 25.326 (Access)",
      description:
        "Right of access to personal data held in public or private databases under Art. 14 of Ley 25.326 (10 calendar days).",
      isActive: true,
      versions: [
        {
          version: 1,
          status: "PUBLISHED",
          supportedRequestTypes: ["ACCESS", "FOLLOW_UP", "FINAL_REMINDER", "ESCALATION"],
          legalBasisText:
            "Article 14 of Argentine Law No. 25.326 (Ley de Protección de los Datos Personales), which entitles any data subject, after verifying identity, to obtain information about their personal data held in public or private databases within 10 calendar days",
          deadlineDays: 10,
          deadlineRule: {
            policy: {
              version: 1,
              sourceUrl:
                "https://servicios.infoleg.gob.ar/infolegInternet/anexos/60000-64999/64790/texact.htm",
              rollForward: "NONE",
              conditions: [],
              unit: "CALENDAR_DAYS",
              period: 10,
              startsFrom: "RECEIPT",
              calendar: null,
              extension: null,
              verified: true,
              notes:
                "Article 14(2) sets a 10-calendar-day period from receipt of the verified access request.",
            },
            baseDays: 10,
            dayType: "CALENDAR",
            startsFrom: "receipt of the request",
            extension: {
              possible: false,
              additionalDays: null,
              maxTotalDays: null,
              noticeRequired: false,
              conditions: [],
            },
            conditions: [
              "Free access may be exercised at intervals of not less than six months unless a legitimate interest is shown (Art. 14(3)).",
            ],
            verified: true,
            notes: "10 calendar days under Art. 14(2) of Ley 25.326.",
          },
          verificationRequirements: {
            identityVerificationExpected: true,
            governmentIdExpected: false,
            accountRequired: false,
            authorisedAgentSupported: null,
            notarisationExpected: false,
            dataMinimisationNote:
              "Provide only identifiers needed to confirm identity and match the database record; do not store government ID in Brokermogger.",
          },
          escalationPath:
            "If the controller does not respond within 10 calendar days or provides insufficient information, the individual may file a complaint with the Agencia de Acceso a la Información Pública (AAIP) or bring a habeas data action. The individual decides whether to escalate.",
          escalationAuthority: "Agencia de Acceso a la Información Pública (AAIP)",
          escalationUrl: "https://www.argentina.gob.ar/aaip",
          templateClauses: [...STANDARD_CLAUSES],
          riskNotes:
            "Applies to databases subject to Argentine Law 25.326. Statutory exemptions for public security, legal obligations and credit-reporting retention rules may apply. Not reviewed by counsel.",
          requiresLegalReview: true,
          confidence: "LOW",
          sourceUrl:
            "https://servicios.infoleg.gob.ar/infolegInternet/anexos/60000-64999/64790/texact.htm",
          sourceTitle:
            "InfoLEG, Ley 25.326 de Protección de los Datos Personales (texto actualizado)",
          additionalSources: [
            {
              title: "Agencia de Acceso a la Información Pública (AAIP)",
              url: "https://www.argentina.gob.ar/aaip",
            },
          ],
          lastReviewedAt: REVIEWED_AT,
          reviewedBy: REVIEWED_BY,
          effectiveFrom: "2000-11-02T00:00:00.000Z",
          changeNotes: INITIAL_CHANGE_NOTES,
        },
      ],
    },
    {
      jurisdictionCode: "AR",
      key: "ar-ley-25326-rectification-suppression",
      // Carries a SUPPRESSION request type: statutory only as reviewed
      // metadata; requiresLegalReview on its versions stays true.
      basis: "STATUTORY",
      frameworkKey: "ar-ley-25326",
      lawName: "Ley de Protección de los Datos Personales (Argentina, Ley 25.326)",
      shortName: "Argentina Ley 25.326 (Rectification, suppression & opt-out)",
      description:
        "Rectification, updating, suppression/deletion (Art. 16, 5 business days) and removal from direct-marketing lists (Art. 27(3)).",
      isActive: true,
      versions: [
        {
          version: 1,
          status: "PUBLISHED",
          supportedRequestTypes: [
            "CORRECTION",
            "DELETION",
            "SUPPRESSION",
            "OPT_OUT",
            "FOLLOW_UP",
            "FINAL_REMINDER",
            "ESCALATION",
          ],
          legalBasisText:
            "Articles 16 and 27(3) of Argentine Law No. 25.326 (Ley de Protección de los Datos Personales), which provide the right to rectification, updating or suppression of personal data within five business days and the right to request removal or blocking from advertising databases",
          deadlineDays: 5,
          deadlineRule: {
            policy: {
              version: 1,
              sourceUrl:
                "https://servicios.infoleg.gob.ar/infolegInternet/anexos/60000-64999/64790/texact.htm",
              rollForward: "NONE",
              conditions: [],
              unit: "BUSINESS_DAYS",
              period: 5,
              startsFrom: "RECEIPT",
              calendar: null,
              extension: null,
              verified: true,
              notes:
                "Article 16(2) sets a 5-business-day period for rectification, updating or suppression; Argentine public holidays are not modelled automatically.",
            },
            baseDays: 5,
            dayType: "BUSINESS",
            startsFrom: "receipt of the request",
            extension: {
              possible: false,
              additionalDays: null,
              maxTotalDays: null,
              noticeRequired: false,
              conditions: [],
            },
            conditions: [
              "Suppression does not apply where it could prejudice third-party rights or conflict with a legal obligation to retain data (Art. 16(5)).",
            ],
            verified: true,
            notes: "5 business days under Art. 16(2) of Ley 25.326.",
          },
          verificationRequirements: {
            identityVerificationExpected: true,
            governmentIdExpected: false,
            accountRequired: false,
            authorisedAgentSupported: null,
            notarisationExpected: false,
            dataMinimisationNote:
              "Provide only identifiers needed to match and update or suppress the record.",
          },
          escalationPath:
            "If the controller does not comply within five business days, the individual may complain to the AAIP or bring a habeas data action. The individual decides whether to escalate.",
          escalationAuthority: "Agencia de Acceso a la Información Pública (AAIP)",
          escalationUrl: "https://www.argentina.gob.ar/aaip",
          templateClauses: [...STANDARD_CLAUSES, "direct-marketing-objection"],
          riskNotes:
            "Suppression under Art. 16 is subject to statutory retention obligations and third-party-rights exceptions. Argentine public holidays are not modelled automatically. Not reviewed by counsel.",
          requiresLegalReview: true,
          confidence: "LOW",
          sourceUrl:
            "https://servicios.infoleg.gob.ar/infolegInternet/anexos/60000-64999/64790/texact.htm",
          sourceTitle:
            "InfoLEG, Ley 25.326 de Protección de los Datos Personales (texto actualizado)",
          additionalSources: [
            {
              title: "Agencia de Acceso a la Información Pública (AAIP)",
              url: "https://www.argentina.gob.ar/aaip",
            },
          ],
          lastReviewedAt: REVIEWED_AT,
          reviewedBy: REVIEWED_BY,
          effectiveFrom: "2000-11-02T00:00:00.000Z",
          changeNotes: INITIAL_CHANGE_NOTES,
        },
      ],
    },

    // -----------------------------------------------------------------------
    // South Africa — POPIA (Act No. 4 of 2013)
    // -----------------------------------------------------------------------
    {
      jurisdictionCode: "ZA",
      key: "za-popia-data-subject-rights",
      basis: "STATUTORY",
      frameworkKey: "za-popia",
      lawName: "Protection of Personal Information Act, 2013 (POPIA, Act No. 4 of 2013)",
      shortName: "South Africa POPIA",
      description:
        "Access (s. 23), correction or deletion of inaccurate/unlawful data (s. 24), objection (s. 11(3)), consent withdrawal (s. 11(2)(b)) and direct-marketing opt-out (s. 69).",
      isActive: true,
      versions: [
        {
          version: 1,
          status: "PUBLISHED",
          supportedRequestTypes: [
            "ACCESS",
            "CORRECTION",
            "DELETION",
            "OBJECTION",
            "OPT_OUT",
            "CONSENT_WITHDRAWAL",
            "FOLLOW_UP",
            "FINAL_REMINDER",
            "ESCALATION",
          ],
          legalBasisText:
            "sections 11(2)(b), 11(3), 23, 24 and 69 of the South African Protection of Personal Information Act, 2013 (POPIA, Act No. 4 of 2013), which grant data subjects rights of access, correction or destruction/deletion of inaccurate or unlawfully held personal information, objection to processing, withdrawal of consent, and opting out of unsolicited direct marketing",
          deadlineDays: null,
          deadlineRule: {
            policy: {
              version: 1,
              sourceUrl:
                "https://www.gov.za/documents/protection-personal-information-act",
              rollForward: "NONE",
              conditions: [],
              unit: "NONE",
              period: null,
              startsFrom: "RECEIPT",
              calendar: null,
              extension: null,
              verified: false,
              notes:
                "POPIA requires a response within a reasonable time (s. 23) or as soon as reasonably practicable (s. 24) rather than a single universal day count across all request types; Brokermogger schedules courtesy follow-ups instead of asserting a fixed deadline.",
            },
            baseDays: null,
            dayType: "CALENDAR",
            startsFrom: "receipt of the request",
            extension: {
              possible: false,
              additionalDays: null,
              maxTotalDays: null,
              noticeRequired: false,
              conditions: [],
            },
            conditions: [
              "POPIA regulations prescribe official forms (Form 1 for objection, Form 2 for correction/deletion) that responsible parties may ask requesters to use.",
              "Deletion under s. 24 applies to personal information that is inaccurate, irrelevant, excessive, out of date, incomplete, misleading, unlawfully obtained, or no longer authorised to be retained.",
            ],
            verified: false,
            notes:
              "Reasonable time / as soon as reasonably practicable under POPIA; no single fixed day count is claimed.",
          },
          verificationRequirements: {
            identityVerificationExpected: true,
            governmentIdExpected: false,
            accountRequired: false,
            authorisedAgentSupported: null,
            notarisationExpected: false,
            dataMinimisationNote:
              "Section 23 requires adequate proof of identity; start with contact identifiers and avoid storing identity documents in Brokermogger.",
          },
          escalationPath:
            "If a responsible party refuses or fails to respond, the individual may submit a complaint to the Information Regulator (South Africa) under s. 74 of POPIA. The individual decides whether to escalate.",
          escalationAuthority: "Information Regulator (South Africa)",
          escalationUrl: "https://inforegulator.org.za/",
          templateClauses: [
            ...STANDARD_CLAUSES,
            "direct-marketing-objection",
            "consent-withdrawal",
          ],
          riskNotes:
            "POPIA applies to responsible parties domiciled in South Africa or using automated/non-automated means in South Africa. Responsible parties may require prescribed POPIA Form 1 or Form 2, and PAIA procedures may apply to access requests. Not reviewed by counsel.",
          requiresLegalReview: true,
          confidence: "LOW",
          sourceUrl: "https://www.gov.za/documents/protection-personal-information-act",
          sourceTitle:
            "South African Government, Protection of Personal Information Act 4 of 2013 (POPIA)",
          additionalSources: [
            {
              title: "Information Regulator (South Africa)",
              url: "https://inforegulator.org.za/",
            },
            {
              title:
                "Information Regulator (South Africa), Proclamation R.21 of 2020 (GG 43461), commencement of POPIA sections",
              url: "https://inforegulator.org.za/wp-content/uploads/2020/07/20200622-gg43461-rg11136-pr21-POPIAsections.pdf",
            },
          ],
          lastReviewedAt: REVIEWED_AT,
          reviewedBy: REVIEWED_BY,
          effectiveFrom: "2021-07-01T00:00:00.000Z",
          changeNotes:
            "Evidence capture only, not a legal review: Information Regulator (South Africa), Proclamation R.21 of 2020 (GG 43461) commenced POPIA ss. 2-38, 55-109, 111 and 114(1)-(3) on 1 July 2020, and ss. 110 and 114(4) on 30 June 2021; the sections cited by this pack (ss. 11(2)(b), 11(3), 23, 24 and 69) all fall within the 1 July 2020 ranges. effectiveFrom intentionally remains 2021-07-01 as a conservative compatibility date pending legal/maintainer review of historical versioning; no back-dated correction is made. Operative rights text, deadlines, prescribed forms and PAIA interaction remain unverified.",
        },
      ],
    },

    // -----------------------------------------------------------------------
    // Japan — APPI (Act No. 57 of 2003, as amended)
    // -----------------------------------------------------------------------
    {
      jurisdictionCode: "JP",
      key: "jp-appi-retained-data-rights",
      basis: "STATUTORY",
      frameworkKey: "jp-appi",
      lawName:
        "Act on the Protection of Personal Information (Japan, APPI, Act No. 57 of 2003)",
      shortName: "Japan APPI",
      description:
        "Disclosure of retained personal data (Art. 33), correction (Art. 34), utilization cease / deletion / suspension of third-party provision where statutory grounds apply (Art. 35), and opt-out of third-party provision (Art. 27(2)).",
      isActive: true,
      versions: [
        {
          version: 1,
          status: "PUBLISHED",
          supportedRequestTypes: [
            "ACCESS",
            "CORRECTION",
            "DELETION",
            "SUPPRESSION",
            "OPT_OUT",
            "FOLLOW_UP",
            "FINAL_REMINDER",
            "ESCALATION",
          ],
          legalBasisText:
            "Articles 27(2), 33, 34 and 35 of the Japanese Act on the Protection of Personal Information (APPI, Act No. 57 of 2003, as amended), which provide rights to request disclosure of retained personal data, correction, utilization cease or deletion where statutory conditions are met, and cessation of third-party provision",
          deadlineDays: null,
          deadlineRule: {
            policy: {
              version: 1,
              sourceUrl: "https://www.ppc.go.jp/en/legal/",
              rollForward: "NONE",
              conditions: [],
              unit: "NONE",
              period: null,
              startsFrom: "RECEIPT",
              calendar: null,
              extension: null,
              verified: false,
              notes:
                "APPI requires businesses to respond without delay (Arts. 33–35) rather than within a fixed number of calendar days; Brokermogger schedules courtesy follow-ups instead of asserting a statutory day count.",
            },
            baseDays: null,
            dayType: "CALENDAR",
            startsFrom: "receipt of the request",
            extension: {
              possible: false,
              additionalDays: null,
              maxTotalDays: null,
              noticeRequired: false,
              conditions: [],
            },
            conditions: [
              "Deletion or utilization cease under Art. 35 applies when statutory grounds exist (such as unlawful acquisition, purpose-limit violation, no longer needed, data breach, or risk of harm to the individual's rights or legitimate interests).",
              "Businesses may charge a reasonable fee for Art. 33 disclosure requests (Art. 38).",
            ],
            verified: false,
            notes:
              "APPI requires action without delay; no fixed statutory day count is asserted.",
          },
          verificationRequirements: {
            identityVerificationExpected: true,
            governmentIdExpected: false,
            accountRequired: false,
            authorisedAgentSupported: null,
            notarisationExpected: false,
            dataMinimisationNote:
              "Provide only identifiers needed to locate retained personal data; follow the business's published Art. 37 procedure if additional verification is required.",
          },
          escalationPath:
            "If a business refuses or fails to respond without valid statutory grounds, the individual may consult the Personal Information Protection Commission (PPC) inquiry line or an accredited personal information protection organisation. The individual decides whether to escalate.",
          escalationAuthority: "Personal Information Protection Commission (PPC Japan)",
          escalationUrl: "https://www.ppc.go.jp/en/",
          templateClauses: [...STANDARD_CLAUSES, "direct-marketing-objection"],
          riskNotes:
            "APPI deletion and utilization-cease rights under Art. 35 are conditional on statutory grounds rather than unconditional erasure, and disclosure requests may involve a statutory fee under Art. 38. Not reviewed by counsel.",
          requiresLegalReview: true,
          confidence: "LOW",
          sourceUrl: "https://www.ppc.go.jp/en/legal/",
          sourceTitle:
            "Personal Information Protection Commission Japan, Act on the Protection of Personal Information (APPI)",
          additionalSources: [
            {
              title: "Personal Information Protection Commission (PPC Japan)",
              url: "https://www.ppc.go.jp/en/",
            },
          ],
          lastReviewedAt: REVIEWED_AT,
          reviewedBy: REVIEWED_BY,
          effectiveFrom: "2022-04-01T00:00:00.000Z",
          changeNotes: INITIAL_CHANGE_NOTES,
        },
      ],
    },

    // -----------------------------------------------------------------------
    // South Korea — PIPA (Act No. 10465, as amended)
    // -----------------------------------------------------------------------
    {
      jurisdictionCode: "KR",
      key: "kr-pipa-data-subject-rights",
      basis: "STATUTORY",
      frameworkKey: "kr-pipa",
      lawName: "Personal Information Protection Act (South Korea, PIPA, Act No. 10465)",
      shortName: "South Korea PIPA",
      description:
        "Access (Art. 35), correction and erasure (Art. 36), and suspension of processing / consent withdrawal (Art. 37) under South Korea's PIPA.",
      isActive: true,
      versions: [
        {
          version: 1,
          status: "PUBLISHED",
          supportedRequestTypes: [
            "ACCESS",
            "CORRECTION",
            "DELETION",
            "SUPPRESSION",
            "OBJECTION",
            "CONSENT_WITHDRAWAL",
            "FOLLOW_UP",
            "FINAL_REMINDER",
            "ESCALATION",
          ],
          legalBasisText:
            "Articles 35, 36 and 37 of the South Korean Personal Information Protection Act (PIPA, Act No. 10465, as amended), which grant data subjects the rights to request access to personal information, correction or erasure, suspension of processing, and withdrawal of consent",
          deadlineDays: 10,
          deadlineRule: {
            policy: {
              version: 1,
              sourceUrl: "https://www.pipc.go.kr/eng/",
              rollForward: "NONE",
              conditions: [],
              unit: "CALENDAR_DAYS",
              period: 10,
              startsFrom: "RECEIPT",
              calendar: null,
              extension: null,
              verified: true,
              notes:
                "Enforcement Decree Articles 41, 43 and 44 set a 10-day period from receipt to allow access or notify the individual of measures taken on correction, erasure or suspension (with justified postponement notice permitted for access).",
            },
            baseDays: 10,
            dayType: "CALENDAR",
            startsFrom: "receipt of the request",
            extension: {
              possible: true,
              additionalDays: null,
              maxTotalDays: null,
              noticeRequired: true,
              conditions: [
                "If access cannot be provided within 10 days for justifiable reasons, the controller must notify the data subject of the reason and postpone access until the reason ceases.",
              ],
            },
            conditions: [
              "Erasure does not apply where another statute specifically requires collection or retention of the personal information (Art. 36(1)).",
              "Suspension of processing may be refused on statutory grounds in Art. 37(2).",
            ],
            verified: true,
            notes:
              "10 calendar days under the PIPA Enforcement Decree for access, correction, erasure and suspension responses.",
          },
          verificationRequirements: {
            identityVerificationExpected: true,
            governmentIdExpected: false,
            accountRequired: false,
            authorisedAgentSupported: null,
            notarisationExpected: false,
            dataMinimisationNote:
              "Provide only identifiers necessary to verify identity and match records; never submit a Resident Registration Number.",
          },
          escalationPath:
            "If a personal information controller refuses or fails to respond, the individual may report an infringement to the Personal Information Protection Commission (PIPC) or apply for dispute mediation. The individual decides whether to escalate.",
          escalationAuthority: "Personal Information Protection Commission (PIPC Korea)",
          escalationUrl: "https://www.pipc.go.kr/eng/",
          templateClauses: [...STANDARD_CLAUSES, "consent-withdrawal"],
          riskNotes:
            "PIPA applies to controllers processing personal information of individuals in South Korea, subject to statutory exceptions in Arts. 35–37 and sector-specific statutes (e.g., Credit Information Act). Not reviewed by counsel.",
          requiresLegalReview: true,
          confidence: "LOW",
          sourceUrl: "https://www.pipc.go.kr/eng/",
          sourceTitle:
            "Personal Information Protection Commission Korea, Personal Information Protection Act (PIPA)",
          additionalSources: [
            {
              title: "Korea Legislation Research Institute — PIPA English Statutes",
              url: "https://elaw.klri.re.kr/eng_service/main.do",
            },
          ],
          lastReviewedAt: REVIEWED_AT,
          reviewedBy: REVIEWED_BY,
          effectiveFrom: "2023-09-15T00:00:00.000Z",
          changeNotes: INITIAL_CHANGE_NOTES,
        },
      ],
    },
  ];
}
