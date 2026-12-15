# Moderation backend

AirLink is peer-to-peer and works offline, but App Store guideline 1.2 requires
that reports really reach the developer, that blocking notifies the developer,
and that the developer acts on reports within 24 hours. This backend is the
smallest thing that does that: one free Neon project (`airlink`,
`aws-eu-central-1`, Frankfurt). Until 2026-12-15 it ran on Supabase; see
[MIGRATION_NEON.md](MIGRATION_NEON.md) for the move and for the legacy
Supabase proxies that builds 11 and 12 still use.

Nothing else in AirLink talks to a server: discovery, pairing, chat and games
are Bluetooth only and work in airplane mode. The app only calls this backend
when the user sends a report or a block notice, and to refresh the signed
moderation list; both are optional and retried, never required to play.

- [Architecture](#architecture)
- [Owner setup, step by step](#owner-setup-step-by-step)
- [API contract](#api-contract)
- [Canonical JSON and signatures](#canonical-json-and-signatures)
- [Data stored and retention](#data-stored-and-retention)
- [Free-plan limits and cold starts](#free-plan-limits-and-cold-starts)
- [Honest limitations](#honest-limitations)
- [Tests](#tests)

Day-to-day operation: [MODERATION_RUNBOOK.md](MODERATION_RUNBOOK.md).
When something breaks: [INCIDENT_RESPONSE.md](INCIDENT_RESPONSE.md).

## Architecture

```
 AirLink app ──signed POST──▶ Neon Function "moderation"  ┌─▶ Resend (email)
 website form ─unsigned POST─▶  /functions/v1/moderation-report ─┐ ├─▶ ntfy (push)
 AirLink app ◀── signed list ──  /functions/v1/moderation-list  ◀┤ │
 Function Trigger (hourly) ──▶  /triggers/sla-alerts ────────────┼─┘ 12h / 20h / 24h digests
 Function Trigger (daily)  ──▶  /triggers/retention              │
                                       role airlink_api ─────────▼
                                                          Postgres 17 (RLS)
 Admin page (moderation/admin, static, GitHub Pages)              ▲
   ── email code ──▶ Neon Auth ── JWT ──▶ Data API (PostgREST) ───┘

 Builds 11/12 ──▶ Supabase Edge Functions (legacy proxies) ──▶ Neon Function
```

| Piece | Where | What it does |
|---|---|---|
| Function `moderation` | `neon/src/` (`index.ts` routes, `handlers.ts`, `db.ts`) | Node 24. Validates, verifies the Ed25519 signature, rate-limits, stores (idempotent on `reference`), notifies; serves the signed list; runs the SLA alerts and retention when a trigger calls it. |
| Triggers | `neon/neon.ts` | `moderation-sla-alerts` (`5 * * * *`) and `moderation-retention` (`15 3 * * *`), authenticated with `parseTriggerDelivery`. |
| Schema, RLS, RPCs | `neon/migrations/*.sql`, applied by `neon/scripts/migrate.sh` | Tables, row-level security, moderator RPCs, audit log, rate limits, retention. |
| Neon Auth | branch `main` | Email one-time codes for the admin page. Sign-up is disabled; Google sign-in removed; trusted domain `https://ale-newport.github.io`. |
| Data API | branch `main`, schema `public` | PostgREST for the admin page, created **without** default grants: only what the migration grants exists. |
| Admin page | `moderation/admin/` | Queue, evidence, actions, audit trail, suspensions. No build step. |
| Legacy proxies | `supabase/functions/moderation-{report,list}` | Only for builds 11 and 12. See MIGRATION_NEON.md. |

Neon project `aged-grass-93789796`, branch `main` (`br-little-mouse-bhns7lx4`),
Postgres 17, 0.25-0.5 CU, scale to zero after 5 minutes idle. The branch
`ci-base` is an empty copy of `main` from before the schema existed: tests
branch from it, so they never copy production rows.

Security model, in one paragraph: the app and website reach the database only
through the Function, which connects as `airlink_api`, a login whose only
privilege is membership of `moderation_api`: it may execute `submit_report`,
`moderation_list_entries`, `claim_sla_alerts` and
`moderation_private.purge_expired`, and nothing else (no table access, no
`BYPASSRLS`). Through the Data API, `anonymous` has **no** access at all. A
signed-in user who is not in `moderators` sees nothing (RLS). Moderators can
read reports, suspensions and the audit log, but every write goes through a
`SECURITY DEFINER` RPC (`set_report_status`, `suspend_peer`, `lift_suspension`,
`add_note`) that checks `is_moderator()` and writes the audit row in the same
transaction. The evidence columns (what the reporter wrote, the reported
content, a web reporter's email) are not even granted to moderators: they are
read through `get_report_evidence()`, which logs a `view_evidence` audit row.
The audit log `moderation_actions` rejects `UPDATE`, `DELETE` and `TRUNCATE`
with a trigger. `auth.uid()` comes from `pg_session_jwt`, which reads the
Neon Auth JWT exactly as PostgREST passes it, so the SQL is the same as it was
on Supabase.

## Owner setup, step by step

Done on 2026-12-15. Keep this list for a rebuild. Commands run from `neon/`
unless stated. Keep every secret out of the repository, chat and screenshots;
the production values live in `~/.config/airlink-neon/production.env` (mode
600) and in the owner's password manager.

1. **Project.** `neon projects create --name airlink --region-id aws-eu-central-1`
   (Free plan; Frankfurt is Neon's only EU region and supports Functions).
2. **Auth and Data API** on `main`:
   ```sh
   neon neon-auth enable --project-id <id> --branch main
   neon neon-auth domain add https://ale-newport.github.io --project-id <id> --branch main
   neon neon-auth config email-password update --project-id <id> --branch main --disable-sign-up true
   neon neon-auth oauth-provider delete --project-id <id> --branch main --provider-id google
   neon data-api create --project-id <id> --branch main --database neondb --auth-provider neon_auth \
     --no-add-default-grants --db-schemas public --db-max-rows 1000 --openapi-mode disabled
   ```
3. **Schema.** `DATABASE_URL=<owner direct URL> scripts/migrate.sh` (records
   applied files in `moderation_private.schema_migrations`).
4. **Function role**, in SQL as the owner (a role made with `neon roles create`
   joins `neon_superuser` and bypasses RLS, so do not use the CLI for it):
   ```sql
   create role airlink_api login password '<openssl rand -hex 24>' connection limit 10;
   grant moderation_api to airlink_api with inherit true, set false;
   alter role airlink_api set statement_timeout = '10s';
   ```
   Its pooled URL (host `ep-…-pooler…`) is `MODERATION_DATABASE_URL`.
5. **List-signing key.** `deno run scripts/generate-signing-key.ts` prints the
   seed (secret, `MODERATION_LIST_SIGNING_KEY`) and the public key (goes in
   `packages/config/src/services.ts` as `listPublicKey`). It writes nothing.
6. **Secrets file** (`~/.config/airlink-neon/production.env`, outside the repo):
   ```sh
   MODERATION_DATABASE_URL='<pooled airlink_api URL>'
   MODERATION_LIST_SIGNING_KEY='<seed from step 5>'
   RATE_LIMIT_SALT='<openssl rand -hex 32>'
   NTFY_TOPIC_URL='https://ntfy.sh/<long-random-topic>'     # push alerts
   # optional: NTFY_TOKEN, RESEND_API_KEY + MODERATION_ALERT_EMAIL (+ MODERATION_ALERT_FROM), MODERATION_ADMIN_URL
   ```
   Messages contain only the reference, kind, category, received and due times
   and a link to the admin page; never report text or names. Optional values
   left out of the file keep their deployed value (`onUndefined: 'skip'`).
7. **Deploy** the Function and both triggers:
   ```sh
   neon deploy --project-id <id> --branch main --env ~/.config/airlink-neon/production.env --no-env-pull -y
   ```
8. **Moderators.** Create the user in Neon Auth (Console → Auth → Users, or
   `neon neon-auth user create --email <email> --name <name>`), then:
   ```sql
   insert into public.moderators (user_id) select id from neon_auth."user" where email = '<email>';
   ```
   They sign in on the admin page with a 6-digit code sent by Neon's shared
   mail service (sender `auth@mail.myneon.app`; check spam the first time).
9. **Point the app, website and admin page at it.** `packages/config/src/services.ts`
   (`moderation.url` = the Function URL, `anonKey` = `''`, `listPublicKey`) and
   `moderation/admin/config.js` (`authUrl`, `dataUrl`). All public values.
10. **Smoke test.** Open the admin page, sign in with the code, submit a test
    report from the website form, see it in the queue and in the push
    notification, dismiss it with the reason "setup test".

## API contract

All bodies are JSON. Errors are `{"error":"<machine code>"}`.

### `POST /functions/v1/moderation-report`

Headers: `Content-Type: application/json`. No key and no user JWT. (Builds 11 and 12 send a Supabase `apikey`; the legacy proxy accepts it, Neon ignores it.)

**Signed form (the app).** Every field below is checked; unknown fields at any
level are refused (`unknown_field`).

| Field | Rule |
|---|---|
| `v` | `1` |
| `reference` | `AL-XXXX-XXXX`, X in Crockford base32 `0-9A-HJKMNP-TV-Z`. Made on the device; unique. |
| `kind` | `report` or `block` |
| `category` | report: `harassment` `hate` `inappropriate` `threat` `spam` `other`; block: any of those or `blocked` |
| `description` | optional string, at most 1000 (JavaScript `.length`) |
| `reporter.peerId` | 16 characters, `^[0-9A-HJKMNP-TV-Z]{16}$`, see below |
| `reporter.publicKey` | standard base64 (with padding) of the 32-byte Ed25519 public key |
| `subject.peerId` | same format; must differ from the reporter's |
| `subject.displayName` | optional, at most 64 |
| `content` | optional object: `kind` one of `message` `name` `game` `profile` `none`; optional `text` at most 2000; optional `sentAt` (ms) |
| `app` | `version` (≤32), `build` (≤16), `platform` (≤16), all required |
| `createdAt` | integer ms since epoch; not older than 30 days, not more than 10 minutes in the future |
| `signature` | standard base64 of the 64-byte Ed25519 signature, see below |

`peerId` = Crockford base32 (alphabet `0123456789ABCDEFGHJKMNPQRSTVWXYZ`, upper
case, most significant bit first, no padding) of the **first 10 bytes** of
`SHA-256(utf8("AirLink-v1-peer-id") || publicKey)`. Same as
`peerIdFromIdentityKey` in `packages/core/src/crypto/identity.ts`.

**Web form (the website).**
`{"v":1,"kind":"web","reference","category","description","contactEmail"?,"subjectDescription"?,"website":""}`:
`category` one of the six report categories; `description` required (≤2000,
not blank); `contactEmail` optional (≤254, looks like an email);
`subjectDescription` optional (≤500); `website` is a honeypot and must be empty
or absent (`rejected` otherwise). CORS allows `https://ale-newport.github.io`
and `http://localhost:*` / `http://127.0.0.1:*`.

**Responses.**

| Status | Body / code | When |
|---|---|---|
| 201 | `{"reference","receivedAt","status":"received"}` | stored for the first time |
| 200 | the same receipt, original `receivedAt` | same `reference` resent by the same sender (safe to retry) |
| 400 | `invalid_json`, `invalid_body`, `unsupported_version`, `unknown_field`, `invalid_reference`, `invalid_kind`, `invalid_category`, `invalid_description`, `invalid_reporter`, `invalid_subject`, `self_report`, `invalid_content`, `invalid_app`, `invalid_created_at`, `invalid_signature_format`, `created_at_too_old`, `created_at_in_future`, `invalid_email`, `rejected` | schema or clock |
| 401 | `peer_id_mismatch`, `bad_signature` | identity or signature does not verify |
| 405 | `method_not_allowed` | not POST (OPTIONS answers the CORS preflight) |
| 409 | `reference_conflict` | reference already used by someone else: make a new one |
| 413 | `too_large` | body over 16 KB |
| 429 | `rate_limited` (+ `Retry-After: 3600`) | signed: 30 per reporter per rolling 24h, or 200 per hour in total; web: 5 per client per hour, or 50 per hour in total |
| 500 | `storage_failed` | database unreachable: retry later with the same reference |
| 503 | `not_configured` | web form only, `RATE_LIMIT_SALT` not set |

Order of checks: method, size, JSON, schema, peer id, signature, clock, then
the database (idempotency, rate limit, insert), then the notification. A
failed notification never fails the request. The client IP is never stored;
for web reports only `SHA-256(RATE_LIMIT_SALT + ":" + first x-forwarded-for address)`
is kept, for 24 hours, for rate limiting. The function logs only the
reference, kind, category and outcome.

### `GET /functions/v1/moderation-list`

```json
{"v":1,"issuedAt":1733700000000,"entries":[{"peerId":"PZC9B7VR4AJKDKFD","status":"suspended","until":1734304800000}],"signature":"<base64>"}
```

Only active entries (not lifted, `until` null or in the future), sorted by
`peerId`. `until` is ms or `null` (bans and indefinite suspensions).
`Cache-Control: public, max-age=300`. The signature is Ed25519 with the key in
`MODERATION_LIST_SIGNING_KEY`, over the canonical JSON of the object without
`signature`. The app must verify it with `services.moderation.listPublicKey`,
and should ignore a list whose `issuedAt` is older than the one it already has
(so an old list cannot be replayed to undo a suspension).

### `POST /triggers/sla-alerts` and `POST /triggers/retention`

For the Neon Function Triggers only: a request that is not a genuine trigger
delivery (checked by `parseTriggerDelivery`) gets 401. The retention route runs
`purge_expired()`. For the alerts: Each open or in-review report (not blocks: they have no
deadline) gets at most one alert per threshold: 12h ("due in 12h"), 20h
("URGENT: due in 4h"), 24h ("OVERDUE"). The claimed level is stored in
`reports.alerts_sent` in the same statement, so a run never repeats an alert.
If the job was down and a report skipped thresholds, only the highest is sent.
All alerts of one run go out as one digest.

## Canonical JSON and signatures

The signature covers the UTF-8 bytes of the **canonical JSON** of the body with
the top-level `signature` field removed:

1. Objects: keys sorted by JavaScript's default `Array.prototype.sort()` order
   (UTF-16 code units), at every level. Keys whose value is `undefined` are
   omitted (JSON has no `undefined`, so in practice: send only real values).
2. Arrays: kept in order.
3. No whitespace anywhere: `{"a":1,"b":[1,2]}`.
4. Strings, numbers, `true`, `false`, `null`: exactly as `JSON.stringify`
   writes them (so `"\n"` → `\n`, `"` → `\"`, control characters → `\u00XX`,
   non-ASCII characters such as `é` or `😀` as-is, lone surrogates as `\uXXXX`).
   Non-finite numbers are invalid. All numbers in this API are integers.
5. Only the top-level `signature` is removed; nested fields are never removed.

Reference implementation (`neon/src/shared/canonical.ts`):

```ts
function canonicalJson(value: unknown): string {
  if (value === null) return 'null';
  if (typeof value === 'number' && !Number.isFinite(value)) throw new TypeError('non-finite');
  if (typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  return `{${Object.keys(value).sort().filter((k) => value[k] !== undefined)
    .map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(',')}}`;
}
// signature = Ed25519.sign(utf8(canonicalJson(bodyWithoutSignature)), privateKey)
```

Ed25519 is RFC 8032 (pure Ed25519, not Ed25519ph). Keys and signatures are
standard base64 with padding (44 and 88 characters).

**Test vector:** `neon/src/shared/canonical.test-vector.json` has a
report body, its canonical string, the test seed, public key, peer id
derivation (full SHA-256, first 10 bytes, base32) and expected signature, plus
the same for a moderation list. The seeds are the bytes `00..1f` and `40..5f`:
TEST ONLY. The vector was cross-checked against the app's own crypto
(`@noble/curves` via `packages/core`) and `peerIdFromIdentityKey`. Regenerate
with `deno run --allow-write=neon/src/shared neon/scripts/make-test-vector.ts`.

## Data stored and retention

| Data | Where | Kept |
|---|---|---|
| Reference, kind, category, peer ids, app version/build/platform, device and server times, status, resolution | `reports` | one year after the report is resolved (block notices: one year after they arrive), unless a suspension or ban of the subject is still kept; then deleted by `purge_expired()` |
| Reporter's description, reported content text, subject display name, website subject description, web contact email | `reports` | until 180 days after the report is resolved, then erased by `purge_expired()` daily at 03:15 UTC |
| Moderator actions (who, what, when, notes and reasons) | `moderation_actions` | append-only; deleted only by `purge_expired()`, together with the report or decision they are about |
| Suspensions and bans | `suspensions` | while in force and one year after they are lifted or run out; bans in force are kept |
| Salted hash of a web client's address | `rate_limits` | 24 hours |
| Moderator emails | Neon Auth (`neon_auth` schema) | while they are moderators |
| IP addresses | nowhere in this schema. Neon keeps platform request logs for a short time (see their docs). | |

Unresolved reports are never purged (they should never stay unresolved); the
one exception is a block notice nobody resolved, deleted a year after it
arrived. The audit log stays append-only: only `purge_expired()` can delete
from it, through a transaction-local flag its trigger checks. To
change the retention, edit the defaults in `moderation_private.purge_expired()`
with a new migration and update the privacy policy
(`packages/config/src/legal/`). Notifications to Resend and ntfy carry only
the reference, kind, category and times.

## Free-plan limits and cold starts

At the time of writing (check neon.com/pricing): the Free plan gives 100
CU-hours of compute per project per month, 0.5 GB of storage, 5 GB of egress,
and for Functions 1M invocations and 10 active capacity-hours a month. Nothing
here can create a charge: the account has no paid plan and no payment method
is needed for any of it.

The database scales to zero after 5 minutes without queries. The hourly SLA
trigger wakes it for one small query (about 24 x 5 minutes x 0.25 CU, roughly
10-15 CU-hours a month), the daily retention trigger once more, and real
reports and list downloads add a little. Nothing polls it otherwise: there is
no keepalive for Neon, and none is needed, because a Neon project is never
paused. A request that finds the compute asleep waits for it to start (about a
second or two; the app's timeout is 15 seconds and every report is retried
with the same reference).

The Data API and Neon Auth count towards the same limits. Neon Auth's shared
mail sender is rate-limited, which is enough for a few moderators.

## Honest limitations

- **Offline phones.** A phone with no internet cannot send a report or block
  notification until it is back online. The app keeps it and resends it with
  the same `reference` (the endpoint is idempotent).
- **Suspensions are eventually consistent.** A suspension reaches a device
  only when that device next downloads the list. Two phones that stay offline
  can keep talking.
- **Identity is a key pair.** Someone who wipes the app's identity gets a new
  `peerId` and is not suspended any more. There are no accounts, phone numbers
  or device ids to ban instead, by design.
- **Evidence is the reporter's word.** The reported text comes from the
  reporter's device, signed by the reporter, not by the person reported.
- **Rate limits by address are best effort.** The web limit uses the client
  address Neon puts in `x-forwarded-for` (a client cannot forge it there); a
  determined sender can rotate addresses, so there are also global ceilings
  (50 web and 200 signed reports per hour).
- **The database owner is all-powerful.** The append-only trigger stops
  moderators, the API and mistakes; the project owner (or a leaked owner
  password) can still change the schema.
- **Builds 11 and 12** still call the Supabase project, which forwards to Neon.
  If Supabase is paused or deleted, those builds cannot send reports or fetch
  the list (they keep working offline). See MIGRATION_NEON.md.

## Tests

```sh
# Unit tests (no network): canonical JSON, test vector, schema, rate-limit keys,
# CORS, notifications, and the Function's handlers against a fake database
pnpm --filter @airlink/neon-backend test:deno
pnpm --filter @airlink/neon-backend typecheck

# Database tests (pgTAP, 88 assertions): RLS, RPCs, audit log, rate limits,
# SLA claims, retention, role privileges. Creates a branch from ci-base,
# migrates it, runs neon/tests/moderation.test.sql, deletes the branch.
neon/tests/run-db-tests.sh

# End to end over HTTPS: the same kind of branch, plus a throwaway airlink_api
# login and Function deploy (with its triggers), Neon Auth sign-in, Data API
# RLS checks, signed reports, the signed list and forged trigger deliveries.
neon/tests/run-e2e.sh
```

Both scripts need an authenticated Neon CLI and delete their branch on exit
(the branch also expires after 2 hours). CI (`.github/workflows/moderation-backend.yml`)
runs the unit tests, lint and type checks on every push, and the pgTAP suite
when the repository secret `NEON_API_KEY` is set (the end-to-end run is a
manual `workflow_dispatch` option).
