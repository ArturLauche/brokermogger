# D2 foundation release note — broker request routes

D2 delivers route-level identity for broker request handling as an explicitly
**phased foundation**. The schema, domain contract, seed declarations and
backfill land now; the strict route-aware request-time behavior is deferred to
the D2b wiring wave listed at the bottom. Opt-in strict coverage and
conditional STATUTORY binding preserve legacy behavior in this wave and are not
completion of D2 behavior.

## Storage deviation: coverage-review satellite

The five coverage-review fields (`legalRuleVersionId`, `requiresLegalReview`,
`sourceUrl`, `reviewedAt`, `reviewedBy`) live on a **one-to-one satellite
table `BrokerJurisdictionCoverageReview`** keyed by `coverageId`, not as
columns on `BrokerJurisdictionCoverage`. The legacy coverage table keeps its
exact prior shape — no new scalar, index or foreign key — so shipped
catalogue configurations and their frozen fingerprints are untouched. This
deviates from the original spec sketch (which placed the fields as coverage
columns) and was adopted to keep the unmodified catalogue-upgrade gates green.

Semantics:

- **Satellite absence is the fail-closed default** (`requiresLegalReview`
  true, no binding, no recorded review). Strict opt-in reads deny on an
  absent row, an unselected relation, an uncleared flag, or a null/invalid
  binding.
- The satellite is mutable operational state, not an append-only
  review-history ledger. Deleting a coverage row cascades to its satellite
  (matching the former column lifetime); deleting a bound legal-rule version
  SetNulls the satellite binding, and strict reads fail closed on NULL.
- `BrokerRequestRoute`, the route lifecycle contract
  (`assertRouteCreationStatus` at creation, `assertRouteTransition` for every
  later status write; direct ACTIVE/RETIRED creation forbidden until an
  operator-activation workflow with `activatedAt`/`activatedBy` and audit
  evidence exists), and `RemovalRequest.brokerRequestRouteId` are unchanged
  by this deviation.

## What lands in this wave

- Additive migration `20261224010000_broker_request_routes`: `BrokerRouteStatus`
  enum, `BrokerRequestRoute`, `BrokerJurisdictionCoverageReview`, and
  `RemovalRequest.brokerRequestRouteId`, with indexes/FKs. No `ALTER TABLE` on
  `BrokerJurisdictionCoverage`. On this D1-deferred replay (base `74505e9`)
  the D1 migration `20261224000000` is not present — D1 is deferred — and the
  D2 migration is semantically self-contained: it references only pre-D1
  tables (`Broker`, `Jurisdiction`, `BrokerContactMethod`, `LegalRuleVersion`,
  `BrokerJurisdictionCoverage`, `RemovalRequest`).
- Follow-up migration `20261225162403_live_route_identity` enforces at most
  one live route across all statuses except RETIRED for a broker, jurisdiction,
  right and channel. Archived rows also fall outside this partial unique index.
  A successor gets a new ID. The original request keeps its original route ID,
  and PostgreSQL restricts deletion of referenced routes. This is a storage
  contract. There is no operator command to retire or replace a route in this
  release. Backfill preserves a withdrawal and never creates its successor.
  If a live successor already exists, backfill recognizes it and leaves it alone.
- Domain contract in `lib/brokers/routes.ts` and `lib/brokers/coverage.ts`
  (strict coverage reads are opt-in via `enforceLegalReview` plus the
  satellite relation select; legacy callers keep prior semantics).
- Seed writers emit the **base-shaped legacy payload** from
  `sourcedBrokerSeedData`; a separate helper
  (`sourcedBrokerCoverageReviewData`) carries coverage-review declarations and
  is consumed only after the legacy rows exist, in the same transaction.
- Admin boundary: `saveBrokerCoverage` keeps its existing external command and
  conditional STATUTORY write-time rule (bound version must be reviewed /
  in-force for the jurisdiction and support every supported request type),
  writes review metadata through the satellite in the same transaction under
  the same broker lock, and leaves the satellite untouched when the command
  omits review fields. A changed coverage type or expanded right on a cleared
  claim requires an explicit review decision. Broker, contact and coverage
  edits invalidate affected current routes under the parent lock. Review and
  activation dates and actors move into the invalidation audit event. Source
  and evidence notes remain historical until a new review. Archived and
  retired routes remain unchanged.
