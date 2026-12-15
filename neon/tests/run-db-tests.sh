#!/usr/bin/env bash
# pgTAP suite against a throwaway Neon branch of the airlink project, made from
# `ci-base` (an empty branch cut from main before the schema or any data
# existed, so no production rows are ever copied): create the branch, apply
# every migration, run neon/tests/moderation.test.sql, delete the branch.
# (Neon refuses schema-only branches in this project because of the NOLOGIN
# role moderation_api, hence ci-base.)
#
#   neon/tests/run-db-tests.sh
#
# Needs an authenticated Neon CLI (`neon login`, or NEON_API_KEY in CI).
# NEON_PROJECT_ID defaults to the airlink project.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PROJECT="${NEON_PROJECT_ID:-aged-grass-93789796}"
BRANCH="ci-db-$(date +%Y%m%d%H%M%S)-$RANDOM"
EXPIRES="$(date -u -v+2H +%Y-%m-%dT%H:%M:%SZ 2>/dev/null || date -u -d '+2 hours' +%Y-%m-%dT%H:%M:%SZ)"

cleanup() { neon branches delete "$BRANCH" --project-id "$PROJECT" >/dev/null 2>&1 || true; }
trap cleanup EXIT

neon branches create --project-id "$PROJECT" --name "$BRANCH" --parent ci-base --expires-at "$EXPIRES" >/dev/null
DATABASE_URL="$(neon connection-string "$BRANCH" --project-id "$PROJECT" --role-name neondb_owner --database-name neondb)"
export DATABASE_URL
"$ROOT/neon/scripts/migrate.sh"
out="$(psql "$DATABASE_URL" -At -v ON_ERROR_STOP=1 -f "$ROOT/neon/tests/moderation.test.sql" 2>&1)" || { echo "$out"; exit 1; }
echo "$out" | grep -E '^(not ok|# )' || true
plan="$(echo "$out" | grep -Eo '^1\.\.[0-9]+' | head -1 | cut -d. -f3)"
passed="$(echo "$out" | grep -c '^ok' || true)"
echo "pgTAP: $passed/$plan passed on branch $BRANCH"
[ -n "$plan" ] && [ "$passed" = "$plan" ] && ! echo "$out" | grep -q '^not ok'
