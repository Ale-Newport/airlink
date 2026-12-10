# Moderation backend

AirLink is peer-to-peer and works offline, but App Store guideline 1.2 requires
that reports really reach the developer, that blocking notifies the developer,
and that the developer acts on reports within 24 hours. This backend is the
smallest thing that does that: one free Supabase project.

- [Architecture](#architecture)
- [Why Supabase](#why-supabase)
- [Owner setup, step by step](#owner-setup-step-by-step)
- [API contract](#api-contract)
- [Canonical JSON and signatures](#canonical-json-and-signatures)
- [Data stored and retention](#data-stored-and-retention)
- [Free-tier limits and the pause risk](#free-tier-limits-and-the-pause-risk)
- [Honest limitations](#honest-limitations)
- [Local development and tests](#local-development-and-tests)

Day-to-day operation: [MODERATION_RUNBOOK.md](MODERATION_RUNBOOK.md).
When something breaks: [INCIDENT_RESPONSE.md](INCIDENT_RESPONSE.md).

## Architecture

```
 AirLink app ──signed POST──▶ moderation-report ─┐            ┌─▶ Resend (email)
 website form ─unsigned POST─▶ (Edge Function)  ├─▶ Postgres ─┤
                                                 │  (RLS)     └─▶ ntfy (push)
 AirLink app ◀── signed list ── moderation-list ◀┤
                                                 │
 pg_cron (hourly) ── pg_net ──▶ moderation-alerts┘── 12h / 20h / 24h digests
 pg_cron (daily) ── purge_expired() (retention)

 Admin page (moderation/admin, static, GitHub Pages)
   ── email code ──▶ Supabase Auth ── JWT ──▶ PostgREST (RLS + RPCs)
```

| Piece | Where | What it does |
|---|---|---|
| `moderation-report` | `supabase/functions/moderation-report` | Validates, verifies the Ed25519 signature, rate-limits, stores (idempotent on `reference`), notifies. |
| `moderation-list` | `supabase/functions/moderation-list` | Public, cacheable, signed list of active suspensions and bans. |
| `moderation-alerts` | `supabase/functions/moderation-alerts` | Hourly SLA digest; needs the cron secret. |
| Schema, RLS, RPCs | `supabase/migrations/*_moderation.sql` | Tables, row-level security, moderator RPCs, audit log, rate limits, retention. |
| Schedules | `supabase/migrations/*_moderation_schedule.sql` | pg_cron jobs for alerts (hourly) and retention (daily). |
| Admin page | `moderation/admin/` | Queue, evidence, actions, audit trail, suspensions. No build step. |

Security model, in one paragraph: `anon` (the public key in the app and website)
has **no** table access at all; the app and website only reach the database
through the Edge Functions, which use the service role. A signed-in user who is
not in `moderators` sees nothing (RLS). Moderators can read reports, suspensions
and the audit log, but every write goes through a `SECURITY DEFINER` RPC
(`set_report_status`, `suspend_peer`, `lift_suspension`, `add_note`) that checks
`is_moderator()` and writes the audit row in the same transaction. The evidence
columns (what the reporter wrote, the reported content, a web reporter's email)
are not even granted to moderators: they are read through
`get_report_evidence()`, which logs a `view_evidence` audit row. The audit log
`moderation_actions` rejects `UPDATE`, `DELETE` and `TRUNCATE` with a trigger.

## Why Supabase

One free project gives everything this needs, with no server to run:
Postgres with row-level security (the access rules live next to the data),
Edge Functions (Deno; WebCrypto has Ed25519 built in, so there are **no runtime
dependencies**), Auth with email one-time codes for the admin page, `pg_cron` +
`pg_net` for the SLA alerts and retention, and Vault for the one secret the
database needs. EU regions are available. Everything is plain SQL and TypeScript,
so leaving Supabase later means moving one Postgres database and three small
functions.

## Owner setup, step by step

Done on 2026-12-10 for project `uanempajbragtsfacdol` (Free plan, EU). Every
step is manual and is done once; keep this list for a rebuild. Commands run from the repository root. Keep every secret out of the
repository, chat and screenshots.

1. **Create the project.** On supabase.com, sign in, create a new project on
   the **Free** plan in an **EU region** (for example Frankfurt `eu-central-1`
   or Paris `eu-west-3`; the privacy policy says the service is hosted in the
   EU). Use a strong database password and keep it in your password manager.
   Note the **project ref** (the `abcdefghijklmnop` in `https://abcdefghijklmnop.supabase.co`).

2. **Link and push the schema.**
   ```sh
   supabase login                      # opens the browser once
   supabase link --project-ref <ref>   # asks for the database password
   supabase db push --remote           # applies supabase/migrations/*
   ```
   Newer CLIs target a local Docker stack by default: without `--remote`,
   `db push` fails with "failed to connect to postgres … 127.0.0.1".
   `db push` also enables `pg_cron` and `pg_net` and schedules both jobs.

3. **Deploy the three functions.** `verify_jwt = false` is read from
   `supabase/config.toml`; each function does its own checks.
   ```sh
   supabase functions deploy moderation-report
   supabase functions deploy moderation-list
   supabase functions deploy moderation-alerts
   ```
   Then in the dashboard, Edge Functions → each function → Details, confirm
   "Enforce JWT verification" is **off** (pass `--no-verify-jwt` to the deploy
   command if it is not).

4. **Generate the list-signing key.**
   ```sh
   deno run supabase/scripts/generate-signing-key.ts
   ```
   It prints `MODERATION_LIST_SIGNING_KEY=<seed>` (secret) and
   `listPublicKey: '<public key>'` (public). It writes nothing to disk.

5. **Set the function secrets.** Generate the random values with
   `openssl rand -hex 32` (one per secret).
   ```sh
   supabase secrets set \
     MODERATION_LIST_SIGNING_KEY=<seed from step 4> \
     RATE_LIMIT_SALT=<random> \
     MODERATION_CRON_SECRET=<random, at least 32 characters>
   ```
   `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are provided to functions by
   the platform; do not set them.

6. **Notifications** (at least one; both is better).
   - **Email via Resend** (free tier): create a Resend account with the address
     that should receive alerts, create an API key with "sending access", then
     ```sh
     supabase secrets set RESEND_API_KEY=<key> MODERATION_ALERT_EMAIL=<that same address>
     ```
     The default sender `onboarding@resend.dev` can only send to the Resend
     account's own address, which is exactly this use. To send from your own
     domain later, verify it in Resend and set `MODERATION_ALERT_FROM="AirLink <alerts@yourdomain>"`.
   - **Push via ntfy**: install the ntfy app, subscribe to a topic with a long
     random name (anyone who knows a topic name on ntfy.sh can read it), then
     ```sh
     supabase secrets set NTFY_TOPIC_URL=https://ntfy.sh/<long-random-topic>
     # optional, for a protected topic or a self-hosted server:
     supabase secrets set NTFY_TOKEN=<access token>
     ```
   - Optional: `MODERATION_ADMIN_URL` if the admin page is not at
     `https://ale-newport.github.io/airlink/moderation/admin/`.
   Messages contain only the reference, kind, category, received and due times
   and a link to the admin page; never report text or names.

7. **Schedule the SLA alerts** (the one manual SQL step). The cron job reads
   the function URL and the cron secret from Vault. In the dashboard SQL editor:
   ```sql
   select vault.create_secret('https://<ref>.supabase.co/functions/v1/moderation-alerts', 'moderation_alerts_url');
   select vault.create_secret('<same value as MODERATION_CRON_SECRET>', 'moderation_cron_secret');
   ```
   Check it: `select moderation_private.call_alerts_function();` returns a
   request id (not null), and a moment later
   `select status_code, content from net._http_response order by id desc limit 1;`
   shows `200` and `{"alerts":0}`.

8. **Auth for the admin page.**
   - Authentication → Sign In / Providers: **Email** enabled; **"Allow new users
     to sign up" off** (moderators are created by you, nobody signs up).
   - Authentication → **URL Configuration**: Site URL and one Redirect URL both
     `https://ale-newport.github.io/airlink/moderation/admin/`.
   - Email templates can only be edited once custom SMTP is set up. Without
     it, the default Magic Link email carries a **link**, and the admin page
     signs in from that link (it reads the session from the URL fragment and
     removes it). With custom SMTP you can instead paste
     `supabase/templates/magic_link.html` (subject "Your AirLink moderation
     sign-in code"), which shows the 6-digit code the page also accepts.
   - Optional: set the email OTP expiry to 600 seconds.
   - The built-in email sender is heavily rate-limited (a few emails per hour)
     and only delivers to the project team's addresses. That is enough for one
     owner. For more moderators, configure custom SMTP (Resend offers SMTP).

9. **Add yourself as a moderator.** Authentication → Users → Add user → create
   a user with your email (auto-confirm). Then in the SQL editor:
   ```sql
   insert into public.moderators (user_id)
   select id from auth.users where email = '<your email>';
   ```
   Remove a moderator with `delete from public.moderators where user_id = ...;`.

10. **Point the app and website at it.** In `packages/config/src/services.ts`:
    ```ts
    moderation: {
      url: 'https://<ref>.supabase.co',
      anonKey: '<Project Settings → API Keys: the publishable key, sb_publishable_…>',
      listPublicKey: '<listPublicKey from step 4>',
    },
    ```
    These three are public values. Never put the service-role key, the signing
    seed or any other secret there. Put the first two in
    `moderation/admin/config.js` as well (the site build copies it unchanged).

11. **Keepalive.** GitHub → repository Settings → Secrets and variables →
    Actions → **Variables** → New variable `MODERATION_URL` =
    `https://<ref>.supabase.co`. The `Moderation keepalive` workflow then
    requests the list once a day. Run it once by hand (Actions → Moderation
    keepalive → Run workflow) to check it answers 200.

12. **Smoke test the live project.** Open the admin page, sign in with the
    code, submit a test report from the website form, see it in the queue and
    in your email/push, dismiss it with the reason "setup test".

## API contract

All bodies are JSON. Errors are `{"error":"<machine code>"}`.

### `POST /functions/v1/moderation-report`

Headers: `apikey: <anon key>`, `Content-Type: application/json`. No user JWT.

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

### `POST /functions/v1/moderation-alerts`

For pg_cron only. Header `x-moderation-cron-secret: <MODERATION_CRON_SECRET>`;
anything else gets 401. Each open or in-review report (not blocks: they have no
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

Reference implementation (`supabase/functions/_shared/canonical.ts`):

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

**Test vector:** `supabase/functions/_shared/canonical.test-vector.json` has a
report body, its canonical string, the test seed, public key, peer id
derivation (full SHA-256, first 10 bytes, base32) and expected signature, plus
the same for a moderation list. The seeds are the bytes `00..1f` and `40..5f`:
TEST ONLY. The vector was cross-checked against the app's own crypto
(`@noble/curves` via `packages/core`) and `peerIdFromIdentityKey`. Regenerate
with `deno run --allow-write=supabase/functions/_shared supabase/scripts/make-test-vector.ts`.

## Data stored and retention

| Data | Where | Kept |
|---|---|---|
| Reference, kind, category, peer ids, app version/build/platform, device and server times, status, resolution | `reports` | one year after the report is resolved (block notices: one year after they arrive), unless a suspension or ban of the subject is still kept; then deleted by `purge_expired()` |
| Reporter's description, reported content text, subject display name, website subject description, web contact email | `reports` | until 180 days after the report is resolved, then erased by `purge_expired()` daily at 03:15 UTC |
| Moderator actions (who, what, when, notes and reasons) | `moderation_actions` | append-only; deleted only by `purge_expired()`, together with the report or decision they are about |
| Suspensions and bans | `suspensions` | while in force and one year after they are lifted or run out; bans in force are kept |
| Salted hash of a web client's address | `rate_limits` | 24 hours |
| Moderator emails | Supabase Auth | while they are moderators |
| IP addresses | nowhere in this schema. Supabase keeps platform request logs for a short time (see their docs). | |

Unresolved reports are never purged (they should never stay unresolved); the
one exception is a block notice nobody resolved, deleted a year after it
arrived. The audit log stays append-only: only `purge_expired()` can delete
from it, through a transaction-local flag its trigger checks. To
change the retention, edit the defaults in `moderation_private.purge_expired()`
with a new migration and update the privacy policy
(`packages/config/src/legal/`). Notifications to Resend and ntfy carry only
the reference, kind, category and times.

## Free-tier limits and the pause risk

At the time of writing (check supabase.com/pricing, resend.com/pricing):
Supabase Free gives 500 MB of database, 500,000 Edge Function invocations a
month, 50,000 monthly auth users and 2 free projects per account. A report row
is at most a few KB, and the rate limits cap growth at about 250 reports an
hour even under attack. Resend Free sends 100 emails a day and 3,000 a month:
a flood can exhaust it (reports are still stored; see INCIDENT_RESPONSE.md).

**Pause after inactivity.** Supabase pauses free projects after about a week
without activity. A paused project answers nothing: reports fail (the app
should keep and retry them) and no alerts go out. The `Moderation keepalive`
workflow requests the list daily, which queries the database. Two caveats:
Supabase does not publish exactly what counts as activity, so check the
dashboard for pause warnings anyway; and GitHub disables scheduled workflows in
a repository with no activity for 60 days (it emails you first; re-enable it
in the Actions tab). If the project is paused, restore it from the dashboard.
For an app in production with real users, the Pro plan removes the pause.

## Honest limitations

- **Offline phones.** A phone with no internet cannot send a report or block
  notification until it is back online. The app should keep it and resend it
  with the same `reference` (the endpoint is idempotent).
- **Suspensions are eventually consistent.** A suspension reaches a device
  only when that device next downloads the list (or, later, receives it from a
  peer; the signature makes that safe). Two phones that stay offline can keep
  talking.
- **Identity is a key pair.** Someone who wipes the app's identity gets a new
  `peerId` and is not suspended any more. There are no accounts, phone numbers
  or device ids to ban instead, by design.
- **Evidence is the reporter's word.** The reported text comes from the
  reporter's device, signed by the reporter, not by the person reported. Weigh
  it accordingly (see the runbook).
- **Rate limits by address are best effort.** The web limit uses the first
  `x-forwarded-for` address; a determined sender can rotate addresses, so
  there are also global ceilings (50 web and 200 signed reports per hour), and
  identities are free to create, so the per-reporter limit alone does not stop
  a flood.
- **The database owner is all-powerful.** The append-only trigger stops
  moderators, the API and mistakes; the project owner (or a leaked database
  password) can still change the schema.
- **CORS was not tested end to end locally**: the local API gateway answers
  preflights itself. The function's own CORS headers are unit-tested.
- The functions were tested on the local Supabase stack (CLI 3.5, Edge Runtime
  1.80, Postgres 17), not on a hosted project, since none exists yet.

## Local development and tests

The local stack uses `project_id = "airlink"` and ports 55420-55429/55483, so it
runs beside other local Supabase projects; studio, storage, realtime, analytics
and the mail catcher are off.

```sh
# Unit tests (no Docker): canonical JSON, test vector, schema, rate-limit keys, CORS, notifications
deno test --allow-env supabase/tests/unit/

# Database tests (pgTAP): RLS, RPCs, audit log, rate limits, SLA claims, retention
supabase start --workdir .        # or `supabase db start` for Postgres only
supabase test db --workdir .
supabase db lint --workdir . --fail-on warning

# End to end, against the local stack with throwaway secrets (resets the local
# airlink database, serves the functions, runs supabase/tests/e2e.ts, stops the stack)
supabase/tests/run-e2e.sh          # KEEP_STACK=1 to leave it running

supabase stop --workdir .
```

The e2e run writes fake secrets to `supabase/functions/.env.local` (ignored by
git) and runs a mock ntfy server on port 55498 to check that notifications
arrive and never contain report text. CI (`.github/workflows/moderation-backend.yml`)
runs the unit tests, type-checks everything, and runs the pgTAP tests and lint
on a Postgres-only local stack.
