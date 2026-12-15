#!/usr/bin/env bash
# Applies every neon/migrations/*.sql not yet recorded in
# moderation_private.schema_migrations, each in its own transaction, in name
# order. Usage: DATABASE_URL=<owner connection string> neon/scripts/migrate.sh
# Use the direct (unpooled) URL of the owner role. Prints names only.
set -euo pipefail
: "${DATABASE_URL:?set DATABASE_URL to the direct connection string of the owner role}"
dir="$(cd "$(dirname "$0")/../migrations" && pwd)"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q <<'SQL'
create schema if not exists moderation_private;
create table if not exists moderation_private.schema_migrations (
  version text primary key,
  applied_at timestamptz not null default now()
);
SQL
for file in "$dir"/*.sql; do
  version="$(basename "$file" .sql)"
  query="select 1 from moderation_private.schema_migrations where version = '${version}'"
  applied="$(psql "$DATABASE_URL" -At -c "$query")"
  if [[ "$applied" == "1" ]]; then
    echo "skip   $version"
    continue
  fi
  echo "apply  $version"
  record="insert into moderation_private.schema_migrations (version) values ('${version}');"
  { echo 'begin;'; cat "$file"; echo "$record"; echo 'commit;'; } | psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q
done
