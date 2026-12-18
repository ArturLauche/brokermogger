# Self-hosting first-run verification

Acceptance matrix for the self-hosting first-run onboarding change (branch
`louche/self-hosting-first-run-onboarding`). Results were filled in by the
integrating main agent on 2026-12-17 after the verification runs logged below.
Every fixture is synthetic; email is mock and external sending is disabled in
every run configuration.

> Note on AC wording: the AC identifiers (A1–A3, B1–B3, C1–C4) follow the
> master task. The expectation texts below were inferred from the shared
> contract by the QA agent; the main agent reconciled the wording with the
> master task during integration.

## How to run

| Check                                                             | Command                                                                                                                                                     |
| ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unit (QA agent files)                                             | `npx vitest run --project unit tests/unit/setup`                                                                                                            |
| Integration (needs `postgres-test` on 5433, own `_test` database) | `npm run test:integration -- tests/integration/setup/firstRunBootstrap.test.ts`                                                                             |
| Browser journeys (production gate per `.github/workflows/ci.yml`) | `CI=true npm run test:e2e` (includes `e2e/first-run-admin.spec.ts`, `e2e/first-run-user.spec.ts`)                                                           |
| CLI install path                                                  | `npm run db:install-catalogue` (dry run), `npm run db:install-catalogue -- --apply`                                                                         |
| Full gates                                                        | `npm run typecheck`, `npm run lint`, `npm run format`, `npm run check:env`, `npm run test`, `npm run test:integration`, `npm run build`, `npm run test:e2e` |

## Acceptance matrix

| AC    | Expectation (Erwartung)                                                                                                                                                                                                                                                                                                                 | Result | Evidence (Beleg)                                                                                                                                                                                                                                                                         |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AC-A1 | On a fresh instance the instance admin sees the missing catalogue on `/admin/setup`: heading "Instance setup", checklist (`data-testid="setup-checklist"`), readiness section "Request readiness by region", head summary distinguishing "Service running" from "First request possible".                                               | pass   | `e2e/first-run-admin.spec.ts` test 1 passed in the browser run (production standalone build, 2026-12-17); `tests/integration/setup/firstRunBootstrap.test.ts` (empty-schema plan/checklist)                                                                                              |
| AC-A2 | The admin installs the reviewed catalogue with one click ("Install reviewed catalogue", `data-testid="install-catalogue-button"`) or via `npm run db:install-catalogue -- --apply` (default dry run). Idempotent re-run, exit codes 0/1/2 as in `scripts/upgrade-catalogue.ts`, target label from `prisma/catalogue/databaseTarget.ts`. | pass   | `e2e/first-run-admin.spec.ts` test 2 passed (browser click, button unmounts after install, checklist flips to ok); CLI verified against a fresh migrated database: dry run exit 0, apply `applied`/exit 0, re-apply `already-current`/exit 0; integration plan → apply → re-apply passed |
| AC-A3 | After installation the readiness rows (`data-testid="readiness-row"`) report the reviewed routes as ready and a user can prepare a request (draft to review page, no outbound email).                                                                                                                                                   | pass   | `e2e/first-run-admin.spec.ts` tests 2–3 passed (LiveRamp row ready, draft reaches review page); `tests/integration/setup/firstRunBootstrap.test.ts` (readiness rows flip)                                                                                                                |
| AC-B1 | German postal path after catalogue installation: postal letter prepared and approved for manual submission; nothing suggests email delivery; `outboundEmail` count for the request is 0.                                                                                                                                                | pass   | `e2e/first-run-user.spec.ts` B1 passed in the browser run (germany pack import audited via `admin.broker_catalogue_upgraded`)                                                                                                                                                            |
| AC-B2 | Manual California opt-out (LiveRamp US-CA) after the reviewed catalogue install: approved for manual submission, no removal guarantee claimed, `outboundEmail` count 0.                                                                                                                                                                 | pass   | `e2e/first-run-user.spec.ts` B2 passed in the browser run                                                                                                                                                                                                                                |
| AC-B3 | Unsupported region (US-NY): understandable no-route explanation (`data-testid="route-negative-state"`), no draft can be generated, request count stays 0.                                                                                                                                                                               | pass   | `e2e/first-run-user.spec.ts` B3 passed in the browser run (no-approved-route and sending-disabled explanations visible, request count 0)                                                                                                                                                 |
| AC-C1 | No demo users and no fictional/demo brokers in any production installation path (`isDemoData=true` count 0, demo slugs absent, demo account emails absent, production sending disabled everywhere).                                                                                                                                     | pass   | `tests/integration/setup/firstRunBootstrap.test.ts`; `tests/unit/setup/productionCatalogueSubset.test.ts`; `e2e/first-run-admin.spec.ts` test 2 DB assertions; CLI run DB check: 0 demo brokers, 0 users                                                                                 |
| AC-C2 | No new environment variables; no changes to `prisma/schema.prisma` or `prisma/migrations`; `package.json` carries only the pre-agreed `db:install-catalogue` script and stays in sync with the lockfile.                                                                                                                                | pass   | Main-agent diff review (no schema/migration changes, lockfile untouched); `npm run check:env` passed (42 variables); `npm ci` runs in CI                                                                                                                                                 |
| AC-C3 | Existing verification steps are not bypassed: authorization only via `lib/permissions/policy.ts`, status changes only via `lib/requests/stateMachine.ts`, audit only via constants from `lib/audit/actions.ts`, errors as `AppError` from `lib/core/errors.ts`, Zod at the boundaries, `process.env` only in `lib/config/env.ts`.       | pass   | `tests/integration/setup/firstRunBootstrap.test.ts` (non-admin rejection, audit assertions); main-agent code review; `npm run lint` passed (architecture rules enforced by ESLint)                                                                                                       |
| AC-C4 | UI contract: English calm factual copy, no emojis, WCAG 2.2 AA (labelled inputs, `aria-describedby`, visible focus, status never by colour alone, semantic headings, keyboard paths), empty/loading/error/success states on every new screen, agreed testids and copy per shared contract item 5.                                       | pass   | `e2e/first-run-admin.spec.ts` test 1 passed in the browser; main-agent copy/markup review. Note: no new Axe scan was added for the new screens; existing Axe coverage (`public`, `broker-recommendations`, `redesign-quality`, `broker-readiness`, `request-history`) is unchanged       |