- Reviewed backfill `scripts/backfill-broker-routes.ts`: dry-run by default,
  explicit `--apply`, single transaction, demo-data exclusion, create-only
  routes, missing-values-only satellite writes, fail-closed legal-version
  binding and idempotent re-runs. Only a single active contact on the declared
  channel with the original destination and verification evidence qualifies.
  A legal rule covering additional rights cannot expand the broker declaration.
  R2 copies a source URL only. Contact checks and retrieval dates stay with
  their source records. Each changed broker gets a transactional system audit
  event with counts. Preview and unchanged runs write no audit records.

## Required post-import backfill

The Germany admin form and CLI import inactive brokers and templates. Both
report route and coverage record presence separately. A current import can
still have a pending backfill. Neither status authorizes sending.

1. With the target instance configured, run `npx tsx scripts/backfill-broker-routes.ts`
   for a read-only preview. Review the entire catalogue plan, including
   proposed demotions outside Germany and any skipped or ambiguous entries.
2. If the plan is acceptable, run `npx tsx scripts/backfill-broker-routes.ts --apply`.
   Apply locks the broker rows and recalculates the plan in one transaction.
3. Preview again and check the remaining warnings. Resolve uncertain evidence
   through human review. Re-running the importer cannot override local decisions.

The dormant route-bound checks require a verified destination, valid matching
requirements and current route and coverage evidence even during preparation.
Only legacy drafts can omit a destination. The initial template key applies to
the initial letter. Follow-ups and final reminders resolve their own publications.
The route-bound checks remain separate from normal request generation.

## Actual affected rows (worker-reported; requires actual HEAD DB revalidation — not orchestrator-verified)

The counts and tables in this section are worker-reported from a disposable
database rehearsal and have not been re-validated against the actual HEAD
schema by the orchestrator. They are recorded here for traceability only.

### R1 — blanket demotions (legacy `coverageType` → UNKNOWN)

Blanket multi-jurisdiction coverage rows recorded without per-jurisdiction
evidence demote their legacy `coverageType` to `UNKNOWN` (ruling Q3); notes
and all other legacy fields are untouched, and satellite absence keeps the
fail-closed default. Brokers remain candidates; per-jurisdiction reviewed
voluntary rows keep their value. The final reports demote **832 coverage rows
across 15 brokers** (worker-reported; requires actual HEAD DB revalidation):

| Broker             | Rows demoted |
| ------------------ | ------------ |
| acxiom             | 56           |
| fullcontact        | 69           |
| zoominfo           | 69           |
| apollo-io          | 69           |
| lusha              | 55           |
| cognism            | 55           |
| hunter-io          | 55           |
| rocketreach        | 59           |
| criteo             | 69           |
| lotame             | 69           |
| the-trade-desk     | 69           |
| dun-and-bradstreet | 69           |
| beenverified       | 23           |
| whitepages         | 23           |
| spokeo             | 23           |

Preserved / not demoted:

- **kaspr** — 59 rows keep `VOLUNTARY_OPT_OUT` with the recorded P0 limitation
  note (P0 fix preserved; breadth follow-up F-02a is resolved later via
  evidence-justified per-jurisdiction routes or UNKNOWN).
- **lexisnexis-risk-solutions** — already `UNKNOWN` at base (P0 downgrade), so
  no demotion applies.
- **epsilon**, **peopleconnect** — coverage rows are already `UNKNOWN` at base
  (entries without a verified manual route default to UNKNOWN), so the R1
  already-UNKNOWN guard skips them.

R2 (singleton satellite metadata) and R3 (singleton STATUTORY demotion)
matched no rows in this dataset. A second apply produces zero writes
(worker-reported idempotency: all routes/packages report `existing`, no demotions; requires actual HEAD DB revalidation).

### Declared Germany routes (created, REVIEWED)

Five route declarations are created by the backfill, all status `REVIEWED`
with the original recorded maintainer reviews as evidence (R4 amendment —
the existing 2026-12-09/10 human reviews plus R3 first-party re-verification;
no fresh legal review is implied):

