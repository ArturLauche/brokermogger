# Brokermogger

Brokermogger is a free, open-source workspace for preparing, approving and tracking privacy requests to data brokers. Review the exact message, recipient and delivery channel before authorising a request. External broker email is disabled by default.

The included catalogue contains fictional examples, two inactive sourced drafts and one verified manual route: LiveRamp's California opt-out. An operator must verify real broker contacts, methods and coverage before enabling sending. The LiveRamp route prepares a manual submission only; the user completes the broker's form. Brokermogger does not provide legal advice or guarantee removal.

[Try the demo](#try-the-demo) · [Run locally](#run-locally) · [Deploy](#deploy) · [Documentation](#documentation) · [Security](#security)

## How it works

1. **Check a goal and location first.** On `/availability`, see reviewed routes, missing coverage and fictional practice options without a profile. This is a catalogue check, not a search for your information.
2. **Set up a profile.** Sign in with a magic link and provide only the identifiers you need. Acting on behalf of another adult requires their consent. Dates of birth, government IDs, biometrics and children's data are not collected by default.
3. **Prepare a request.** Choose brokers and edit the letter. Brokermogger uses published jurisdiction rules and labels voluntary requests when no supported statutory basis applies.
4. **Review and approve.** Confirm the exact message, recipient, reply address and delivery channel. Approval locks that version. Email still requires valid consent, a verified broker method and enabled sending. Portal and postal submissions stay manual.
5. **Track the outcome.** Record submissions and receipts, review correspondence and prepare follow-ups when eligible. Export a masked report or explicitly confirm a sensitive copy. Account deletion blocks access immediately and queues cleanup.

Operators maintain broker contacts, templates, legal rules and fair-use settings. The admin console includes job recovery, worker health and audit verification.

## Try the demo

Use a **local** Docker daemon and recent Docker Compose v2. From the repository root, opt into a separate practice instance. No project `.env`, real addresses or mail provider needed.

```bash
docker compose -p brokermogger-demo -f docker/compose.demo.yml up -d --build --wait
```

1. Open [Check request options](http://127.0.0.1:3100/availability). Pick deletion and Germany, then **Practise with fictional brokers**. Zero real routes is expected in this demo.
2. Enter a made-up email such as `demo@example.org`. The app writes mail to a private Docker volume. In your own terminal, list the local messages and open the newest sign-in file by name. Don't share sign-in links or publish this mailbox.

   ```bash
   docker compose -p brokermogger-demo -f docker/compose.demo.yml exec app ls -1t /data/mail
   docker compose -p brokermogger-demo -f docker/compose.demo.yml exec app cat /data/mail/REPLACE_WITH_FILENAME
   ```

3. Open that link locally. Use only a **fictional** name, contact and residence. Pick one practice broker, prepare a draft and inspect its exact recipient and message. Stop at review; nothing has been sent.

The isolated project provisions random local keys, PostgreSQL 16, migrations, fictional brokers, rules, templates, a worker, local storage and mock mail. Only the app binds to host loopback. It creates no users and never imports real brokers. The normal app and worker never run this installer. Repeating the command keeps your demonstration data; the seed refuses a partial or non-demo catalogue rather than overwriting it. Stop with `docker compose -p brokermogger-demo -f docker/compose.demo.yml down`. Do not reuse the volumes, credentials or profile for production.

## Run locally

Use the Node.js version in [`.nvmrc`](.nvmrc) (the same version CI uses), npm and Docker Compose with PostgreSQL 16.

From a checkout, copy the example environment file:

```bash
cp .env.example .env
```

Set `AUTH_SECRET` to a random value, for example from `openssl rand -base64 32`. If you replace the local encryption settings, generate separate values for `ENCRYPTION_KEYS` (keep the `v1:` prefix when using key ID `v1`) and `BLIND_INDEX_KEY`. Never reuse the example secrets in production.

```bash
docker compose up -d --wait postgres
npm ci
npm run prisma:generate
npm run db:migrate
npm run db:seed
npm run dev
```

In a second terminal, start the background worker:

```bash
npm run worker
```

Open [localhost:3000](http://localhost:3000) and request a magic link. The mock provider writes it to `MOCK_EMAIL_DIR` (by default `.mail`); it does not send an email. Leave `ALLOW_EXTERNAL_SENDING=false` for local work.

If the Docker daemon is remote, set `DATABASE_URL` to the database host reachable from your machine instead of `localhost`. Development Postgres and MinIO ports bind to IPv4 loopback by default. Change `DEV_SERVICES_BIND_ADDRESS` only if you need to use a specific trusted interface.

### Run the development stack in Docker

After setting up `.env` as above, build and start the app, worker and their services:

```bash
docker compose --profile app up -d --build
```

This profile uses mock mail and keeps external sending off. After requesting a magic link at [localhost:3000](http://localhost:3000), read it from `/data/mail` in the app container. Docker stores these messages in the `mock-mail` volume, not in the host's `.mail` directory.

```bash
docker compose --profile app exec app ls -1t /data/mail
docker compose --profile app exec app cat /data/mail/REPLACE_WITH_FILENAME
```

Replace `REPLACE_WITH_FILENAME` with the latest message filename, then open the sign-in link in your browser.

### Checks

| Command                      | What it checks                                                                    |
| ---------------------------- | --------------------------------------------------------------------------------- |
| `npm run verify`             | Environment consistency, TypeScript, ESLint, formatting, unit and component tests |
| `npm run test:integration`   | PostgreSQL integration tests                                                      |
| `npm run test:e2e`           | Playwright browser journeys                                                       |
| `npm run audit:dependencies` | Repository dependency policy                                                      |

For integration tests, run `docker compose up -d --wait postgres-test` and set `TEST_DATABASE_URL` to a dedicated database whose name ends in `_test`. The sample URL uses port `5433`. Install the browser with `npm run test:e2e:install` before your first Playwright run.

[GitHub Actions](.github/workflows/ci.yml) runs the application checks, a production build, browser tests and the Docker smoke test. The CI workflow requires no GitHub secrets to be configured. The [dependency security workflow](.github/workflows/dependency-security.yml) also audits the app and migration packages on a schedule.

## Deploy

New instance? Start with the [Quickstart](docs/production-deployment.md#quickstart) in the production deployment guide: `bash scripts/bootstrap-env.sh` generates the `.env` with random secrets, then you finish setup at `/admin/setup` (first admin sign-in, **Install reviewed catalogue**, request readiness matrix). A [Dokploy variant](docs/production-deployment.md#dokploy) is documented there too.

**Before inviting people:** use a separate deployment, not the demo. Check migrations, health, worker and operator access. The admin overview distinguishes missing locations, real entries, German postal routes and the instance email gate. Test each intended goal in `/availability`; an active broker, rule or template on its own is not a usable route. The standard seed includes a real California manual opt-out, not automatic sending. German routes require a separate installation and human review of current sources, contacts, rights and wording. The bundled letters are English. Have any German translation reviewed and publish a new version deliberately; the application does not translate an approved letter on download.

Users approve the exact message and recipient. For postal submissions, download the approved A4 letter or its UTF-8 text fallback, check the address, post it personally and only then record the actual mailing date. A missing font glyph, changed approval or stale recipient must never produce a silently altered PDF. Mail gates stay independent of these manual steps.

Read the [production deployment guide](docs/production-deployment.md) before starting or upgrading an instance. Production uses separate app, worker and migration images. The app and worker share private storage for encrypted objects.

- Use a real HTTPS origin, unique secrets and private storage. For the bundled production Compose network, use the `postgres` service hostname in `DATABASE_URL`, URL-encode credentials, and set the explicit TLS mode described in the deployment guide.
- Before a public deployment, configure [reverse-proxy trust](docs/authentication-abuse-controls.md) and run `npm run check:deployment` with the actual environment. The `-- --single-user` mode is for private single-user instances only.
- Leave `ALLOW_EXTERNAL_SENDING=false` until the email provider, broker methods and consent flow are ready. See [catalogue administration](docs/operator-catalogue.md) for the separate sending gates.

Once configured, start the production stack:

```bash
docker compose -f docker-compose.prod.yml up -d --build
```

GitHub Container Registry images: `ghcr.io/arturlauche/brokermogger`, `ghcr.io/arturlauche/brokermogger-worker` and `ghcr.io/arturlauche/brokermogger-migrate`. Only pushes to `main` and `v*` tags publish images; PR builds do not.

## Documentation

- **Operators:** [Catalogue and administration](docs/operator-catalogue.md), [correspondence](docs/correspondence.md), [account exports](docs/account-exports.md)
- **Deployment:** [Environment reference](.env.example), [private-storage upgrade](docs/upgrade-private-storage.md), [privacy and retention](docs/privacy-retention.md)
- **Verification:** [Interface](docs/interface-verification.md), [performance](docs/performance.md), [dependency security](docs/dependency-security.md)

## Security

Report vulnerabilities privately using the process in [SECURITY.md](SECURITY.md). Operators should configure a monitored `SECURITY_CONTACT_EMAIL`. See [security verification](docs/asvs.md) for the project's application security checks.

## Licence

[AGPL-3.0-or-later](LICENSE).