## Comparison matrix (self-hosted first run vs reference configuration)

Result values: `pass`, `fail`, `not run`. "Reference" here means the documented
reference configuration below; no hosted instance was accessible (see the live
parity section).

| Case (Fall)                                    | Expectation (Erwartung)                                                                                                                                                                         | Result  | Evidence (Beleg)                                                                                                                                                                                                                                                                                                                                  |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sign-in / roles (Anmeldung/Rollen)             | Magic-link sign-in works on a fresh instance; the first admin can be granted the instance-admin role; non-admins are refused on `/admin/setup` (404/forbidden, FORBIDDEN in repositories).      | pass    | Browser run: magic-link sign-in delivered via mock mail on a fresh database; `tests/integration/setup/firstRunBootstrap.test.ts` (non-admin rejection). Note: the browser specs grant the admin role via a DB update; the `INSTANCE_ADMIN_EMAILS` promotion path is documented in `docs/production-deployment.md` but was not browser-tested here |
| Regional request paths (regionale Antragswege) | After catalogue installation the reviewed routes are preparable per region (US-CA opt-out, DE postal); unsupported regions show the no-route explanation and create nothing.                    | pass    | `e2e/first-run-user.spec.ts` B1–B3 passed in the browser run; `tests/integration/setup/firstRunBootstrap.test.ts` (readiness rows)                                                                                                                                                                                                                |
| Templates (Vorlagen)                           | Published request templates exist per supported request type after installation; missing templates surface as `missing-template` readiness with an admin deep link.                             | pass    | `tests/integration/setup/firstRunBootstrap.test.ts`; `tests/unit/setup/instanceReadiness.test.ts`; B1 uses the published templates in the browser                                                                                                                                                                                                 |
| Documents (Dokumente)                          | Generated letters render for review with reveal protection; postal letters download as approved text; no document leaves the instance without approval.                                         | pass    | `e2e/first-run-user.spec.ts` B1 (review page, approved letter flow) passed in the browser run; existing `e2e/germany-pilot.spec.ts` not re-run locally (CI covers it)                                                                                                                                                                             |
| Sending (Versand)                              | No outbound email in any first-run journey (`outboundEmail` count 0); both sending switches (`ALLOW_EXTERNAL_SENDING`, `sending.enabled_by_admin`) stay off; manual routes never imply sending. | pass    | `e2e/first-run-admin.spec.ts` test 3 and `e2e/first-run-user.spec.ts` B1–B2 DB assertions passed in the browser run; `ALLOW_EXTERNAL_SENDING=false` in every run configuration                                                                                                                                                                    |
| Worker (background jobs)                       | No send jobs are created by first-run journeys; job handling is unchanged from the reference behaviour.                                                                                         | pass    | Browser gate ran with server + worker; only magic-link ledger entries were created by sign-ins; no send jobs from first-run journeys. Full existing e2e/integration suites not re-run locally (CI covers them)                                                                                                                                    |
| Status (Status)                                | Request statuses follow `lib/requests/stateMachine.ts` only (prepared → approved for manual submission → waiting after recorded submission); readiness statuses stay within the contract union. | pass    | `e2e/first-run-user.spec.ts` B1–B2 passed; `tests/unit/setup/contractSurface.test.ts` passed; diff review: `lib/requests/stateMachine.ts` unchanged                                                                                                                                                                                               |
| Export (Export)                                | Account export behaviour is unchanged by the first-run change.                                                                                                                                  | not run | Unchanged code area (no export files in the diff); not re-run locally — CI full suite covers it                                                                                                                                                                                                                                                   |

