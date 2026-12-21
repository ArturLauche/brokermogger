# Production deployment

This guide covers two ways to run Brokermogger in production: Docker Compose on
a host (`docker-compose.prod.yml`, [Quickstart](#quickstart) below) and Dokploy
(`docker-compose.dokploy.yml`, [Dokploy](#dokploy) section). Both build the same
three targets from `docker/Dockerfile`: `app` (Next.js standalone output,
static assets and traced runtime modules), `worker` (production dependencies,
generated Prisma client and job services) and `migrate` (a separate pinned
Prisma CLI with migrations and configuration). All targets run as UID/GID 1001.
The app contains no TypeScript, ESLint, Vitest, Playwright or Prisma CLI.
Development packages are excluded from the worker. Compilation bypasses
environment validation only during `next build`; the running app and worker
validate real configuration and reject example cryptography keys.

## Quickstart

Requirements: Docker Engine with Compose v2, and a reverse proxy on the host
that terminates HTTPS for your domain and forwards to `127.0.0.1:3000` (the app
publishes its port on loopback only). The proxy must overwrite one client-IP
header; you name that header in step 2.

1. Generate the environment file with random secrets:

   ```sh
   bash scripts/bootstrap-env.sh
   ```

   The script creates `AUTH_SECRET`, `ENCRYPTION_KEYS` (`v1:<base64>`),
   `BLIND_INDEX_KEY` and `POSTGRES_PASSWORD` with `openssl`, builds
   `DATABASE_URL` for the private Compose network, and asks only for your
   public HTTPS URL, sender address and email provider. It refuses to
   overwrite an existing `.env`. `--force` regenerates **all** secrets
   (`AUTH_SECRET`, `ENCRYPTION_KEYS`, `BLIND_INDEX_KEY`,
   `POSTGRES_PASSWORD`/`DATABASE_URL`) and requires typing `REGENERATE` to
   confirm: once data exists, new encryption keys make existing ciphertext
   undecryptable and break blind-index lookups, a new `AUTH_SECRET`
   invalidates sessions, and a new database password no longer matches an
   initialized Postgres volume. Back up the `.env` and the Postgres volume
   first, and never use `--force` on a running instance.

2. Edit `.env` and fill every line marked `TODO`:

   | Value                       | Meaning                                                                                        |
   | --------------------------- | ---------------------------------------------------------------------------------------------- |
   | `INSTANCE_ADMIN_EMAILS`     | Comma-separated addresses promoted to instance admin when their account is created at sign-in. |
   | `TRUSTED_PROXY_IP_HEADER`   | The single client-IP header your proxy overwrites: `x-real-ip` or `x-forwarded-for`.           |
   | `RESEND_API_KEY`            | Resend API key. Both the `resend` and `sandbox` providers send through Resend.                 |
   | `EMAIL_SANDBOX_REDIRECT_TO` | Only for `EMAIL_PROVIDER=sandbox`: every outbound email is redirected to this address.         |
   | `SECURITY_CONTACT_EMAIL`    | Monitored operator address shown in `/.well-known/security.txt`.                               |

   Production accepts `EMAIL_PROVIDER=resend` or `sandbox`; `mock` is rejected
   by `lib/config/env.ts` in production. With `sandbox`, sign-in links are also
   redirected to `EMAIL_SANDBOX_REDIRECT_TO`, so use an inbox you can read.

3. Build and start the stack:

   ```sh
   docker compose -f docker-compose.prod.yml up -d --build
   docker compose -f docker-compose.prod.yml logs --tail=100 migrate catalogue app worker
   ```

   The `migrate` container applies pending migrations, and the `catalogue`
   container automatically syncs the reviewed production catalogue
   (jurisdictions, legal rules, localized request templates, system settings and
   verified real-broker manual routes) before `app` starts. The one-shot catalogue
   job uses only `DATABASE_URL`; keep login, mail and encryption secrets in the
   application and worker containers. The install is idempotent, preserves
   operator edits, and never installs demo users or fictional brokers. If the
   catalogue install encounters a conflict (for example, an archived broker slug
   that collides with a reviewed entry), the
   `catalogue` container exits with code `2` so the conflict is never silently
   ignored; inspect `docker compose -f docker-compose.prod.yml logs catalogue`,
   resolve the conflict (or review `/admin/setup` after running a dry run), and
   re-run the deployment.

4. Open `https://<host>/admin/setup` and sign in with a magic link. Use an
   address listed in `INSTANCE_ADMIN_EMAILS`; that account is promoted to
   instance admin when it is created at first sign-in.

5. On the setup page, confirm the reviewed catalogue status (or click
   **Install reviewed catalogue** after an upgrade to apply any new entries on
   demand). You can also run `npm run db:install-catalogue -- --apply` directly
   against a migrated database. Demo users and fictional brokers are never
   installed by this path.

6. Read the **Request readiness by region** matrix on the same page. It lists
   one row per active jurisdiction and supported request type with its status,
   the reason and a deep link to the admin screen that fixes a gap. The page
   header distinguishes **Service running** from **First request possible**;
   the next section explains the difference.

## Service running vs first request possible

**Service running** means the technical stack is up: the `migrate` container
exited successfully, the app answers its readiness probe at
`/api/health/ready`, the worker heartbeat is fresh and sign-in works. This says
nothing about whether a request can actually be prepared or sent.

**First request possible** additionally requires the setup checklist on
`/admin/setup` to be complete:

- the database schema is migrated,
- the reviewed catalogue is installed (jurisdictions, legal rules and request
  templates are present),
- at least one instance admin account exists,
- the email provider is usable in production (`resend` or `sandbox` with its
  required values),
- the instance sending switch and the deployment sending flag are set
  deliberately (see below).

The **Request readiness by region** matrix derives one row per active
jurisdiction and supported request type from the real database state: active
jurisdiction, published legal rule versions, broker with jurisdiction coverage
and a verified contact method, request template with a published and approved
translation, and the instance sending settings. Each row carries a status
(`ready`, `missing-broker-route`, `missing-template`,
`missing-approved-translation`, `sending-disabled`, `jurisdiction-inactive`),
a human-readable reason and a deep link to the admin screen that resolves the
gap (`/admin/brokers/...`, `/admin/templates/...`, `/admin/legal-rules/...`,
`/admin/settings`).

Starting the instance never authorizes broker contact. No broker email leaves
the instance unless all of these hold: `ALLOW_EXTERNAL_SENDING=true`, the admin
sending switch is enabled, the broker method is verified and sendable, the
exact message snapshot is approved and a valid consent record exists. Portal
and postal routes stay manual: the user downloads the approved letter and
completes the submission themselves. Start with `ALLOW_EXTERNAL_SENDING=false`
and configure email delivery, verified broker methods and consent separately.
See [email deliverability](email-deliverability.md) and
[catalogue administration](operator-catalogue.md) for the separate gates.

## First admin

`INSTANCE_ADMIN_EMAILS` is a comma-separated list of email addresses. When an
address on that list signs in for the first time, its newly created account is
promoted to `INSTANCE_ADMIN` (`lib/auth/config.ts`, `createUser` event). Two
consequences:

- Set the list **before** the first start. Promotion happens only when the
  account is created; adding an address later does not promote an existing
  account.
- The address signs in through the normal magic-link flow. With
  `EMAIL_PROVIDER=sandbox`, the link is delivered to
  `EMAIL_SANDBOX_REDIRECT_TO` like every other outbound mail; with `resend`, it
  goes to the address itself, so the sending domain must be verified by then.

The first admin finishes the instance setup at `/admin/setup` (Quickstart steps
5 and 6) and can then manage brokers, templates, legal rules and settings in
the admin console.

## Upgrade

1. Back up first; see [Backup and restore](#backup-and-restore).
2. Deploy the new release: pull the new images or rebuild from the new
   checkout, then run `docker compose -f docker-compose.prod.yml up -d --build`.
   Keep `app` and `worker` on the same commit and restart them together.
3. Migrations run automatically: the `migrate` container applies pending
   migrations on start, and `app` and `worker` wait for it to exit
   successfully. If a container does not come up, inspect the migrate logs:

   ```sh
   docker compose -f docker-compose.prod.yml logs migrate
   ```

4. Re-run the catalogue installation; it is idempotent and safe to repeat.
   Either click **Install reviewed catalogue** on `/admin/setup` again, or run
   the CLI from a checkout whose `DATABASE_URL` points at the instance
   database. In a production-built worker or a production application environment,
   the CLI requires an explicit TLS mode for remote hosts, just as the
   production Compose setup does:

   ```sh
   npm run db:install-catalogue              # dry run: plan and status only, no writes
   npm run db:install-catalogue -- --apply   # apply the plan
   ```

   Exit codes: `0` success or already current, `1` operational error, `2`
   conflict or skipped entries. The command labels the target database with a
   fingerprint so a plan cannot be applied to a different database unnoticed.

   The apply writes exactly one `admin.catalogue_installed` audit event. The
   audit is appended after the data commits, so a crash in between can leave
   the catalogue installed without its audit event; the next no-op run then
   writes one recovered event marked `recovered: true` for the same content
   fingerprint, and further no-op runs write nothing.

5. Re-check the **Request readiness by region** matrix on `/admin/setup`. New
   catalogue versions can change route readiness, and the matrix reflects the
   current database state.

Use the [private-storage upgrade procedure](upgrade-private-storage.md) when
migrating an existing instance to the current storage layout.

## Troubleshooting

### Environment validation errors

The app and worker validate the environment at startup and refuse to start with
`Invalid environment configuration` listing every problem. Read them with
`docker compose -f docker-compose.prod.yml logs app worker`. The three most
common production errors and their fixes:

1. The message is:

   ```text
   EMAIL_PROVIDER=mock is not allowed in production. Configure resend or another adapter.
   ```

   `mock` only writes `.eml` files to disk and is rejected when
   `APP_ENV=production`. Fix: set `EMAIL_PROVIDER=resend` with `RESEND_API_KEY`
   (and a verified sending domain), or `EMAIL_PROVIDER=sandbox` with
   `RESEND_API_KEY` and `EMAIL_SANDBOX_REDIRECT_TO`. See
   [email deliverability](email-deliverability.md).

2. `APP_BASE_URL must use https in production.`

   Fix: set `APP_BASE_URL` (and `AUTH_URL`) to the public `https://` origin of
   the instance and terminate TLS at the reverse proxy. Plain `http` origins
   are only accepted outside production.

3. The message is:

   ```text
   Production login requires a verified ingress-overwritten TRUSTED_PROXY_IP_HEADER. For a private single-user instance only, explicitly acknowledge the shared ten-attempts-per-hour allowance with ALLOW_SHARED_AUTH_NETWORK_BUCKET=true; any caller can exhaust it for the entire instance.
   ```

   Without trusted client-IP attribution every caller shares one sign-in
   bucket, so a single caller can deny login to the whole instance. Fix:
   configure the ingress to overwrite exactly one numeric client-IP header
   (`x-real-ip` or `x-forwarded-for`), block direct access to the app port, and
   set `TRUSTED_PROXY_IP_HEADER` to that header. For a private single-user
   instance only, you may instead set `ALLOW_SHARED_AUTH_NETWORK_BUCKET=true`
   as an explicit acknowledgement. Follow the
   [reverse-proxy trust boundary checks](authentication-abuse-controls.md#configuring-an-ingress)
   and run `npm run check:deployment` with the actual environment before
   inviting users (`-- --single-user` only for private single-user instances).

Further startup refusals exist by design: `AUTH_SECRET` must be at least 32
characters in production and must not be an example value, `RATE_LIMIT_ENABLED`
must stay `true`, `STORAGE_BACKEND=memory` is not allowed, and `resend`
requires `RESEND_API_KEY` while `sandbox` requires
`EMAIL_SANDBOX_REDIRECT_TO`. The generated `.env` marks the values you still
owe as `TODO`; an unfilled value fails startup with a message naming it, which
is the intended checkpoint before the stack goes up.

### Migration failures

The `migrate` container must exit `0` before `app` and `worker` start; if it
fails, both stay down. Inspect the migrate logs with
`docker compose -f docker-compose.prod.yml logs migrate`. Common causes:

- `DATABASE_URL` points at `localhost` or a workstation database. Inside
  Compose the host must be the `postgres` service name.
- `DATABASE_URL` lacks an explicit `sslmode`. Use `sslmode=disable` for the
  private Compose network, `verify-full` for external databases.
- Credentials in `DATABASE_URL` are not URL-encoded, or do not match
  `POSTGRES_PASSWORD`.

Fix the value and re-run `docker compose -f docker-compose.prod.yml up -d`;
already-applied migrations are skipped. Never edit an applied migration file -
new changes require new migrations. If a migration failed halfway and the
database is inconsistent, restore from a backup instead of repairing by hand.

### Resuming after an aborted run

- `up -d --build` interrupted: re-run the same command. Compose converges to
  the desired state; the `migrate` container re-applies only pending
  migrations.
- Catalogue installation interrupted: re-run it. The engine is idempotent.
  Preview first with `npm run db:install-catalogue` (dry run, no writes), then
  apply with `npm run db:install-catalogue -- --apply`. Exit code `2` means
  conflicts or skipped entries - read the plan output before retrying.
- `scripts/bootstrap-env.sh` refuses to overwrite an existing `.env`. Do not
  use `--force` on an instance that already holds data: it regenerates all
  secrets (encryption and blind-index keys, `AUTH_SECRET`, and the database
  password), which makes existing ciphertext undecryptable, breaks account
  lookups, invalidates sessions, and no longer matches an initialized Postgres
  volume. It asks for an explicit `REGENERATE` confirmation; back up the
  `.env` and the Postgres volume first. Edit the existing `.env` instead.

## Backup and restore

Follow [backup and recovery](backup-and-recovery.md). In short: a usable backup
contains the PostgreSQL dump, the `private-storage` volume (or the S3 backend
state) and the matching encryption keyring with the blind-index key, kept in a
separately protected secret backup. Stop the `app` and `worker` writers
together for a consistent backup, record the commit, migration state and key
IDs with the backup, and rehearse a restore on disposable infrastructure
before relying on it. `npm run test:docker` rehearses the procedure with
synthetic data.

---

## Dokploy

This section is the Dokploy equivalent of the Compose quickstart; the steps are
independent of the Compose path above. Use `docker-compose.dokploy.yml` as the
compose file.

1. In Dokploy, create the service from this repository with
   `docker-compose.dokploy.yml` and enable **Isolated Deployments**.
2. Configure HTTPS routing for your domain to the `app` service on port `3000`.
   The Dokploy compose file publishes no host port; Dokploy's proxy reaches
   `app:3000` on the isolated network and terminates TLS there.
3. Set the secrets in Dokploy's **Environment** tab, not in the compose file.
   Generate the random values locally - for example with
   `bash scripts/bootstrap-env.sh` in a disposable checkout, or directly with
   `openssl rand -base64 32` (for `AUTH_SECRET`, `ENCRYPTION_KEYS` as
   `v1:<base64>`, `BLIND_INDEX_KEY`) and `openssl rand -hex 32` (for
   `POSTGRES_PASSWORD`) - paste them into the environment tab, then delete the
   local `.env`. Required values: `APP_BASE_URL`, `AUTH_URL`, `AUTH_SECRET`,
   `POSTGRES_PASSWORD`, `DATABASE_URL`, `ENCRYPTION_KEYS`,
   `ENCRYPTION_ACTIVE_KEY_ID`, `BLIND_INDEX_KEY`, `EMAIL_PROVIDER`,
   `EMAIL_FROM`, `RESEND_API_KEY` (plus `EMAIL_SANDBOX_REDIRECT_TO` when using
   `sandbox`), `INSTANCE_ADMIN_EMAILS`, `TRUSTED_PROXY_IP_HEADER` and
   `SECURITY_CONTACT_EMAIL`. `DATABASE_URL` uses the `postgres` service name on
   the isolated network with an explicit `sslmode=disable`, URL-encoded
   credentials and the same password as `POSTGRES_PASSWORD`.
   `TRUSTED_PROXY_IP_HEADER` must name the single client-IP header Dokploy's
   proxy overwrites; production refuses login while it is `none` (see
   [Troubleshooting](#environment-validation-errors)).
4. Deploy. The `migrate` service applies pending migrations and must complete
   successfully before `app` and `worker` start.
5. Open `https://<host>/admin/setup`, sign in as the first admin (an address
   from `INSTANCE_ADMIN_EMAILS`), click **Install reviewed catalogue** and read
   the **Request readiness by region** matrix - the same steps as steps 4 to 6
   of the [Compose quickstart](#quickstart).
6. Verify the trust boundary from outside the ingress as described in
   [Configuring an ingress](authentication-abuse-controls.md#configuring-an-ingress)
   before inviting users.

For upgrades, backups and troubleshooting on Dokploy, the
[Upgrade](#upgrade), [Backup and restore](#backup-and-restore) and
[Troubleshooting](#troubleshooting) sections apply unchanged; replace the
Compose commands with a redeploy in Dokploy.

---

## Compose reference

Set the values documented in `.env.example` through an uncommitted `.env`,
`docker compose --env-file`, or exported shell variables. Configure
`APP_BASE_URL` and `AUTH_URL` for the actual HTTPS origin. Set
`POSTGRES_PASSWORD` and `DATABASE_URL` independently: the URL must use
`postgres:5432` as its host inside Compose and percent-encode reserved
characters in credentials. Never pass a workstation's `localhost` database URL
into these containers.

`DATABASE_URL` still accepts the Prisma 6 pool settings. `?schema=` selects a
plain lowercase PostgreSQL schema for generated SQL **and** raw SQL; omitting it
uses `public`, while an empty, duplicated or quoted/mixed-case name fails at
startup. `?connection_limit=` maps to the pg pool size (default: 2 × available
parallelism + 1, following Prisma 6's CPU-derived default instead of a fixed 10). pg exposes one
acquisition timeout: `?pool_timeout=` takes precedence over `?connect_timeout=`
and defaults to 10 seconds (Prisma 6's pool timeout); it also bounds TCP
connection establishment. URL `?options=` values are preserved, but
`search_path` is rejected there because the schema parameter is authoritative.

Prisma 6 defaulted to `sslmode=prefer`, while pg defaults to plaintext when no
TLS setting is present. Production startup therefore requires an explicit
`sslmode` for non-loopback hosts. Use `sslmode=verify-full` (with
`sslrootcert` where a private CA is used) for external databases; for the
private Docker Compose network add `sslmode=disable` explicitly to
`DATABASE_URL`. Upgrade existing deployments by adding their intended
`sslmode` before restarting the app or worker.

The app's published port is loopback-only (`127.0.0.1:3000:3000`), for a reverse
proxy on the Docker host. Existing installations must update any older
`3000:3000` bindings, including overrides, and recreate the app before trusting
headers. For a containerized proxy, remove publication and use a controlled
private network; follow the trust guide below for direct-routing/firewall checks.

Before a public multi-user deployment, run `npm run check:deployment`
with its actual environment and follow the [reverse-proxy trust boundary checks](authentication-abuse-controls.md#configuring-an-ingress).
Without trusted attribution every caller shares ten sign-in attempts per hour,
so one caller can deny login to the entire instance. Select a header only after
the ingress overwrites it and direct application access is blocked.
Production app and worker startup refuse disabled rate limiting or unconfigured
attribution. Only a private single-user instance should explicitly acknowledge
shared-bucket use with `ALLOW_SHARED_AUTH_NETWORK_BUCKET=true`; run its advisory
check with `npm run check:deployment -- --single-user`. Public configuration
checks remain strict even when that private-use acknowledgement is set.
The diagnostic command also works when full environment validation fails: it
prints a safe error and exits unsuccessfully instead of throwing before the
private-mode advisory. Check the required fields in `.env.example`; configured
values and exception messages are deliberately omitted from diagnostics.

Set `SECURITY_CONTACT_EMAIL` to a monitored operator address. Until configured,
`/.well-known/security.txt` returns 404 and no placeholder contact appears on the
sign-in error screen. Configured disclosure files use RFC 3339 expiry dates and
the runtime HTTPS canonical, following [RFC 9116](https://www.rfc-editor.org/rfc/rfc9116.html#section-2.5.5).

The migration container must exit successfully before app or worker starts.
The app readiness probe checks database connectivity at `/api/health/ready`.
The worker probe checks its own database heartbeat; its image configures
`WORKER_HEALTH_FILE=/tmp/brokermogger-worker-id`. See
[queue and audit monitoring](observability.md) for freshness and recovery semantics.
Keep both runtimes on the same commit and restart them together after upgrades.
The migration image is intentionally not an application server or worker.

Local encrypted objects live in the persistent `private-storage` volume mounted
at `/data/objects` in both runtimes. Docker initializes its ownership from the
image; a preexisting or bind-mounted directory must be writable by UID/GID 1001.
Back up this volume together with the database and retain the matching encryption
keyring separately. Mock delivery uses a separate `/data/mail` volume. Configure
S3 explicitly when using remote storage; preserve access to backends recorded on
existing objects until their migration and deletion work is complete.
Outside Compose, give app and worker the same absolute `STORAGE_LOCAL_DIR` and
`MOCK_EMAIL_DIR` paths. The standalone server changes its working directory;
relative paths can otherwise select different directories in the two processes.
Follow the [backup and restore procedure](backup-and-recovery.md) and rehearse it
on disposable infrastructure before relying on a backup.

For deployments with multiple app replicas, rate-limit requests to
`/api/webhooks/resend` at the ingress. Each replica limits its own audit writes
for rejected webhooks to 60 per minute. Size the ingress limit for legitimate
provider bursts and retries.

### Disposable smoke test

`npm run test:docker` needs Docker Engine and Compose. It creates a uniquely named
isolated database, random test keys and private volumes. It applies migrations,
starts the production app and worker, uploads synthetic encrypted evidence,
generates a PDF report and masked and explicitly confirmed sensitive exports,
and checks authenticated downloads and production metadata/script protection.
External sending stays disabled. Its exit trap removes only its own containers
and volumes, and removes its temporary credentials, database dump and object archive. CI runs the same test.
Never substitute a real database or production volume into this fixture.
