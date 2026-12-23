# Working agreements for Brokermogger

Brokermogger is an open source privacy request desk. Users prepare, approve,
send and track privacy requests against data brokers. The product is free, self
hostable and must never behave like a black box.

This file is for AI coding agents. Read [`CONTRIBUTING.md`](CONTRIBUTING.md)
too: it is the source of truth for process (setup, CI, test debugging, PR
rules). This file is the source of truth for product and architecture rules.

## Disclosure (required for every agent PR)

Follow the [AI agents section of `CONTRIBUTING.md`](CONTRIBUTING.md#ai-agents-and-ai-assisted-work).
In short, the PR description must state:

- the exact **model slug** (for example `Model: gpt-5.1-codex`), never a
  friendly name; if unknown, write `Model: unknown` and say why, never guess;
- the agent or harness, with its version when known;
- which files or areas the agent changed.

Undisclosed agent PRs are closed.

## Product rules (non negotiable)

1. **No billing.** No subscription, payment, pricing, checkout or paywall code,
   tables, environment variables or copy. Limits are operational fair use only
   and are always explained in the UI (see `docs/fair-use.md`).
2. **No guarantees.** Never claim guaranteed removal or a legal right the
   jurisdiction does not clearly provide. Uncertain legal logic sets
   `requiresLegalReview` and carries a source URL, confidence and review date.
3. **Nothing leaves the instance without explicit user approval.** Broker
   contact requires an approved snapshot, a valid consent record, a sendable
   broker and `ALLOW_EXTERNAL_SENDING=true` (default `false`; env validation
   rejects it together with `EMAIL_PROVIDER=mock`).
4. **Data minimisation.** No date of birth, no government ID by default, no
   biometrics, no financial data, no children's data. Every collected field has
   a visible "Why we ask this" explanation.
5. **No scraping**, no CAPTCHA bypass, no login bypass, no terms violations. If
   automation is unsafe, create a manual task instead.

## Architecture rules

ESLint (`eslint.config.mjs`) enforces the first three; do not add
`eslint-disable` to get around them.

- **`lib/**` is framework free.** It must not import `next`, `next/*` or
  `@/app/*`. The only exceptions are `lib/auth/requestContext.ts` and
  `lib/auth/guards.ts` (NextAuth needs request-scoped Next APIs). Keep domain
  logic unit testable without a browser or database where possible.
- **Database access goes through repositories.** Only `lib/db/**`,
  `workers/**`, `prisma/**`, `scripts/**`, `tests/**` and `e2e/**` may
  import `@/lib/db/client` or instantiate `PrismaClient`. Everything else uses
  `lib/db/repositories/*`, which take an `ActorContext` and scope every query
  by ownership. Prisma types and enums may be imported anywhere.
- **Configuration comes from `env`.** Only `lib/config/env.ts` (plus config
  files, `prisma/`, `scripts/`, `workers/`, `tests/`, `e2e/`) may read
  `process.env`. Add a new variable to `lib/config/env.ts`, `.env.example`
  and the compose/CI files together; `npm run check:env` fails on drift.
- Authorization: `can` / `requirePermission` from
  `lib/permissions/policy.ts`. Never re-implement a permission check.
- Status changes: `assertTransition` from `lib/requests/stateMachine.ts`.
  Never write `status` without it.
- Audit actions: only the strings in `lib/audit/actions.ts`.
- Errors: `AppError` subclasses from `lib/core/errors.ts` with a stable
  `AppErrorCode`.
- Logging: `createLogger()` and `safeMeta()` from
  `lib/observability/logger.ts`. No `console` outside scripts, tests and
  workers; never log personal data.

## Security and data rules

- Personal identifiers are stored with `encryptField()` and, where lookups are
  needed, `blindIndex()` (both in `lib/security/crypto.ts`). Masked previews
  come from `lib/security/masking.ts`.
- Anything that can reach an outbound message goes through
  `lib/security/sanitize.ts` first: no raw user input in headers, no
  unescaped HTML, no CR/LF, no invisible unicode.
- Append-only tables (`AuditLog`, `RemovalRequestEvent`, `RequestSnapshot`,
  `ConsentRecord`) and versioned catalogue rows (`LegalRuleVersion`,
  `RequestTemplateVersion`) are protected by database triggers. Corrections
  are new rows, never updates or deletes.
- Schema changes are new migrations under `prisma/migrations/` created with
  `npm run db:migrate`. Never edit an existing migration.
- Validate with Zod at every boundary: server action input, route handler
  input, webhook payload, job payload.

## UI rules

- shadcn/ui components from `components/ui`, Tailwind v4 with CSS variables.
  Screens must match `docs/ui-spec.md`.
- Every screen needs empty, loading, error and success states.
- WCAG 2.2 AA: labelled inputs, `aria-describedby` error linkage, visible
  focus, status never by colour alone, semantic headings, keyboard paths.
- Tone: calm, factual, no fear marketing, no urgency tricks, no emojis.
- Sensitive values are masked by default with an explicit reveal action.

## Repository map

| Path | Contents |
| --- | --- |
| `app/` | Next.js App Router pages, route handlers (`app/api`), server actions |
| `components/` | React components; `components/ui` is shadcn/ui |
| `lib/` | Domain logic by area (`requests`, `permissions`, `security`, `db`, `jobs`, ...) |
| `workers/` | Background job worker (`worker.ts`) and health check |
| `prisma/` | `schema.prisma`, migrations, seed (`seed.ts`, `seeds/`, `catalogue/`) |
| `tests/` | Vitest: `unit`, `components`, `integration`, `performance` |
| `e2e/` | Playwright specs |
| `scripts/` | Env/deployment checks, catalogue tools, Docker smoke test |
| `docs/` | Design and operations docs (UI spec, privacy retention, deployment, ...) |

## Commands

```bash
npm run dev              # Next.js dev server
npm run worker:dev       # background job worker (watch mode)
npm run verify           # check:env + typecheck + lint + format:check + test
npm run typecheck        # TS 6 (JS API) and native TS 7, noEmit, no incremental
npm run lint             # eslint
npm run format           # prettier --write (CI runs format:check)
npm run test             # unit + component tests
npm run test:integration # needs `docker compose up -d --wait postgres-test` (port 5433)
npm run test:e2e         # Playwright (see CONTRIBUTING.md for the production setup)
npm run db:migrate       # prisma migrate dev
npm run db:seed          # demo brokers, jurisdictions, legal rules, templates
```

Before finishing any change, run `npm run verify` (or at least typecheck,
lint, format and `npm run test`) plus the integration or e2e tests for the
area you touched. Full CI steps: `.github/workflows/ci.yml`.

## Gotchas

- **Two compilers on purpose.** `typecheck` runs TypeScript 6 via the
  `typescript` alias (needed by Next and typescript-eslint) and native
  TypeScript 7 via `@typescript/native`. Keep both pins. Always use
  `npm run typecheck`, never a bare `tsc`.
- **Lockfile sync.** CI uses `npm ci`; any `package.json` change must update
  `package-lock.json` in the same commit. CI also runs `npm audit` and
  `npm run audit:dependencies`.
- **Node version** comes from `.nvmrc`; run `npx prisma generate` after
  `npm ci --include=dev`.
- **Environment.** Copy `.env.example` (services on `localhost`). Never commit
  `.env`.
