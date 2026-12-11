# Broker seed data

The default seed contains **44 fictional examples**, **two inactive real-company
drafts** and **one verified manual route**. `prisma/seeds/data/brokers.ts` retains
only reserved example domains. The separate `real-brokers.ts` data module supplies
primary-source manual-method entries for operator review. None of them enables
real sending.

## Sourced entries

Reviewed on **2026-09-30** from the companies' own published pages, except the
LiveRamp California opt-out route, which was reviewed again on **2026-12-04**:

| Entry         | Primary source                                                                                                                                               | Status and manual limits                                                                                                                                                                                                                                                                                 |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Epsilon       | [Consumer Privacy Rights](https://legal.epsilon.com/dsr)                                                                                                     | Inactive draft. Use its country/request form yourself. Agent requests require additional written authority. The employee address is a different purpose.                                                                                                                                                 |
| LiveRamp      | [Your Privacy Choices — USA](https://liveramp.com/privacy/my-privacy-choices)                                                                                | **Verified manual opt-out for California.** Use the published Opt Out Request yourself. The page asks for first name, last name and email and describes no identity verification for opt-out. The linked TrustArc form's remaining fields were not rendered. A device/cookie opt-out has narrower scope. |
| PeopleConnect | [Suppression Center Privacy Center](https://suppression.peopleconnect.us/privacy-center), [website privacy policy](https://peopleconnect.us/privacy-policy/) | Inactive draft. Public-search suppression differs from deleting website user data. Website deletion can delete associated suppressions. Email verification and identity settings are completed on its own site; no extra identity fields are collected here.                                             |

### LiveRamp California opt-out

The official [Your Privacy Choices — USA](https://liveramp.com/privacy/my-privacy-choices)
page was reviewed on **2026-12-04**. It describes an **Opt Out Request** (called
"Do Not Sell or Share My Personal Information" and "Limit the Use of My Sensitive
Personal Information" in California) that is available to everyone in the US,
regardless of state of residence. The same page says first and last name plus
email are required for a comprehensive opt-out, and offers a narrower mobile
identifier or third-party-cookie choice. It describes no identity verification
and no free-text message field for opt-out. The linked self-service form is
hosted by TrustArc; its remaining fields could not be rendered without running
its client-side script, so only the three fields named by LiveRamp are recorded.
The user completes the form themselves; the instance never submits it. Because
the form is structured, the submission confirmation asks the user to confirm
that they completed the broker's form with the approved details, not that they
sent the approved letter verbatim.

Only the California opt-out is enabled in the seed. The record is
`REQUEST_METHOD_VERIFIED`, active for manual preparation and has one `US-CA`
coverage row of type `VOLUNTARY_OPT_OUT` for `OPT_OUT`. Draft generation scopes
this reviewed route to that coverage: a profile outside California, or a
California request that is not an opt-out, is rejected before a draft is
created. Demo entries and legacy `SOURCE_FOUND` drafts keep the older fallback
that permits preparation with manual review when no coverage row exists. This is
not a statutory-scope determination for other states. Access, correction and
deletion remain unverified and are not enabled by this record. LiveRamp's page
says an opt-out is not a deletion and publishes a 15-day response claim; no
response behavior was observed, and no removal is promised. The user keeps any
confirmation and uploads only a redacted receipt if they choose.

The other two entries start `isActive=false`, `isDemoData=false`, `SOURCE_FOUND`,
with unverified contact methods, `UNKNOWN`/`LOW` compatibility rows and
`productionSendingEnabled=false`. Listed types describe preparation compatibility,
not proven statutory coverage or acceptance. No response behavior was observed.
No login, submission, scraping or contact verification was performed for any
entry, and the TrustArc form was not rendered or submitted. Operators must check
the entity, jurisdiction, exact method and minimum fields before activation. PeopleConnect's draft supports suppression only, so its
website account-deletion action cannot silently replace public-search suppression.

`seedRealBrokerDrafts` creates each entry once. Later runs preserve every existing
entry and its children, including inactive or archived choices. Competing first
installs serialize on the same broker lock as the demo writer. There are no
real-company email destinations in these entries. A fresh install creates the
LiveRamp route active for manual preparation. Existing installations can
[preview and explicitly apply the reviewed LiveRamp update](operator-catalogue.md#apply-a-reviewed-catalogue-update)
when their record still matches the original shipped draft. Review local edits
in `/admin/brokers`.

## Germany postal suppression pilot

Before the pilot import, a confirmed German profile can resolve the existing
`DE` GDPR pack and practise with fictional brokers. The shipped reviewed
LiveRamp route covers California only, and the inactive US source drafts
provide no German route. Legal rules and templates alone provide no
source-reviewed broker destination for a German profile.

The optional [operator import](operator-catalogue.md#import-the-germany-postal-pilot)
adds three inactive postal routes reviewed on **2026-12-09**. Each covers only
the broker’s German consumer postal direct marketing. Select **Suppression**
and check the postal address and instructions in the broker directory. Add a
postal address in **Vault → Addresses** and select it as a matching detail.
The reviewed postal routes require your explicit selection of a current
postal address from the request profile. The app keeps saved addresses
unchecked for these routes until you choose one.
The pilot letter states the objection to postal direct marketing. Review the
matching details and text, approve the exact message, then print and post it
yourself. Keep a copy and
record submission. Record the date of receipt when known so the response
target can be anchored to it.

- **Acxiom Deutschland GmbH.** Sections 3 and 7 of the German controller’s
  address database notice document consumer address processing and a free-form
  postal objection. Include the relevant name and postal address for matching.
  Acxiom describes recording a suppression marker and notifying recipients of
  the affected data. It publishes no fixed fields for a postal objection.
  [Database notice](https://www.acxiom.de/datenschutz/datenschutzinformationen-fuer-verbraucher-und-firmendatenbank/),
  [German consumer marketing](https://www.acxiom.de/b2c-marketing/)
- **AZ Direct GmbH.** The postal advertising FAQ accepts an ordinary letter and
  asks for a full postal address. Include your name. AZ Direct says it flags
  matching records or records the suppression request when it has no record and
  generally replies by post. The product page confirms German address coverage.
  [Postal advertising FAQ](https://www.az-direct.com/site/faq),
  [Dialog-marketing privacy notice](https://www.az-direct.com/site/dm),
  [German Direct Mail product](https://www.az-direct.com/site/multichannel-marketing-produkte/postalische-werbung/direct-mail)
- **Deutsche Post Direkt GmbH.** The pilot covers the use of consumer address-leasing
  data for postal direct marketing. Section 1 gives the postal contact at Junkersring
  57, 53844 Troisdorf, which the company imprint confirms. Section 2 describes
  consumer address leasing. Sections 7 and 8 describe the objection and the
  advertising suppression list. Use your name and select your current mailing
  address to help match the record. The notice gives no fixed matching fields for
  the postal objection. Mail already selected or prepared may still arrive.
  [Privacy page](https://www.deutschepost.de/de/d/deutsche-post-direkt/deutsche-post-direkt-datenschutz.html),
  [Address leasing and matching notice](https://www.deutschepost.de/dam/jcr%3Ad2c20ba5-1b40-45c3-ab68-5ab2373b4119/dp-ddp-informationen-zur-dv-fuer-av-und-adressabgleich.pdf),
  [Company imprint](https://www.deutschepost.de/de/d/deutsche-post-direkt/deutsche-post-direkt-impressum.html)

These are public-source verifications of the postal path. Delivery, matching,
languages accepted in practice, further verification, response and outcomes
remain unobserved. Suppression can retain a limited record used to respect
the objection. Marketing already in progress may still arrive. [German data
protection authorities’ direct-marketing guidance, section 5.1](https://www.datenschutzkonferenz-online.de/media/oh/OH-Werbung_Februar%202022_final.pdf)

Erasure, access, correction and non-marketing objections need
request-specific review. The pilot also leaves Acxiom’s consent-gated form,
electronic routes, address matching, postal forwarding or delivery, and profiles outside Germany
out of scope. See the [German authority and timing review](legal-sources.md#germany-pilot-review).
For future broker coverage, Austria is the first candidate for reusing
German-language instructions with local controller and authority checks.
France is a separate candidate for testing a localized route under the
shared GDPR workflow. Prioritization is provisional pending user demand
and verified local broker instructions.

## Germany postal access and erasure

The [optional operator import](operator-catalogue.md#import-germany-postal-access-and-erasure)
adds two inactive routes for confirmed Germany profiles. Public sources were
reviewed on **2026-12-10**.

| Controller and eligible records                                                                                                                                                                 | Reviewed request and destination                                                                                             | Initial matching details and evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Jannausch Dialogmarketing GmbH. People in advertising-relevant roles at German companies whose business contact data may be in its address catalogue.                                           | **Access**, free-form letter to Jannausch Dialogmarketing GmbH, Valdorfer Straße 91, 32602 Vlotho, Germany.                  | Sections 1–3 identify the controller and records. Section 9 asks for name and company, expressly accepts a letter, and describes the Article 15 request and possible further checks. Select a reply email or current address separately so the broker can arrange a secure response. [Address catalogue notice](https://www.jannausch.de/datenschutz-adressenverlag/), [imprint](https://www.jannausch.de/impressum/)                                                                                                                                                      |
| Media Information Systems Deutschland GmbH. People whose address data may be in the German consumer marketing database, for example when it is named as the address source on an advertisement. | **Deletion / erasure**, letter to Media Information Systems Deutschland GmbH, Fritz-Kneidl-Str. 5a, 82031 Grünwald, Germany. | FAQ section 8 expressly describes erasure and refers to the published controller contacts. Sections 6–7 explain why it matches records for objections by name and postal address. The app uses that minimum for this letter. Section 8 gives no fixed erasure fields. The controller notice and imprint confirm the postal address. [Recipient FAQ](https://www.mediainformationsystems.de/datenschutz-faq-fuer-beworbene/), [privacy notice](https://www.mediainformationsystems.de/datenschutzerklaerung/), [imprint](https://www.mediainformationsystems.de/impressum/) |

Prepare each route separately. For Jannausch, save the employer of the person
named in the request as an **Employer name** in the Vault and select it for
matching. Choose one contact for the reply. The private receiving address is
available on instances with [receiving configured](correspondence.md#optional-resend-receiving).
A selected Vault email or current postal address is disclosed to the broker
for replying. For Media Information Systems, choose one current address for
matching and explicitly choose the postal reply address. The two choices can
use the same address. The approval and any regenerated letter or reminder
carry the selected reply contact.

The published initial instructions do not prescribe an account, date of birth
or identity document for these letters. A controller may ask for further
verification in a particular case. Mail delivery, matching, language acceptance,
responses and results remain unobserved.

Media Information Systems describes erasure from the marketing database as a
separate choice from an advertising objection and suppression. It says erased
details may be collected again and states a three-year retention period for the
request and reply. Its Swiss parent and any processing beyond the German
marketing database fall outside this route. Review the statutory grounds and
exceptions for the individual case. [Recipient FAQ, sections 5–8](https://www.mediainformationsystems.de/datenschutz-faq-fuer-beworbene/),
[Germany legal review](legal-sources.md#germany-postal-access-and-erasure)

Other reviewed candidates remain outside the import.

- **Deutsche Post Adress** asks for its own signed access form by post. The
  approved-letter workflow here records the exact letter and does not prepare
  that separate form. [Privacy page, “Fragen zum Datenschutz?”](https://www.deutschepost.de/de/p/postadress/datenschutz.html)
- **Experian / infoscore Consumer Data** publishes a postal self-disclosure
  path that asks for date of birth among the matching details. The Vault
  excludes that field. [Self-disclosure instructions](https://www.experian.de/selbstauskunft)
- **Lusha** publishes a German business-contact opt-out notice, but its linked
  hosted form did not expose a reviewable set of fields. Its removal flow
  needs separate review. [German notice, “Opt-out-Recht”](https://www.lusha.com/legal/hinweis-zu-personenbezogenen-daten/),
  [linked form](https://www.lushaprivacy.com/removal-form/)

## Why the demonstration data is invented

1. **No scraping.** Brokermogger does not crawl broker sites, does not bypass
   CAPTCHAs or logins and does not violate terms of service. A seed built from
   scraped pages would contradict that rule on the first line of the project.
2. **No copying of third party databases.** Broker lists compiled by other
   projects or vendors are their work and often carry licence terms. Shipping a
   copy inside an AGPL project would be both a licence problem and free riding.
3. **No unverified claims about real companies.** A record says what a company
   collects, how it answers requests and how trustworthy its contact address is.
   Publishing that about a named company without verifying it is a factual claim
   the project cannot stand behind, and a wrong claim can damage a real business
   as well as the user who relies on it.
4. **A demo must be safe to run.** Anyone can clone the repository and run
   `npm run db:seed`. If the seed contained real addresses, an experiment would
   turn into unsolicited mail to real privacy teams.

The fictional data exists to show the product: the categories, the
verification ladder, the coverage model, the hard cases and the states the user
interface has to render. It is not a broker directory.

## What the fictional data set contains

- 44 brokers spread over all eight categories, at least four per category.
- Fictional coverage rows for the original eight example jurisdictions, including at least ten brokers each
  for California and Germany and at least five each for Brazil, India, Australia
  and Singapore.
- Every verification status from `UNVERIFIED` to `RESPONSE_BEHAVIOR_VERIFIED`,
  plus one `DEPRECATED` and one `INACTIVE` record.
- Three `RESTRICTED` records that stand for the hard cases: a credit bureau like
  source, a court and public record source and a fraud risk source. They all
  require manual review and their notes explain why.
- Aliases, contact methods (email, web form, privacy portal, postal, one API
  placeholder and one deletion platform placeholder for a California broker) and
  at least one `BrokerSeedSource` per record with `sourceType = DEMO_FICTIONAL`.

Every seed source carries the same warning: the record is illustrative and must
be replaced with independently verified data before it is used to contact
anyone.

## Safety switches

| Field                      | Value in demo data         | Meaning                                                         |
| -------------------------- | -------------------------- | --------------------------------------------------------------- |
| `isDemoData`               | always `true`              | The record is fictional and the seed owns it.                   |
| `productionSendingEnabled` | always `false`             | Nothing may be sent to this record.                             |
| `productionUnsafeFlag`     | `true` on 5 records        | Known to be unusable, for example a bounced or dormant contact. |
| `manualReviewRequired`     | mostly `true`              | A human has to look at the request before it can be approved.   |
| `riskTier`                 | `STANDARD` to `RESTRICTED` | Elevated and restricted tiers always force manual review.       |

`defineBroker()` in the data module sets `isDemoData` and
`productionSendingEnabled`, so the data list cannot switch either of them on.
The database enforces the same rule from the other side: the check constraint
`broker_production_sending_requires_verification` rejects
`productionSendingEnabled = true` unless the record is active, not flagged as
unsafe, not soft deleted, has a `sourceUrl`, has a `lastVerifiedAt` and has a
verification status of `CONTACT_VERIFIED`, `REQUEST_METHOD_VERIFIED` or
`RESPONSE_BEHAVIOR_VERIFIED`.

## Turning a record into production usable data

A maintainer promotes a record by verifying it, level by level. Each level adds
a claim the instance is willing to defend.

1. **`SOURCE_FOUND`** - you found the company's own privacy page. Set
   `sourceUrl` to that page and `lastVerifiedAt` to the day you looked at it.
   Record where the information comes from in a `BrokerSeedSource` row with a
   real `sourceType` (`OFFICIAL_PRIVACY_PAGE` or `PUBLIC_REGISTRY`) and
   `isDemo = false`.
2. **`CONTACT_VERIFIED`** - the privacy contact is confirmed from that source,
   not from a directory or from guesswork. Set the `BrokerContactMethod` to
   `isVerified = true` with `verifiedAt`, `verifiedBy` and a `sourceUrl`, and
   write in `verificationNote` how you confirmed it.
3. **`REQUEST_METHOD_VERIFIED`** - you know which channel the company actually
   accepts requests on and what it asks for. Fill `verificationRequirements`
   honestly, including whether an account or an identity document is demanded.
4. **`RESPONSE_BEHAVIOR_VERIFIED`** - you have observed real responses. Fill
   `knownResponseBehavior` with the typical response time, whether an
   autoresponder replies and the rejection reasons you have seen.
5. **Enable sending.** Set `isDemoData = false`, keep `productionUnsafeFlag`
   false, make sure `isActive` is true and only then set
   `productionSendingEnabled = true`. Sending additionally requires
   `ALLOW_EXTERNAL_SENDING=true` in the environment and the
   `sending.enabled_by_admin` system setting, and each individual request still
   needs the user's explicit approval.

Two more fields belong to the promotion:

- `confidenceScore` (0 to 100) should follow the verification level rather than
  optimism. The demo data uses roughly 10 to 20 for unverified records and 75 to
  85 for records with observed behaviour.
- `riskTier` stays `ELEVATED` or `RESTRICTED` whenever a request can expose the
  user, cannot legally succeed, or requires documents the product does not
  collect.

**The seed leaves your record alone once `isDemoData` is false.** The writer in
`prisma/seeds/brokers.ts` skips those rows and reports them as skipped in the
summary. As long as a record is demo data, the seed owns it: it refreshes every
field and removes aliases, contact methods, coverage rows and seed sources that
are no longer part of the shipped data.

## Importing your own verified data

The demo data is not meant to be edited into a production list. Keep your own
data separate so that `git pull` never fights with it.

1. Write your records as a JSON or CSV export of your own research, with one
   entry per broker and the same field names as `BrokerSeed` in
   `prisma/seeds/data/brokers.ts`.
2. Add a script under `scripts/` that reads your file and calls the same Prisma
   models the seed writer uses. Reuse the child row handling in
   `prisma/seeds/brokers.ts` as a template: upsert on `slug`, on
   `(brokerId, alias)`, on `(brokerId, type, value)` and on
   `(brokerId, jurisdictionId)` so that repeated imports stay idempotent.
3. Set `isDemoData = false` on everything you import. That is what keeps the
   demo seed from touching your rows, and it is also what makes the record
   eligible for production sending later.
4. Give every imported record at least one `BrokerSeedSource` row with the real
   source, the retrieval date and `isDemo = false`, so the origin of the claim
   stays visible in the admin area.
5. Decide per record whether you also want to delete the demo rows. Removing
   them is a plain delete by slug; keeping them is harmless because they cannot
   be used for sending.

If you would rather not run a script, the admin area can create and verify
brokers by hand. The same rules apply: a source, a verification date, a verified
contact and an explicit decision to enable sending.

## Re-running the seed

`npm run db:seed` is idempotent. Running it twice produces the same rows, the
second run reports every record as updated instead of created, and the counts
stay stable. Demo accounts are only created when `SEED_DEMO_USERS=true`.