| Route (broker slug)                   | Request type | Channel | Review evidence                                                | Bound legal rule                                   |
| ------------------------------------- | ------------ | ------- | -------------------------------------------------------------- | -------------------------------------------------- |
| acxiom-deutschland                    | SUPPRESSION  | POSTAL  | reviewedAt 2026-12-09, reviewedBy "Brokermogger source review" | gdpr-objection-and-consent-withdrawal (Art. 21(2)) |
| az-direct                             | SUPPRESSION  | POSTAL  | reviewedAt 2026-12-09, reviewedBy "Brokermogger source review" | gdpr-objection-and-consent-withdrawal (Art. 21(2)) |
| deutsche-post-direkt                  | SUPPRESSION  | POSTAL  | reviewedAt 2026-12-09, reviewedBy "Brokermogger source review" | gdpr-objection-and-consent-withdrawal (Art. 21(2)) |
| jannausch-dialogmarketing             | ACCESS       | POSTAL  | reviewedAt 2026-12-10, reviewedBy "Brokermogger source review" | gdpr-access-rectification-erasure (Art. 15)        |
| media-information-systems-deutschland | DELETION     | POSTAL  | reviewedAt 2026-12-10, reviewedBy "Brokermogger source review" | gdpr-access-rectification-erasure (Art. 17)        |

Each declared coverage row also receives a satellite row with
`requiresLegalReview=false`, the same review references, and the resolved
in-force version binding (created only where the existing row is still
untouched/default/unreviewed; an operator's recorded review, cleared flag or
existing binding is never overwritten). The bound version's own
`requiresLegalReview=true` surfaces as an advisory on the route, not a
blocker (ruling Q1).

### R3 research note enrichments (notes only)

First-party re-verification notes were added without changing destinations,
routes, or activation states:

- germany-brokers.ts: AZ Direct processing time typically 1–2 weeks (max 4)
  with datenschutz@az-direct.com presented as the easiest channel (post still
  accepted); the Acxiom page names authority HBDI Wiesbaden (Postfach 3163,
  65021 Wiesbaden).
- germany-postal-rights.ts: Jannausch notice restructured to 12 sections,
  "Stand: Oktober 2026", naming LDI NRW (Kavalleriestraße 2-4, 40213
  Düsseldorf); media-information-systems FAQ "Stand: 25.07.2025" (page
  modified 2026-11-18) naming BayLDA (Postfach 1349, 91504 Ansbach);
  deutsche-post-direkt PDF "Stand: 06.12.2021" with the Art. 21(III) vs 21(2)
  citation nuance (same right/consequence pair).

### Open legal-review question

Deutsche Post Direkt authority routing (the Art. 21(III) vs 21(2) citation
nuance) remains an open legal-review question; no destination change is made in
this wave.

## D2b wiring wave — mandatory before D6

The following must be integrated and verified before D6 (request-generation
behavior) unblocks:

1. `lib/requests/requests.ts` route stamping on generated requests.
2. Strict route-aware behavior in choices / readiness / catalog /
   brokerReadiness (selecting the satellite relation and opting in).
3. `adminBrokerRoutes` repository operations with `ActorContext` plus central
   audit action strings (added centrally in `lib/audit/actions.ts` by the
   orchestrator).
4. Central `lib/admin/brokerCommands` schemas (the review-field extension
   currently lives locally in `adminBrokers.ts`).
5. `prisma/catalogue/germany.ts` fresh-import emission of route declarations
   and satellite rows (F-D2-6; until then run the backfill post-import).
6. `lib/brokers/requirements.ts` route-aware requirement resolution.
7. Domain integration test extensions covering the wired behavior.

D6 remains blocked until D2b is integrated and verified.

## Failure-path hardening (review fixes B1–B4)

Static review of the first satellite commit found four failure-path blockers;
all are fixed and covered by dedicated integration tests:

- **B1 — missing binding fails closed.** When a declared `legalRuleKey` exists
  but no reviewed in-force version binds, the backfill and the seed emitters
  never create REVIEWED/ACTIVE routes and never clear a STATUTORY review:
  route creation stays UNVERIFIED with a null binding and null review evidence
  (deterministic identity preserved), satellite packages are skipped (absence
  stays the fail-closed default), and reports state the **actual persisted**
  route status/binding rather than the declaration's aspiration. Seed emitters
  resolve the binding in-transaction (`selectBindableVersion`) or stay
  fail-closed. Existing routes remain create-only/never overwritten.
- **B2 — R3+R2 idempotency.** UNKNOWN rows are excluded from R2 on every run,
  so an R3 demotion in a previous run can never fall into R2 on a re-run; R2
  still applies to eligible non-blanket, non-UNKNOWN rows. Fixtures with
  exactly one verified contact and exactly one official source prove
  dry-run/apply/re-run with zero writes after the first apply and byte-identical
  state (including `updatedAt`).
