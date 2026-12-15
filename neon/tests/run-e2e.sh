#!/usr/bin/env bash
# End-to-end run against a throwaway Neon branch made from `ci-base` (empty:
# no production rows): apply the migrations, create the least-privilege
# airlink_api login, deploy the Function and its triggers with throwaway
# secrets, run neon/tests/e2e.ts over HTTPS, then delete the branch (and with
# it the Function, the triggers, the test users and every row).
#
#   neon/tests/run-e2e.sh
#
# Needs an authenticated Neon CLI (`neon login`, or NEON_API_KEY), deno, psql,
# openssl and the neon/ workspace installed (`pnpm install`).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PROJECT="${NEON_PROJECT_ID:-aged-grass-93789796}"
BRANCH="ci-e2e-$(date +%Y%m%d%H%M%S)-$RANDOM"
EXPIRES="$(date -u -v+2H +%Y-%m-%dT%H:%M:%SZ 2>/dev/null || date -u -d '+2 hours' +%Y-%m-%dT%H:%M:%SZ)"
TMP="$(mktemp -d)"
chmod 700 "$TMP"

cleanup() {
  neon branches delete "$BRANCH" --project-id "$PROJECT" >/dev/null 2>&1 || true
  rm -rf "$TMP"
}
trap cleanup EXIT

echo "branch $BRANCH (from ci-base)"
neon branches create --project-id "$PROJECT" --name "$BRANCH" --parent ci-base --expires-at "$EXPIRES" >/dev/null
OWNER_DB_URL="$(neon connection-string "$BRANCH" --project-id "$PROJECT" --role-name neondb_owner --database-name neondb)"
DATABASE_URL="$OWNER_DB_URL" "$ROOT/neon/scripts/migrate.sh"

# The Function's login, created in SQL (a CLI-created role would join
# neon_superuser and bypass RLS), exactly as on main.
PW="$(openssl rand -hex 24)"
psql "$OWNER_DB_URL" -q -v ON_ERROR_STOP=1 -v pw="$PW" <<'SQL'
create role airlink_api login password :'pw' connection limit 10;
grant moderation_api to airlink_api with inherit true, set false;
alter role airlink_api set statement_timeout = '10s';
SQL
HOST="$(echo "$OWNER_DB_URL" | sed -E 's#.*@([^/?]+)/.*#\1#')"
POOLED_HOST="$(echo "$HOST" | sed -E 's#^(ep-[^.]+)#\1-pooler#')"
LIST_SEED="$(openssl rand -base64 32)"
umask 077
cat >"$TMP/e2e.env" <<EOF
MODERATION_DATABASE_URL='postgresql://airlink_api:${PW}@${POOLED_HOST}/neondb?sslmode=require&channel_binding=require'
MODERATION_LIST_SIGNING_KEY='${LIST_SEED}'
RATE_LIMIT_SALT='$(openssl rand -hex 32)'
EOF

# e2e.ts signs test users up with a password; production keeps sign-up off.
neon neon-auth config email-password update --project-id "$PROJECT" --branch "$BRANCH" --disable-sign-up false >/dev/null

(cd "$ROOT/neon" && neon deploy --project-id "$PROJECT" --branch "$BRANCH" --env "$TMP/e2e.env" --no-env-pull -y >/dev/null)

FN_URL="$(neon functions get moderation --project-id "$PROJECT" --branch "$BRANCH" -o json | sed -nE 's/.*"invocation_url": *"([^"]+)".*/\1/p' | head -1)"
AUTH_URL="$(neon neon-auth status --project-id "$PROJECT" --branch "$BRANCH" | sed -nE 's/.*Base URL: *(https:[^ ]+).*/\1/p' | head -1)"
REST_URL="$(neon data-api get --project-id "$PROJECT" --branch "$BRANCH" --database neondb -o json | sed -nE 's/.*"url": *"([^"]+)".*/\1/p' | head -1)"
[ -n "$FN_URL" ] && [ -n "$AUTH_URL" ] && [ -n "$REST_URL" ] || { echo "could not read the branch URLs"; exit 1; }

export FN_URL AUTH_URL REST_URL OWNER_DB_URL LIST_SEED
cd "$ROOT/neon"
deno test --allow-net --allow-env --allow-read --allow-sys tests/e2e.ts
