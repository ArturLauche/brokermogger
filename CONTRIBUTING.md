# Contributing

English for product UI, code and docs. Keep the tone calm and factual.

## Rules that patches must keep

- No billing, paywalls or paid-feature flags.
- No scraping, CAPTCHA bypass or login bypass.
- No children's data, date of birth, government ID or biometrics by default.
- Status changes go through `lib/requests/stateMachine.ts`.
- Authorization goes through `lib/permissions/policy.ts`.
- Prisma only from `lib/db/**`, workers, seeds and tests.
- `process.env` only from `lib/config/env.ts` and listed scripts.

## How to work

1. `npm ci`
2. `docker compose up -d postgres postgres-test`
3. `npm run db:migrate && npm run db:seed`
4. Make a small change.
5. `npm run typecheck && npm run lint && npm run format && npm run test`

`package.json` and `package-lock.json` must stay in sync. GitHub Actions runs `npm ci`, which fails if they drift (this is what took CI down when `lucide-react` was pinned to `0.31.0` while the lockfile expected `1.31.0`).

CI also runs `npm run check:env`, `npm run test:integration`, `npm run build` and `npm run test:e2e`. Integration tests need `postgres-test` on port 5433. The workflow needs no GitHub secrets.

UI screens must match `docs/ui-spec.md`.

## Run and debug the test suites

Use the Node version in `.nvmrc` and install the locked dependencies with
`npm ci --include=dev`, then run `npx prisma generate`. Run `npm run verify` for the environment, type, lint,
format, unit and component checks.

Type checks intentionally run two compilers (see the `typecheck:js-api` and
`typecheck:native` scripts): TypeScript 6 through the `typescript`
compatibility alias for tools that need the JS compiler API, and native
TypeScript 7 through `@typescript/native`, invoked by exact path. Keep both
pins until Next and typescript-eslint no longer require the legacy JS
compiler API and full frozen CI proves the shim can be removed. Use
`npm run typecheck` rather than a bare `tsc`, whose resolution can vary
between packages.

Start PostgreSQL with `docker compose up -d --wait postgres-test`. Set
`TEST_DATABASE_URL` using the port-5433 example in `.env.example` and run
`npm run test:integration`. The integration project deploys migrations and
resets application tables before each test. Give each concurrent invocation
its own disposable database with a name ending in `_test`. A single invocation
runs integration files serially. Routine workflow fixtures load the catalogue
for their scenario. The seed suites exercise the full seed writers.

Narrow a failure by passing a file and an optional test-name filter, for example
`npm run test:integration -- tests/integration/domain/approvalDispatch.test.ts`
or `npm run test:integration -- tests/integration/jobs/reports.test.ts -t "during storage"`.
For SQL diagnostics on synthetic data, rerun the failing test with
`TEST_LOG_QUERIES=true`. Leave query logging off when comparing timings.

For the production browser gate, follow the environment in
[`.github/workflows/ci.yml`](.github/workflows/ci.yml). Install Chromium with
`npm run test:e2e:install`, run `SKIP_ENV_VALIDATION=true NODE_ENV=production npm run build`,
and deploy migrations to a separate browser schema in the test database.
Run `CI=true npm run test:e2e` with that schema, mock mail, external sending
disabled and local storage shared by the standalone server and worker.
Inspect failures with `npx playwright show-report`. With Docker available,
run `npm run test:docker` for the separate-runtime and restore smoke check.

## AI agents and AI-assisted work

AI work is welcome, but it must be visible. Do not present generated code as
your own hand-written work.

- **Disclose the model.** Every pull request that was produced wholly or partly
  by an AI agent must state the **exact model slug** that wrote the code in the
  PR description, for example `Model: gpt-5.1-codex` or
  `Model: claude-sonnet-4.5`. The slug is the identifier the provider or harness
  actually reports, not a product name, a family name or a friendly label.
- **Name the agent, not just the model.** If a specific agent or harness ran
  the work (an IDE agent, a CLI agent, a review bot), say which one, plus its
  version if you know it.
- **State what it touched.** One line is enough: which files, areas or decisions
  the agent was responsible for.
- **List every model that contributed.** If several models touched the PR, name
  each one with the scope it covered. If the model changed mid-PR, note the
  switch and the commit or point where it happened.
- **Assume extra scrutiny.** The author of the PR stays responsible for every
  line: it has to follow `AGENTS.md`, pass the full check list above, and be
  reviewable by a human without guessing what the agent meant.
- **Never invent a slug.** If the exact model slug is unknown, write
  `Model: unknown` and explain why. A missing or fake disclosure is worse than
  an honest gap.

Example PR description header:

```text
Model: <provider/model-slug>
Agent: <tool or harness, version>
Scope: <what the agent changed>
Human review: yes/no
```