## Live parity against a hosted reference

**Not verified.** This workspace had no access to a hosted reference instance,
so no live parity claim is made. Parity may only be claimed after someone with
access runs the comparison matrix above against that instance.

### Documented reference configuration (documentation only, not verified)

The isolated synthetic reference target defined by `prisma/seeds/demo.ts`
(`assertDemoTarget`) and the browser gate in `playwright.config.ts` /
`.github/workflows/ci.yml`:

| Setting                     | Reference value                                                                             |
| --------------------------- | ------------------------------------------------------------------------------------------- |
| `DATABASE_URL`              | `postgresql://bm_demo:<64 hex>@demo-db:5432/bm_demo?schema=public` (isolated demo database) |
| `APP_ENV`                   | `development`                                                                               |
| `APP_BASE_URL` / `AUTH_URL` | `http://127.0.0.1:3100` (identical)                                                         |
| `EMAIL_PROVIDER`            | `mock` (no real provider; refused in production)                                            |
| `ALLOW_EXTERNAL_SENDING`    | `false`                                                                                     |
| `STORAGE_BACKEND`           | `local`                                                                                     |
| `INSTANCE_ADMIN_EMAILS`     | empty (admins are granted explicitly)                                                       |
| Browser schema              | dedicated `*_test` database/schema, mock mail directory, external sending disabled          |

## Main-agent verification log (2026-12-17)

Environment: own disposable PostgreSQL container (reached via the `docker` host
alias on port 55433; databases `brokermogger_louche_test`, `brokermogger_e2e_test`,
`brokermogger_cli_check`). The pre-existing `postgres-test` on port 5433 belongs
to another session and was left untouched. Browser gate: production standalone
build (`SKIP_ENV_VALIDATION=true NODE_ENV=production npm run build` +
`prepare:standalone`) plus `npm run worker`, CI-mirroring env (`APP_ENV=staging`,
`AUTH_TRUST_HOST=true`, `AUTH_URL`/`APP_BASE_URL=http://127.0.0.1:3000`, mock
mail, `ALLOW_EXTERNAL_SENDING=false`, shared absolute `MOCK_EMAIL_DIR` and
`STORAGE_LOCAL_DIR`).

