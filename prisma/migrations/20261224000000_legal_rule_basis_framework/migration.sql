-- D1 contract: legal-basis metadata on the parent LegalRule.
--
-- Additive only. LegalRuleVersion is untouched: the legal_rule_version_immutable
-- trigger (20260928010000_immutable_catalogue) blocks content UPDATEs on
-- non-DRAFT versions, and basis is a property of the rule instrument, so it
-- lives on the parent whose trigger protects only (jurisdictionId, key).
--
-- The backfill is explicit per family (D1 spec section 4): 134 seeded rules,
-- STATUTORY 109 / VOLUNTARY 25. No ILIKE or heuristic UPDATEs. Any row not
-- matched by an explicit key list stays NULL and aborts at SET NOT NULL,
-- forcing human classification instead of a silent reclassification.
-- Known consequence: databases that still carry the retired legacy rule
-- US-OTHER/us-state-privacy-rights (removed from the seeds because it
-- over-claimed statutory rights) abort here until an operator classifies
-- that row with an explicit UPDATE. Fresh databases never had the row.

CREATE TYPE "LegalBasis" AS ENUM ('STATUTORY', 'VOLUNTARY');

ALTER TABLE "LegalRule" ADD COLUMN "basis" "LegalBasis";
ALTER TABLE "LegalRule" ADD COLUMN "frameworkKey" TEXT;

-- VOLUNTARY families (25 rows).
UPDATE "LegalRule" SET basis = 'VOLUNTARY', "frameworkKey" = 'voluntary-broker-policy'
  WHERE key IN ('us-broker-voluntary-opt-out', 'us-voluntary-broker-suppression');
UPDATE "LegalRule" SET basis = 'VOLUNTARY', "frameworkKey" = 'voluntary-pre-commencement'
  WHERE key = 'india-voluntary-privacy-request';

-- STATUTORY families (109 rows).
UPDATE "LegalRule" SET basis = 'STATUTORY', "frameworkKey" = 'gdpr'
  WHERE key IN ('gdpr-access-rectification-erasure', 'gdpr-objection-and-consent-withdrawal');
UPDATE "LegalRule" SET basis = 'STATUTORY', "frameworkKey" = 'uk-gdpr'
  WHERE key IN ('uk-gdpr-access-rectification-erasure', 'uk-gdpr-objection-and-restriction');
UPDATE "LegalRule" SET basis = 'STATUTORY', "frameworkKey" = 'ccpa'
  WHERE key IN ('ccpa-consumer-rights', 'ccpa-opt-out-sale-sharing');
UPDATE "LegalRule" SET basis = 'STATUTORY', "frameworkKey" = 'ca-delete-act'
  WHERE key = 'ca-delete-act-drop';

-- US state statutory packs: 19 PUBLISHED + 3 DRAFT (AL/LA/OK). Basis is a
-- property of the instrument, not of publication status: the DRAFT packs are
-- STATUTORY-but-unpublished.
UPDATE "LegalRule" SET basis = 'STATUTORY', "frameworkKey" = 'us-co-cpa'
  WHERE key = 'co-consumer-privacy-rights';
UPDATE "LegalRule" SET basis = 'STATUTORY', "frameworkKey" = 'us-ct-ctdpa'
  WHERE key = 'ct-consumer-privacy-rights';
UPDATE "LegalRule" SET basis = 'STATUTORY', "frameworkKey" = 'us-de-dpdpa'
  WHERE key = 'de-consumer-privacy-rights';
UPDATE "LegalRule" SET basis = 'STATUTORY', "frameworkKey" = 'us-fl-dbor'
  WHERE key = 'fl-consumer-privacy-rights';
UPDATE "LegalRule" SET basis = 'STATUTORY', "frameworkKey" = 'us-in-incdpa'
  WHERE key = 'in-consumer-privacy-rights';
UPDATE "LegalRule" SET basis = 'STATUTORY', "frameworkKey" = 'us-ia-iacdpa'
  WHERE key = 'ia-consumer-privacy-rights';
UPDATE "LegalRule" SET basis = 'STATUTORY', "frameworkKey" = 'us-ky-kcdpa'
  WHERE key = 'ky-consumer-privacy-rights';
UPDATE "LegalRule" SET basis = 'STATUTORY', "frameworkKey" = 'us-md-modpa'
  WHERE key = 'md-consumer-privacy-rights';
UPDATE "LegalRule" SET basis = 'STATUTORY', "frameworkKey" = 'us-mn-mcdpa'
  WHERE key = 'mn-consumer-privacy-rights';
UPDATE "LegalRule" SET basis = 'STATUTORY', "frameworkKey" = 'us-mt-mtcdpa'
  WHERE key = 'mt-consumer-privacy-rights';
UPDATE "LegalRule" SET basis = 'STATUTORY', "frameworkKey" = 'us-ne-ndpa'
  WHERE key = 'ne-consumer-privacy-rights';
