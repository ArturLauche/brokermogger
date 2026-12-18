#!/usr/bin/env bash
#
# Generate a production .env for docker-compose.prod.yml.
#
# Every required secret is created with openssl. The script asks only for the
# decisions only the operator can make: the public HTTPS URL, the sender
# address and the email provider. Values that still need an operator decision
# are written as marked TODO lines - fill them before starting the stack.
# See the Quickstart in docs/production-deployment.md.
#
# The script refuses to overwrite an existing .env unless --force is passed.
# --force regenerates NEW secrets (AUTH_SECRET, ENCRYPTION_KEYS,
# BLIND_INDEX_KEY, POSTGRES_PASSWORD/DATABASE_URL) and asks for an explicit
# REGENERATE confirmation: once data exists, replacing the encryption keys
# makes existing ciphertext undecryptable and breaks blind-index lookups, and
# the new database password no longer matches an initialized Postgres volume.
# Keep a separate backup of the keyring.
#
# Generated secrets are written only into the target file, never printed.
#
# Usage: bash scripts/bootstrap-env.sh [--force]

set -euo pipefail
umask 077

force=0
while [ "$#" -gt 0 ]; do
  case "$1" in
    --force)
      force=1
      ;;
    -h | --help)
      echo "Usage: bash scripts/bootstrap-env.sh [--force]"
      echo
      echo "Generates a production .env for docker-compose.prod.yml with random"
      echo "secrets and asks for the public HTTPS URL, the sender address and"
      echo "the email provider. Refuses to overwrite an existing .env unless"
      echo "--force is passed. See docs/production-deployment.md (Quickstart)."
      exit 0
      ;;
    *)
      echo "Unknown argument: $1" >&2
      echo "Usage: bash scripts/bootstrap-env.sh [--force]" >&2
      exit 1
      ;;
  esac
  shift
done

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
target="$root/.env"

if [ -e "$target" ] && [ "$force" -eq 0 ]; then
  echo "Refusing to overwrite the existing $target." >&2
  echo "Re-run with --force to replace it. --force regenerates every secret:" >&2
  echo "AUTH_SECRET, ENCRYPTION_KEYS, BLIND_INDEX_KEY and POSTGRES_PASSWORD" >&2
  echo "(which also changes DATABASE_URL). After data exists, new encryption" >&2
  echo "keys make existing ciphertext undecryptable and break blind-index" >&2
  echo "lookups, a new AUTH_SECRET invalidates sessions, and a new database" >&2
  echo "password no longer matches an initialized Postgres volume." >&2
  exit 1
fi

if [ -e "$target" ] && [ "$force" -eq 1 ]; then
  echo "WARNING: --force replaces the existing $target and regenerates ALL" >&2
  echo "secrets: AUTH_SECRET, ENCRYPTION_KEYS, BLIND_INDEX_KEY and" >&2
  echo "POSTGRES_PASSWORD/DATABASE_URL. Back up the current .env and the" >&2
  echo "Postgres volume first; without the old encryption keys, existing" >&2
  echo "data cannot be decrypted, and the new database password does not" >&2
  echo "match an already-initialized Postgres volume." >&2
  confirm=""
  read -r -p "Type REGENERATE to confirm: " confirm || {
    echo "Aborted." >&2
    exit 1
  }
  if [ "$confirm" != "REGENERATE" ]; then
    echo "Aborted." >&2
    exit 1
  fi
fi

if ! command -v openssl >/dev/null 2>&1; then
  echo "openssl is required to generate the secrets." >&2
  exit 1
fi

# ask <prompt> <variable> - reads one line; returns 1 on end of input.
ask() {
  local prompt="$1"
  local variable="$2"
  local value
  read -r -p "$prompt" value || return 1
  printf -v "$variable" '%s' "$value"
}

echo "Brokermogger production environment bootstrap"
echo "Target file: $target"
echo

app_base_url=""
while true; do
  ask "Public HTTPS URL of this instance (for example https://requests.example.org): " app_base_url || {
    echo "Aborted." >&2
    exit 1
  }
  if [ -z "$app_base_url" ]; then
    echo "Aborted." >&2
    exit 1
  fi
  app_base_url="${app_base_url%/}"
  case "$app_base_url" in
    https://?*)
      break
      ;;
    *)
      echo "Production requires an https:// URL; lib/config/env.ts rejects plain http." >&2
      ;;
  esac