| Gate                                                                    | Result                                                                                                                                                                                                                                 |
| ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run check:env`                                                     | pass (42 variables)                                                                                                                                                                                                                    |
| `npm run typecheck` (tsc6 + native TS7)                                 | pass, exit 0 (re-run after every fix)                                                                                                                                                                                                  |
| `npm run lint`                                                          | pass, exit 0 (re-run after every fix)                                                                                                                                                                                                  |
| `npm run format:check`                                                  | pass                                                                                                                                                                                                                                   |
| `npm run test` (unit + components)                                      | pass, 824/824 tests, 120 files (final re-run after all fixes)                                                                                                                                                                          |
| Integration: new first-run + engine tests                               | pass, 5/5 (`firstRunBootstrap` 3, `install` 2)                                                                                                                                                                                         |
| Integration: `tests/integration/seed/`                                  | pass, 61/61                                                                                                                                                                                                                            |
| Integration: audit + operator/coverage/liveramp/manualSubmission domain | pass, 84/84                                                                                                                                                                                                                            |
| CLI `db:install-catalogue` on fresh migrated DB                         | pass: dry run exit 0, apply `applied`, re-apply `already-current`, exactly one `admin.catalogue_installed` audit event, 0 demo brokers, 0 users                                                                                        |
| Browser: `e2e/first-run-admin.spec.ts` + `e2e/first-run-user.spec.ts`   | pass, 6/6 in 46.9 s against the production standalone build                                                                                                                                                                            |
| `docker compose config` (prod + dokploy)                                | pass, both manifests valid, services intact                                                                                                                                                                                            |
| Production `npm run build`                                              | pass, exit 0                                                                                                                                                                                                                           |
| `bash -n` + `shellcheck scripts/bootstrap-env.sh`                       | pass                                                                                                                                                                                                                                   |
| Not run locally                                                         | remaining integration files (other domain/auth/jobs/rateLimit), full existing e2e suite, `npm run test:docker` smoke, Dokploy live run, live hosted-reference parity — CI covers the suites; Dokploy and live parity remain unverified |

Browser-gate environment notes (for anyone reproducing locally): dev mode
(`npm run dev`) fails the strict console-error fixture on HMR WebSocket errors
in containerized environments — use the CI production gate. Standalone mode
requires `AUTH_TRUST_HOST=true` with `AUTH_URL`/`APP_BASE_URL` set, otherwise
Auth.js rejects sign-in before any email is sent. Host-published Docker ports
are reachable via the `docker` host alias from this dev container, not via
`localhost`.

Integration fixes made by the main agent during integration (all covered by the
rerun gates above):

1. `catalogue-installed` checklist item `fixHref` changed from `/admin/setup`
   to `null` (self-link on the setup page; the install form sits directly below
   the checklist). Two unit-test assertions updated to the corrected contract.
2. Engine false-readiness bug fixed: broker presence in
   `readStepPresence` now requires `isDemoData=false` and `deletedAt=null`, so a
   demo-occupied or operator-archived shipped slug stays missing and is reported
   as a conflict instead of signalling a false "installed" state (found by
   `tests/integration/catalogue/install.test.ts`).
3. CLI apply now writes exactly one `admin.catalogue_installed` audit event via
   `systemActor` when the install changed something (mirroring the admin-UI
   wrapper); no event on a no-op re-run.
4. `/admin/setup` unmounts the install form once the catalogue is fully
   installed (before/after visibility per AC-A3; matches the browser spec).
5. `/requests/new` renders the `sending-disabled` negative state also when no
   reviewed ways exist (previously only inside the ways section, which does not
   render when empty), so disabled sending is distinguished early per the task
   requirement.
6. `e2e/first-run-admin.spec.ts`: the page-wide `getByRole("alert")` count
   assertion now excludes Next.js's built-in `#__next-route-announcer__`
   (a visually hidden `role="alert"` div present on every App Router page);
   the intent — no error feedback from the install — is unchanged.

## Test files added by the QA agent

| File                                                 | Covers                                                                                                                                                                                                       |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `tests/integration/setup/firstRunBootstrap.test.ts`  | Plan → apply → status → idempotent re-apply through the instance-admin wrapper (audit only on change), no demo data, readiness flip, failure injection and convergence, checklist shape, non-admin rejection |
| `tests/unit/setup/productionCatalogueSubset.test.ts` | Pure data invariants of the production-safe seed subset (runs without a database)                                                                                                                            |
| `tests/unit/setup/instanceReadiness.test.ts`         | Pure derivation tests for `deriveInstanceReadinessRows`, `deriveSetupChecklist`, `selectPublishedTemplate` (all readiness statuses, checklist items)                                                         |
| `tests/unit/setup/installEngine.test.ts`             | Pure engine helpers: step status, install state, apply status, conflict derivation (demo-occupied/archived slugs), fingerprint stability                                                                     |
| `tests/unit/setup/contractSurface.test.ts`           | Guard for the agreed export names and status unions                                                                                                                                                          |
| `e2e/first-run-admin.spec.ts`                        | AC-A1/A3 browser journey (checklist `data-status` flip, install button, readiness rows)                                                                                                                      |
| `e2e/first-run-user.spec.ts`                         | AC-B1/B2/B3 browser journeys (postal, manual opt-out, `route-negative-state` with `data-kind`)                                                                                                               |