- **B3 — missing-values-only preserves every non-null field.** Human review is
  an explicitly cleared flag or complete `reviewedAt`+`reviewedBy` evidence — a
  bare retrieval timestamp is source retrieval, not human review. R2 and
  declared-package patches fill each missing field independently and never
  overwrite an existing `reviewedBy`, binding, cleared flag, or operator value;
  partial-metadata fixtures prove eligible later completion without
  overwriting operator evidence.
- **B4 — admin validates the resulting state.** `saveBrokerCoverage` loads the
  current coverage row and satellite under the existing broker lock and
  validates the **resulting** coverage+review state: an edit that omits review
  fields but would leave a cleared STATUTORY claim without a reviewed in-force
  binding supporting every resulting request type is rejected atomically with
  VALIDATION_FAILED. Valid legacy commands still work and leave the satellite
  untouched.

## Failure-path hardening (review fixes B5–B6)

Static review of the B1–B4 commit found two residual statutory-binding
bypasses; both are fixed and covered by dedicated integration tests:

- **B5 — no STATUTORY clearance without validating the resulting binding.**
  Before any coverage-review clearance, the backfill computes the actual
  resulting coverage+satellite state in the same transaction. The resulting
  binding is an existing non-null binding (preserved, but validated) when
  present, otherwise the declared key resolved against **every** resulting
  `supportedRequestTypes` entry — route-only binding may use the route request
  type, coverage clearance never does. When the resulting binding is absent or
  invalid, no clearance happens: the flag stays true/absent, every non-null
  operator field and any existing binding is preserved, a pre-existing invalid
  cleared row is reported as `existing` (never silently rewritten), strict
  reads stay fail-closed, and the report states the actual persisted state with
  a warning. A null binding may be filled from a valid declared version.
  Tests: wrong-binding fixture (binding preserved + flag true + skipped +
  warning + strict deny + zero-write re-run), valid existing-binding control
  (eligible completion without overwriting operator evidence), multi-type
  coverage where the declared version supports the route type but not every
  coverage type (no clearance), and a pre-existing invalid-cleared-row control
  (accurate `existing` report, no rewrite, strict deny).
- **B6 — an absent `legalRuleKey` on a STATUTORY claim is a binding failure,
  not a voluntary case.** In both the backfill and the seed emitters, a
  STATUTORY route/coverage declaration without a key stays fail-closed: route
  creation is UNVERIFIED with a null binding and null review evidence, and the
  satellite stays absent (or keeps `requiresLegalReview=true`). Voluntary
  no-key declarations keep their prior behavior (REVIEWED with a null binding;
  cleared satellite with a null binding) because no statutory binding is
  required. Tests: synthetic STATUTORY no-key fixtures through both the
  backfill (injectable `entries`) and the seed emitters
  (`seedRealBrokerDrafts` entries), a voluntary no-key control through both,
  and dry-run/apply/re-run zero-write proofs.

## Failure-path hardening (review fixes B5a/B6a/B5b)

Static review of the B5–B6 commit found three further blockers; all are fixed
and covered by dedicated integration tests:

- **B5a — packages read the resulting state, not the load-time snapshot.**
  The backfill loads brokers once, but R1/R3 demotions and R2/package
  satellite writes earlier in the same run change the state a declared
  package must reason about (a declared row blanket-demoted to UNKNOWN by R1
  could otherwise receive a cleared satellite from its stale VOLUNTARY
  snapshot). The run now records an explicit resulting-state overlay —
  resulting `coverageType` per demoted row and resulting satellite row per
  written satellite — computed from the run's own decisions identically in
  dry-run and apply, so both modes agree. Packages read resulting
  coverageType/request types/satellite through the overlay, and a resulting
  UNKNOWN coverage type (demoted earlier in the run or already unknown)
  blocks clearance entirely. Tests: an R1-blanket declared entry proving
  dry-run/apply report agreement, no clearance on the demoted rows, accurate
  reports, and a zero-write re-run.
- **B6a — route key and coverage key are independent declarations.** The
  backfill coverage package now resolves the coverage key
  (`verifiedManualRoute.legalRuleKey`) against every resulting coverage
  request type, mirroring the seed emitters; the route key
  (`routeSeed.legalRuleKey`) governs route creation for the route request
  type only. One-sided missing keys therefore behave identically through
  both paths: a valid route key with an absent coverage key leaves the
  satellite absent while the route binds; an absent route key with a valid
  coverage key leaves the route UNVERIFIED while the satellite clears and
  binds. Mismatched keys resolve against their own scopes. Tests:
  one-sided missing-key fixtures in both directions through backfill and
  seed emitters, plus mismatched-key scope coverage (positive and
  negative); voluntary no-key controls preserved.