done

email_from=""
while true; do
  ask "Sender address for outbound mail, format \"Name <address>\" (EMAIL_FROM): " email_from || {
    echo "Aborted." >&2
    exit 1
  }
  if [ "${#email_from}" -ge 3 ] && [[ "$email_from" != *'"'* ]]; then
    break
  fi
  echo "EMAIL_FROM needs at least 3 characters and must not contain double quotes." >&2
done

echo
echo "Email provider decision:"
echo "  resend  - real delivery through Resend. Requires RESEND_API_KEY and a"
echo "            verified sending domain (see docs/email-deliverability.md)."
echo "  sandbox - also sends through Resend, but every recipient is replaced by"
echo "            EMAIL_SANDBOX_REDIRECT_TO. Requires RESEND_API_KEY plus that"
echo "            redirect address. Safe for exercising the real transport."
echo "lib/config/env.ts rejects EMAIL_PROVIDER=mock when APP_ENV=production,"
echo "so mock is not offered here. This script makes that decision visible; it"
echo "does not work around the check."
echo

email_provider=""
while true; do
  ask "Email provider [resend/sandbox]: " email_provider || {
    echo "Aborted." >&2
    exit 1
  }
  case "$email_provider" in
    resend | sandbox)
      break
      ;;
    "")
      echo "Aborted." >&2
      exit 1
      ;;
    *)
      echo "Choose resend or sandbox." >&2
      ;;
  esac
done

# --- Generated secrets (never printed) --------------------------------------
auth_secret="$(openssl rand -base64 32)"
encryption_key="$(openssl rand -base64 32)"
blind_index_key="$(openssl rand -base64 32)"
# Hex is URL-safe, so DATABASE_URL needs no percent-encoding.
postgres_password="$(openssl rand -hex 32)"
database_url="postgresql://brokermogger:${postgres_password}@postgres:5432/brokermogger?sslmode=disable"