## Review-fix round (PR #165 review threads)

Fixes applied after the kilo-code review, each verified against the code before
implementation; gates rerun (typecheck, lint, format, unit 827, integration
including the new tests, `bash -n` + `shellcheck`, bootstrap script behavior):

1. **Install presence honors operator deactivation** (CRITICAL, accepted in
   part): `readStepPresence` now counts only active, non-archived rows for
   jurisdictions, legal rules and request templates, so deactivating a shipped
   row reports it missing instead of signalling "installed". Brokers
   deliberately keep row-existence presence: most shipped entries are sourced
   drafts imported inactive for operator opt-in (`epsilon`, `peopleconnect`),
   and an operator-deactivated route is surfaced per route in the readiness
   matrix (`missing-broker-route` with a fix link). Pinned by two new
   integration tests in `tests/integration/setup/firstRunBootstrap.test.ts`.
2. **Recovery audit for no-op installs** (CRITICAL, accepted): the audit is
   appended after the data commits, so a lost audit write used to leave the
   install permanently unaudited. `ensureCatalogueInstallAudit` (shared by the
   admin-UI wrapper and the CLI) now writes one recovered event marked
   `recovered: true` when a no-op run finds no audit event for the current
   content fingerprint (stored as a 16-character prefix; the metadata scrubber
   drops opaque values of 40+ characters), and nothing when the event exists.
3. **Setup page revalidation** (WARNING, accepted):
   `installReviewedCatalogueAction` calls `revalidatePath("/admin/setup")`
   after the apply (and on error, since writers commit per row).
4. **Pending-translation block keyed on fallback-expanded channels**
   (WARNING, rejected with evidence): the block matches the runtime letter
   selection, which prefers jurisdiction scope over channel — pinned by
   `tests/integration/domain/operatorTemplates.test.ts` ("prefers local
   wording, then the exact channel within each location for every route":
   a published jurisdiction EMAIL letter wins over a generic POSTAL letter for
   a POSTAL route). Keying the block on the selected letter's channel would
   report ready while a pending higher-precedence letter would silently change
   what users receive.
5. **Unguarded admin count** (WARNING, accepted, improved): the count degrades
   to `null` (honest "could not be read", `action-required`) instead of
   rejecting the page or claiming no admin exists.
6. **Missing-template fix link channel filter** (WARNING, accepted): the draft
   deep-link now only matches drafts whose channel can serve the blocked route.
7. **Failed-migration ordering** (SUGGESTION, accepted): `failed > 0` is
   reported before `applied === 0`, so an all-failed history is not told
   "no migrations have been applied".
8. **Pending-migration detection** (SUGGESTION, partially accepted): the app
   image carries no Prisma CLI and no migrations directory (the separate
   migrate image does), and the Compose topology gates the app on a successful
   migrate run, so in-process pending detection is not possible. The checklist
   detail now names the newest applied migration so operators can compare it
   with the release notes; `prisma migrate status` remains the operator tool.
9. **bootstrap-env.sh `--force` warning** (WARNING, accepted): the refusal and
   the `--force` path now name every regenerated value (`AUTH_SECRET`,
   `ENCRYPTION_KEYS`, `BLIND_INDEX_KEY`, `POSTGRES_PASSWORD`/`DATABASE_URL`)
   and `--force` on an existing `.env` requires typing `REGENERATE`.
10. **e2e spec robustness** (CI verify failure, fixed): the install spec's
    safety invariants (demo brokers, demo users, production sending) are now
    before/after deltas around the install click instead of absolute zeros,
    because the full suite shares one schema and earlier specs legitimately
    seed practice data (`workers: 1`, `fullyParallel: false`, so no concurrent
    writers inside a test).