- **B5b/B6b — accurate reporting on route-level failure.** Route-level
  warnings now state the route outcome only (they no longer claim the
  coverage review "is not cleared" without checking persisted state), and
  the package no longer blanket-skips on route-level binding failure: it
  evaluates its own key and resulting satellite state, reports `existing`
  when a cleared row is already persisted (with a cleared-but-invalid
  warning and strict-read fail-closed semantics) and `skipped` otherwise,
  preserving operator state in both cases. Tests: route-level failure with
  a pre-existing invalid-cleared satellite (dry-run/apply/re-run, satellite
  preserved byte-for-byte, strict reads deny) and a valid-cleared control
  (reported `existing` with no false invalid-binding warning, strict reads
  confirm).

## Verification record (worker-reported; orchestrator re-verifies)

Replay provenance: every count in this section is historical worker-reported
evidence from the source line (`83ae1d8`/`a4a9e27`, D1-included base), not
evidence about this D1-deferred replay's HEAD. On this replay DB execution is
prohibited, so the DB-backed bullets below (migration deploy, targeted
integration, the catalogueUpgrade integration run, backfill rehearsal) are
UNRUN here. The brokerRoutes 22/22 count is `83ae1d8`-era evidence: the two
follow-up tests added in `a4a9e27` (24 tests at source HEAD) have no recorded
executed run, and this replay's integration tests are UNRUN.

- `prisma generate` + `prisma migrate deploy` on fresh disposable schemas: OK.
- `npm run typecheck` (both compilers): native (tsgo) EXIT 0 and js-api
  (tsc6) EXIT 0 on the final code. (tsc6 needed a quiet memory window on the
  shared host — swap was 100% full and concurrent sessions' compilers were
  OOM-killed repeatedly; the successful run completed with zero diagnostics.)
- ESLint (type-aware) and Prettier on all changed files: OK.
- Unit (`tests/unit/brokers`, `tests/unit/seeds`, `tests/unit/jurisdiction`): 247 passed / 19 files.
- Unmodified `tests/integration/seed/catalogueUpgrade.test.ts`: 7/7 passed
  (standalone on a fresh schema and inside the final full run).
- Targeted integration (full `tests/integration/seed` + domain generation,
  approvalDispatch, channelLegalBasis, operatorBrokers) on a fresh disposable
  schema: 15/15 files, 138/138 tests passed, including germanyReadiness 12/12,
  brokerRoutes 22/22 — historical worker-reported `83ae1d8` evidence, not a
  run on this replay (fail-closed binding, report accuracy, R3+R2 idempotency
  fixtures, partial-metadata preservation, B5 resulting-binding validation:
  wrong-binding preservation, valid existing-binding completion, multi-type
  clearance denial, pre-existing invalid-cleared-row reporting; B6 absent-key
  fail-closed through backfill and seed emitters plus the voluntary no-key
  control; B5a resulting-state overlay with R1-blanket declared-entry
  dry-run/apply agreement; B6a one-sided route/coverage keys in both
  directions through both paths plus mismatched-key scope; B5b/B6b
  route-level-failure reporting with pre-existing invalid-cleared and
  valid-cleared satellites), brokerCoverageReview 9/9 (satellite
  storage/admin contract incl. B4 resulting-state validation),
  operatorBrokers 6/6 unmodified, and ZA results.
- Backfill rehearsal on a disposable database (25 brokers, 985 coverage rows):
  dry-run wrote nothing; apply produced 832 R1 demotions across 15 brokers
  (kaspr 59 rows preserved), zero R2/R3 writes, zero warnings, 5 declared
  Germany routes created REVIEWED with valid bindings, and 5 coverage-review
  satellites created cleared+bound; legacy rows before/after differ only by
  demoted `coverageType` (plus `updatedAt`) on exactly the 832 demoted rows —
  zero other legacy field drift; re-run state fully identical including
  `updatedAt` (zero writes, all routes/packages reported existing); append-only
  (AuditLog UPDATE/DELETE blocked) and immutable-catalogue (PUBLISHED version
  DELETE blocked) triggers verified active after migration; legacy coverage
  table keeps its base 10 columns; all disposable schemas/databases dropped
  afterward and verified absent.
- Not run in this wave (deferred/out of scope): the full 78-file integration
  suite, e2e, builds, `npm run verify`. Node runtime v24.24.0 vs `.nvmrc`
  26.14.0 — no CI parity claimed.
