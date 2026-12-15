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
are not in the backup; the ones still needed by the proxies stay set there.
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
compliance information, so in practice only build 11 is installed.) So the two
Supabase Edge Functions stay deployed as thin proxies (`supabase/functions/moderation-{report,list}`):

- `moderation-report` forwards the request unchanged (body capped at 16 KB,
  `Origin` and CORS preflight headers kept) to the Neon Function and returns
  its answer. Every report lands in Neon; nothing is written to Supabase.
- `moderation-list` fetches the list from Neon, **verifies Neon's signature**,
  and only then re-signs the same entries with the old key (its seed is still
  the Supabase secret `MODERATION_LIST_SIGNING_KEY`), so old builds accept it.
  It refuses (502) anything Neon did not sign. A `HEAD` request runs one tiny
  query on the Supabase database without waking Neon: the daily `Moderation
  keepalive` workflow uses it so the free Supabase project is not paused while
  old builds may still call it.
- `moderation-alerts` was removed and its `pg_cron` job unscheduled: Neon sends
  the alerts now. The Supabase database is a frozen copy and receives no writes.

Build 13 and later talk to Neon directly (`packages/config/src/services.ts`)
and send no Supabase key. Build 13 was uploaded to App Store Connect on
2026-12-15; its bundle was checked to contain the Neon URL and no Supabase
address.

**Limitation.** If the Supabase project is paused or deleted while someone
still runs build 11 or 12, that build can no longer send reports or download
the moderation list. Everything else in it (Bluetooth, chat, games) keeps
working, because none of it uses the network.

## Rollback

Supabase still has the full schema and data as of the cut-over and the old
secrets. To go back: redeploy the three original functions from commit
`fcbaf7a` (`supabase functions deploy moderation-report moderation-list
moderation-alerts --no-verify-jwt`), re-schedule the alerts job (`cron.schedule`
as in `supabase/migrations/20261209120100_moderation_schedule.sql`), copy any
reports Neon received after the cut-over back with `\copy`, and revert
`services.ts` and `moderation/admin/config.js`. The Neon project can stay as it
is meanwhile; it costs nothing.

## When the Supabase project can be retired

Only with the owner's explicit decision, and only when all of these hold:

1. Build 13 (or later), which talks to Neon, is the build testers and the App
   Store use, and **no App Store release ever shipped build 11 or 12**. (If one
   did, installed copies keep calling Supabase until users update: keep the
   proxies for as long as that release may still be in use.)
2. Builds 11 and 12 can no longer run: TestFlight builds expire 90 days after
   upload, so on **2027-03-10** (build 11) and **2027-03-14** (build 12), or
   earlier if you expire them in App Store Connect → TestFlight (once testers
   have build 13, expiring build 11 there ends the dependency at once; build 12
   must simply never be distributed or submitted).
3. The Supabase function logs show no traffic to `moderation-report` or
   `moderation-list` apart from the keepalive for a couple of weeks.
4. Neon has been the source of truth for at least one full retention cycle
   with no incident, and a fresh `pg_dump` of the Supabase project is archived.

Then: pause the Supabase project (reversible for 90 days), delete the
`Moderation keepalive` workflow and the `MODERATION_URL` repository variable,
delete `supabase/`, and after the 90 days delete the project to free the slot.
