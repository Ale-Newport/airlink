#!/usr/bin/env bash
# End-to-end test of the moderation backend against a LOCAL Supabase stack
# (project_id "airlink", ports 554xx, so it runs beside other local projects).
#
#   supabase/tests/run-e2e.sh            # start, test, stop
#   KEEP_STACK=1 supabase/tests/run-e2e.sh  # leave the stack running afterwards
#
# Writes throwaway secrets to supabase/functions/.env.local (gitignored).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
SB=(supabase --workdir "$ROOT")
ENV_FILE="$ROOT/supabase/functions/.env.local"
LOG="$ROOT/supabase/.temp/functions-serve.log"
NTFY_MOCK_PORT=55498
SERVE_PID=""

cleanup() {
  [ -n "$SERVE_PID" ] && kill "$SERVE_PID" 2>/dev/null || true
  if [ "${KEEP_STACK:-0}" != "1" ]; then "${SB[@]}" stop >/dev/null 2>&1 || true; fi
}
trap cleanup EXIT

"${SB[@]}" start >/dev/null
"${SB[@]}" db reset >/dev/null # fresh data, so rate limits from earlier runs do not interfere
mkdir -p "$(dirname "$LOG")"

# Fake secrets, regenerated on every run. Never use these anywhere else.
cat > "$ENV_FILE" <<SECRETS
MODERATION_LIST_SIGNING_KEY=$(openssl rand -base64 32)
RATE_LIMIT_SALT=$(openssl rand -hex 32)
MODERATION_CRON_SECRET=$(openssl rand -hex 32)
NTFY_TOPIC_URL=http://host.docker.internal:${NTFY_MOCK_PORT}/airlink-e2e
MODERATION_ADMIN_URL=http://127.0.0.1:55480/
SECRETS

eval "$("${SB[@]}" status -o env | sed 's/^/export /')"

"${SB[@]}" functions serve --env-file "$ENV_FILE" >"$LOG" 2>&1 &
SERVE_PID=$!
for _ in $(seq 1 120); do
  code=$(curl -s -o /dev/null -w '%{http_code}' "$API_URL/functions/v1/moderation-list" || true)
  [ "$code" = "200" ] && break
  sleep 1
done
[ "$code" = "200" ] || { echo "functions did not come up (last HTTP $code); see $LOG"; exit 1; }

API_URL="$API_URL" ANON_KEY="$ANON_KEY" SERVICE_ROLE_KEY="$SERVICE_ROLE_KEY" \
E2E_ENV_FILE="$ENV_FILE" NTFY_MOCK_PORT="$NTFY_MOCK_PORT" \
  deno test --allow-net --allow-env --allow-read "$ROOT/supabase/tests/e2e.ts"
