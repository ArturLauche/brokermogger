# Contributing

English for product UI, code and docs. Keep the tone calm and factual.

## Setup

1. `npm ci`
2. `docker compose up -d postgres postgres-test`
3. `npm run db:migrate && npm run db:seed`
4. `npm run dev` (and `npm run worker:dev` for background jobs)

Integration tests need `postgres-test` on port 5433. Run `npm run verify`
before pushing; CI also runs `npm run test:integration`, `npm run build` and
`npm run test:e2e`. `package.json` and `package-lock.json` must stay in sync.

The dev container reaches Postgres and MinIO through the host alias `docker`.
On a workstation the same services are on `localhost`. Never commit `.env`;
`.env.example` is the reference.

Product and architecture rules are in [`AGENTS.md`](AGENTS.md). UI screens must
match [`docs/ui-spec.md`](docs/ui-spec.md).

## Pull requests

Keep changes small and focused. Explain the user-visible effect, the tests you
ran, and any migration or deployment step.

### AI agents and AI-assisted work

AI work is welcome, but it must be visible. Do not present generated code as
your own hand-written work.

- **Disclose the model.** State the exact model slug in the PR description, for
  example `Model: gpt-5.1-codex`. The slug is what the provider or harness
  reports, not a product or family name.
- **Name the agent, not just the model.** Say which harness ran the work, and
  its version when known.
- **State what it touched.** One line: files, areas or decisions.
- **List every model that contributed**, with the scope each covered. Note a
  mid-PR model switch and where it happened.
- **Assume extra scrutiny.** The author remains responsible for every line: it
  must follow `AGENTS.md`, pass the checks above, and be reviewable without
  guessing what the agent meant.
- **Never invent a slug.** If the exact slug is unknown, write
  `Model: unknown` and explain why.

Example header:

```text
Model: <provider/model-slug>
Agent: <tool or harness, version>
Scope: <what the agent changed>
Human review: yes/no
```