UPDATE "LegalRule" SET basis = 'STATUTORY', "frameworkKey" = 'us-nh-sb255'
  WHERE key = 'nh-consumer-privacy-rights';
UPDATE "LegalRule" SET basis = 'STATUTORY', "frameworkKey" = 'us-nj-njdpa'
  WHERE key = 'nj-consumer-privacy-rights';
UPDATE "LegalRule" SET basis = 'STATUTORY', "frameworkKey" = 'us-or-ocpa'
  WHERE key = 'or-consumer-privacy-rights';
UPDATE "LegalRule" SET basis = 'STATUTORY', "frameworkKey" = 'us-ri-ridtppa'
  WHERE key = 'ri-consumer-privacy-rights';
UPDATE "LegalRule" SET basis = 'STATUTORY', "frameworkKey" = 'us-tn-tipa'
  WHERE key = 'tn-consumer-privacy-rights';
UPDATE "LegalRule" SET basis = 'STATUTORY', "frameworkKey" = 'us-tx-tdpsa'
  WHERE key = 'tx-consumer-privacy-rights';
UPDATE "LegalRule" SET basis = 'STATUTORY', "frameworkKey" = 'us-ut-ucpa'
  WHERE key = 'ut-consumer-privacy-rights';
UPDATE "LegalRule" SET basis = 'STATUTORY', "frameworkKey" = 'us-va-vcdpa'
  WHERE key = 'va-consumer-privacy-rights';
UPDATE "LegalRule" SET basis = 'STATUTORY', "frameworkKey" = 'us-al-alpdpa'
  WHERE key = 'al-consumer-privacy-rights';
UPDATE "LegalRule" SET basis = 'STATUTORY', "frameworkKey" = 'us-la-ldpa'
  WHERE key = 'la-consumer-privacy-rights';
UPDATE "LegalRule" SET basis = 'STATUTORY', "frameworkKey" = 'us-ok-ocdpa'
  WHERE key = 'ok-consumer-privacy-rights';

UPDATE "LegalRule" SET basis = 'STATUTORY', "frameworkKey" = 'in-dpdp'
  WHERE key = 'dpdp-data-principal-rights';
UPDATE "LegalRule" SET basis = 'STATUTORY', "frameworkKey" = 'lgpd'
  WHERE key IN ('lgpd-data-subject-rights', 'lgpd-access-declaration', 'lgpd-consent-withdrawal');
UPDATE "LegalRule" SET basis = 'STATUTORY', "frameworkKey" = 'privacy-act-au'
  WHERE key IN ('privacy-act-access-correction', 'privacy-act-direct-marketing-opt-out');
UPDATE "LegalRule" SET basis = 'STATUTORY', "frameworkKey" = 'pdpa-sg'
  WHERE key IN ('pdpa-access-correction', 'pdpa-withdraw-consent');
UPDATE "LegalRule" SET basis = 'STATUTORY', "frameworkKey" = 'pipeda'
  WHERE key IN ('pipeda-access', 'pipeda-correction-withdrawal');
UPDATE "LegalRule" SET basis = 'STATUTORY', "frameworkKey" = 'ch-fadp'
  WHERE key IN ('ch-fadp-access', 'ch-fadp-personality-rights');
UPDATE "LegalRule" SET basis = 'STATUTORY', "frameworkKey" = 'ca-qc-law25'
  WHERE key = 'ca-qc-private-sector-rights';
UPDATE "LegalRule" SET basis = 'STATUTORY', "frameworkKey" = 'ca-ab-pipa'
  WHERE key = 'ca-ab-pipa-rights';
UPDATE "LegalRule" SET basis = 'STATUTORY', "frameworkKey" = 'ca-bc-pipa'
  WHERE key = 'ca-bc-pipa-rights';
UPDATE "LegalRule" SET basis = 'STATUTORY', "frameworkKey" = 'nz-privacy-act'
  WHERE key = 'nz-privacy-act-access-correction';
UPDATE "LegalRule" SET basis = 'STATUTORY', "frameworkKey" = 'mx-lfpdppp'
  WHERE key = 'mx-lfpdppp-arco-rights';
UPDATE "LegalRule" SET basis = 'STATUTORY', "frameworkKey" = 'ar-ley-25326'
  WHERE key IN ('ar-ley-25326-access', 'ar-ley-25326-rectification-suppression');
UPDATE "LegalRule" SET basis = 'STATUTORY', "frameworkKey" = 'za-popia'
  WHERE key = 'za-popia-data-subject-rights';
UPDATE "LegalRule" SET basis = 'STATUTORY', "frameworkKey" = 'jp-appi'
  WHERE key = 'jp-appi-retained-data-rights';
UPDATE "LegalRule" SET basis = 'STATUTORY', "frameworkKey" = 'kr-pipa'
  WHERE key = 'kr-pipa-data-subject-rights';

ALTER TABLE "LegalRule" ALTER COLUMN "basis" SET NOT NULL;
ALTER TABLE "LegalRule" ALTER COLUMN "frameworkKey" SET NOT NULL;
