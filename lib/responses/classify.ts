import type { BrokerResponseClassification } from "@prisma/client";

const MAX_CLASSIFY_CHARS = 20_000;

/**
 * Conservative suggestions only. No pattern ever changes a request's status:
 * the account holder must review and explicitly confirm every outcome.
 */
export function suggestClassification(text: string): BrokerResponseClassification {
  const lower = text.slice(0, MAX_CLASSIFY_CHARS).toLowerCase();

  if (
    /(?<!\p{L})(verify your identity|identity verification|proof of identity|proof of residency|additional verification|confirm your identity|confirm your email|verify your request|click the link to verify|identitätsnachweis|identität bestätigen|vérifier votre identité)(?!\p{L})/u.test(
      lower
    )
  ) {
    return "VERIFICATION_REQUESTED";
  }

  if (
    /\b(partially completed|partially fulfilled|partial removal|some of your (data|information)|some records (cannot be deleted|were retained|are retained)|retained under (a )?legal obligation|suppressed from (marketing|sale|sharing)[^.\n]{0,80}retained)\b/.test(
      lower
    )
  ) {
    return "PARTIALLY_COMPLETED";
  }

  if (
    /\b(cannot (delete|remove|process|honor|honour|comply)|unable to (delete|remove|fulfil+|locate|verify)|request (was |is |has been )?(denied|rejected|declined)|declined your request|have not (deleted|removed)|manifestly unfounded|statutory exemption)\b/.test(
      lower
    )
  ) {
    return "REJECTED";
  }

  // Guard against future-tense promises ("we will delete within 30 days"),
  // which are acknowledgements rather than completed removals.
  const hasFuturePromise =
    /\b(will (be )?(deleted|removed|processed|completed|opted out|suppressed|added to)|within \d+ (business |calendar )?days)\b/.test(
      lower
    );

  if (
    !hasFuturePromise &&
    /\b(we have (?:(?:deleted|removed|suppressed) your (?:data|personal information|information|records)|opted you out)|your (?:data|information|personal information) has been (?:deleted|removed|suppressed)|(?:your )?request has been (?:completed|fulfilled)|you have been opted out of (?:the )?(?:sale|sharing)|(?:you have|your email has|your data has) been added to our suppression list)\b/.test(
      lower
    )
  ) {
    return "CONFIRMED_COMPLETED";
  }

  if (
    /\b(we (have )?received your (privacy )?request|acknowledge receipt|request has been received|automatic reply|auto-?reply|out of office|do not reply to this email|(ticket|case|reference) (number|id|#)|we will respond within|extension of up to \d+ (days|months))\b/.test(
      lower
    )
  ) {
    return "AUTO_ACKNOWLEDGEMENT";
  }

  if (
    /\b(mailer-daemon|delivery status notification|undeliverable|mailbox unavailable|wrong department|not a privacy request)\b/.test(
      lower
    )
  ) {
    return "OUT_OF_SCOPE";
  }

  return "UNCLEAR";
}