# --- Write the target file ---------------------------------------------------
{
  printf '# Brokermogger production environment\n'
  printf '# Generated by scripts/bootstrap-env.sh on %s.\n' "$(date -u +%Y-%m-%d)"
  printf '#\n'
  printf '# Keep this file out of git (it is gitignored). Back up the encryption\n'
  printf '# keyring separately: without ENCRYPTION_KEYS and BLIND_INDEX_KEY,\n'
  printf '# existing data cannot be decrypted or looked up.\n'
  printf '#\n'
  printf '# Before starting the stack, fill every line marked TODO below, then\n'
  printf '# follow the Quickstart in docs/production-deployment.md.\n'
  printf '#\n'
  printf '# docker-compose.prod.yml pins APP_ENV=production and NODE_ENV=production\n'
  printf '# for app, worker and migrate; they are not repeated here.\n'
  printf '\n'

  printf '# --- Public URL -----------------------------------------------------\n'
  printf '# Public HTTPS origin, used for magic links and email links.\n'
  printf 'APP_BASE_URL=%s\n' "$app_base_url"
  printf 'AUTH_URL=%s\n' "$app_base_url"
  printf '# Required behind a reverse proxy or inside Docker.\n'
  printf 'AUTH_TRUST_HOST=true\n'
  printf '\n'

  printf '# --- Generated secrets -----------------------------------------------\n'
  printf '# Random values created by this script. Never regenerate them once\n'
  printf '# data exists; keep a separate backup of the keyring.\n'
  printf 'AUTH_SECRET=%s\n' "$auth_secret"
  printf 'ENCRYPTION_KEYS=v1:%s\n' "$encryption_key"
  printf 'ENCRYPTION_ACTIVE_KEY_ID=v1\n'
  printf 'BLIND_INDEX_KEY=%s\n' "$blind_index_key"
  printf '\n'

  printf '# --- Database (private Compose network) -------------------------------\n'
  printf '# POSTGRES_PASSWORD is hex, so DATABASE_URL needs no percent-encoding.\n'
  printf '# Host "postgres" is the Compose service name; sslmode=disable is the\n'
  printf '# explicit TLS setting for this private network. Never point this at a\n'
  printf '# workstation localhost URL.\n'
  printf 'POSTGRES_PASSWORD=%s\n' "$postgres_password"
  printf 'DATABASE_URL=%s\n' "$database_url"
  printf '\n'

  printf '# --- First admin ------------------------------------------------------\n'
  printf '# TODO: comma-separated email addresses that are promoted to\n'
  printf '# INSTANCE_ADMIN when their account is created at first sign-in.\n'
  printf '# Set this before the first start; later changes do not promote\n'
  printf '# existing accounts. The first admin finishes setup at /admin/setup.\n'
  printf 'INSTANCE_ADMIN_EMAILS=\n'
  printf '\n'

  printf '# --- Client IP attribution ---------------------------------------------\n'
  printf '# TODO: production refuses login while this is "none". Set the single\n'
  printf '# header your ingress overwrites with the client IP (x-real-ip or\n'
  printf '# x-forwarded-for) and block direct access to the app port. For a\n'
  printf '# private single-user instance only, you may instead set\n'
  printf '# ALLOW_SHARED_AUTH_NETWORK_BUCKET=true; any caller can then exhaust\n'
  printf '# the shared ten sign-in attempts per hour. See\n'
  printf '# docs/authentication-abuse-controls.md#configuring-an-ingress.\n'
  printf 'TRUSTED_PROXY_IP_HEADER=none\n'
  printf 'ALLOW_SHARED_AUTH_NETWORK_BUCKET=false\n'
  printf '\n'

  printf '# --- Email ---------------------------------------------------------------\n'
  printf 'EMAIL_PROVIDER=%s\n' "$email_provider"
  printf 'EMAIL_FROM="%s"\n' "$email_from"
  printf '# TODO: API key from the Resend dashboard. Both resend and sandbox send\n'
  printf '# through Resend; startup refuses resend without this key and sandbox\n'
  printf '# fails at send time without it.\n'
  printf 'RESEND_API_KEY=\n'
  if [ "$email_provider" = "sandbox" ]; then
    printf '# TODO: every outbound email is redirected to this address.\n'
    printf 'EMAIL_SANDBOX_REDIRECT_TO=\n'
  else
    printf '# Optional: only used by the sandbox provider.\n'
    printf '# EMAIL_SANDBOX_REDIRECT_TO=\n'
  fi
  printf '# Optional, only for verified inbound receiving with Resend:\n'
  printf '# RESEND_WEBHOOK_SECRET=\n'
  printf '# RESEND_RECEIVING_DOMAIN=\n'
  printf '# Optional reply-to address; must be a valid email when set:\n'
  printf '# EMAIL_REPLY_TO=\n'
  printf '# Master switch. Broker email leaves the instance only when this is\n'
  printf '# true AND the admin sending switch is enabled. Keep false until\n'
  printf '# email, broker methods and consent are ready.\n'
  printf 'ALLOW_EXTERNAL_SENDING=false\n'
  printf '\n'

  printf '# --- Operations -----------------------------------------------------------\n'
  printf 'LOG_LEVEL=info\n'
  printf 'RATE_LIMIT_ENABLED=true\n'
  printf 'STORAGE_BACKEND=local\n'
  printf '# TODO: monitored operator address shown in /.well-known/security.txt.\n'
  printf '# Leave commented out until configured; an empty value fails validation.\n'
  printf '# SECURITY_CONTACT_EMAIL=security@example.org\n'
  printf '# Optional; each must be at least 32 characters in production when set:\n'
  printf '# CRON_SECRET=\n'
  printf '# METRICS_TOKEN=\n'
} >"$target"
chmod 600 "$target"

cat <<EOF

Wrote $target with random secrets (permissions 600).

Next steps:
  1. Edit $target and fill every line marked TODO:
     - INSTANCE_ADMIN_EMAILS: the address of the first admin
     - TRUSTED_PROXY_IP_HEADER: the client-IP header your ingress overwrites
       (production refuses login while this is "none")
     - RESEND_API_KEY, plus EMAIL_SANDBOX_REDIRECT_TO when using sandbox
     - SECURITY_CONTACT_EMAIL: a monitored operator address
  2. Start the stack:
       docker compose -f docker-compose.prod.yml up -d --build
  3. Open https://<host>/admin/setup and sign in with a magic link as the
     first admin (the address from INSTANCE_ADMIN_EMAILS).
  4. Click "Install reviewed catalogue", then read the
     "Request readiness by region" matrix to see when the first request
     becomes possible.

Full guide: docs/production-deployment.md (Quickstart, troubleshooting,
Dokploy variant). Backup and restore: docs/backup-and-recovery.md.
EOF
