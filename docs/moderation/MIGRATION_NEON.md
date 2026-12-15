# Migration from Supabase to Neon (2026-12-15)

The moderation backend moved from the Supabase project `airlink`
(`uanempajbragtsfacdol`, eu-west-2 London, Free) to the Neon project `airlink`
(`aged-grass-93789796`, aws-eu-central-1 Frankfurt, Free). This file records
what moved, how old app builds keep working, how to roll back, and when the
Supabase project can be retired. How the new backend works: [BACKEND.md](BACKEND.md).

## What used Supabase

Only the moderation backend (App Store guideline 1.2). Nothing else in AirLink
used, or now uses, a server: Bluetooth discovery, pairing, chat, the games,
game sync and reconnection are local and work in airplane mode. No Supabase
Storage, Realtime, webhooks or end-user accounts were in use. PostHog and
Sentry had already been removed from the app (by choice) before the migration.

| Supabase piece | Neon replacement |
|---|---|
| Postgres 17 (`public`, `moderation_private`) | Postgres 17 on branch `main`, same schema from `neon/migrations/20261215100000_moderation.sql` |
| RLS + `SECURITY DEFINER` RPCs | Unchanged SQL; `auth.uid()` from `pg_session_jwt`; role `anon` → `anonymous`, `service_role` → `moderation_api` (least privilege) |
| Edge Functions `moderation-report`, `moderation-list` | Neon Function `moderation`, same paths and wire contract |
| Edge Function `moderation-alerts` + `pg_cron` + `pg_net` + Vault | Function Trigger `moderation-sla-alerts` (`5 * * * *`) → `/triggers/sla-alerts` |
| `pg_cron` retention job | Function Trigger `moderation-retention` (`15 3 * * *`) → `/triggers/retention` |
| Supabase Auth (email OTP), PostgREST | Neon Auth (email OTP, sign-up disabled) and the Neon Data API (no default grants) |

## Backups (taken before any change)

Stored outside the repository, on the owner's Mac, mode 700/600, at
`~/Backups/airlink-supabase/2026-12-15/` with a `SHA256SUMS` file:

- `airlink-full.dump`: `pg_dump -Fc` of `public`, `moderation_private`, `auth`
  and `supabase_migrations` (restorable with `pg_restore`).
- `schema-app.sql`, `data-public.sql`, `data-auth-users.sql`,
  `supabase-migrations-history.sql`: plain-SQL copies.
- `cron-jobs.csv`, `vault-secret-names.csv` (names only), `grants.csv`,
  `policies.csv`, `extensions.txt`: configuration.

Edge Function secrets cannot be read back from Supabase (only digests), so they
are not in the backup. A final backup from just before the retirement is in
`~/Backups/airlink-supabase/2026-12-15-final/`.
Storage held no objects and no buckets.

## Data moved

Copied with `\copy`, keeping every original id, timestamp and identity value
(sequences set past the highest id). Verified row by row (md5 of each table's
rows in id order, Supabase vs Neon):

| Table | Rows | Result |
|---|---|---|
| `reports` | 1 | identical |
| `moderation_actions` | 3 | identical |
| `moderators` | 1 | identical |
| `suspensions` | 0 | identical |
| `rate_limits` | 0 | identical |
| Auth user (the owner) | 1 | same UUID and verified email, so `moderators.user_id` still matches |

Passwords are not migrated: moderators sign in with an emailed code, as before.

## Old app builds (11 and 12)

Builds 11 and 12 (uploaded to App Store Connect on 2026-12-10 and 2026-12-14)
have the Supabase URL, the Supabase publishable key and the old list public
key compiled into their JavaScript bundle. Updating the code here does not
change installed apps. (Checked on 2026-12-15 in App Store Connect and in the
Xcode archives: only builds 11 and 12 contain the Supabase URL; builds 1-10
predate the backend. Build 12 was never given to testers, as it lacks export
compliance information, so in practice only build 11 is installed.) Until
Supabase was retired, two Edge Functions forwarded their requests to Neon;
since then those builds can no longer send reports or download the
moderation list. Everything else in them (Bluetooth, chat, games) keeps
working, because none of it uses the network.

Build 13 and later talk to Neon directly (`packages/config/src/services.ts`)
and send no Supabase key. Build 13 was uploaded to App Store Connect on
2026-12-15; its bundle was checked to contain the Neon URL and no Supabase
address.

## Supabase retired (2026-12-15)

The owner decided to retire Supabase the same day: there were no real users,
build 12 was never distributed, and build 11 reached only internal testers,
who move to build 13. Done:

- A final backup of the Supabase database (`pg_dump`, verified, SHA-256) was
  saved privately next to the earlier ones. It held 1 report, 3 moderation
  actions and 0 suspensions, the same as Neon.
- The Edge Functions `moderation-report` and `moderation-list`, the last cron
  job (`moderation-retention`) and the project's custom secrets were deleted.
  Both URLs now answer 404, so builds 11 and 12 can no longer send reports or
  fetch the list (they still work offline).
- `supabase/`, the `Moderation keepalive` workflow, the `MODERATION_URL`
  repository variable, the `apikey` support in the app and the website, and
  Supabase in the privacy policy were removed.
- Left inert: the free Supabase project itself (no functions, jobs or
  traffic; Supabase pauses an idle free project after a week). Deleting it
  is the owner's call: `supabase projects delete uanempajbragtsfacdol`.

The `.gitleaks.toml` allowlist for the old publishable key stays: the key is
still in the Git history, which CI scans.
