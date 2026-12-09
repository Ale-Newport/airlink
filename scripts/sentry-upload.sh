#!/usr/bin/env bash
# Upload an archive's debug symbols to Sentry so native crashes symbolicate.
# Needs SENTRY_AUTH_TOKEN, SENTRY_ORG and SENTRY_PROJECT in the environment;
# never commit the token. Does nothing (exit 0) when they are missing.
set -euo pipefail
archive="${1:-}"
if [ -z "${SENTRY_AUTH_TOKEN:-}" ] || [ -z "${SENTRY_ORG:-}" ] || [ -z "${SENTRY_PROJECT:-}" ]; then
  echo "sentry-upload: SENTRY_AUTH_TOKEN / SENTRY_ORG / SENTRY_PROJECT not set; skipping."
  exit 0
fi
if [ -z "$archive" ] || [ ! -d "$archive/dSYMs" ]; then
  echo "usage: $0 path/to/AirLink.xcarchive" >&2
  exit 2
fi
cd "$(dirname "$0")/.."
npx --no-install sentry-cli debug-files upload --org "$SENTRY_ORG" --project "$SENTRY_PROJECT" --include-sources "$archive/dSYMs"
