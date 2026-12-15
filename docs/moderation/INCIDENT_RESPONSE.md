# Moderation incident response

What to do when the moderation backend misbehaves, a key leaks, a spam wave
hits, or data may have been exposed. Setup and architecture:
[BACKEND.md](BACKEND.md). Daily work: [MODERATION_RUNBOOK.md](MODERATION_RUNBOOK.md).

For every incident: write down what you saw and did, with UTC times, as you go
(a private document, not the repository). Afterwards, add a short note to each
affected report in the admin page.

## 1. Backend down

Symptoms: the admin page cannot load, the app cannot send reports, no alerts
arrive.

1. Check neonstatus.com and the project in the Neon Console
   (project `airlink`, branch `main`). Free-plan limits reached (compute hours,
   storage) show there.
2. **Function errors**: `neon logs query --project-id aged-grass-93789796 --branch main --source function --since 6h`
   (or Console → Functions → moderation → Logs). Logs contain only references,
   categories and error codes. Typical causes: `not_configured` (a secret is
   missing: redeploy with the env file, BACKEND.md step 7), `storage_failed`
   (database unreachable, the `airlink_api` password changed, or a migration
   missing: `neon/scripts/migrate.sh`).
3. **Builds 11 and 12 only** (the legacy Supabase proxies): if the
   `Moderation keepalive` workflow fails, check the Supabase dashboard for a
   paused project and restore it; check the workflow is still enabled (GitHub
   disables scheduled workflows after 60 days without repository activity).
4. **Database full** (0.5 GB on the Free plan): see section 3 (most likely a
   flood); delete nothing from `moderation_actions` (it is append-only by design).
5. While it is down, reports wait on the phones and are resent with the same
   reference (safe: the endpoint is idempotent). Afterwards, check the queue:
   the deadlines count from when the server **received** each report.
6. Alerts missed? Check the trigger runs in the function logs (each run logs
   `moderation-alerts: N alert(s)`) and check the queue by hand.

## 2. Key or secret leak

| What leaked | Severity | What to do |
|---|---|---|
| **`MODERATION_DATABASE_URL`** (the `airlink_api` password) | Medium: it can only run the four API functions (submit a report, read the public list, claim alerts, purge expired data), never read reports | `alter role airlink_api password '<new>'` as the owner, update the env file, redeploy (BACKEND.md step 7). |
| **Owner connection string / `neondb_owner` password** | **Critical**: full database access | Immediately: Console → Branches → main → Roles → `neondb_owner` → Reset password (or `neon roles reset-password`). Update `~/.config/airlink-neon/owner.env`. Then treat it as a possible breach (section 4): review `moderation_actions`, `suspensions` and recent `reports` for changes you did not make. |
| **Neon API key** | **Critical**: control of the whole account | Revoke it in Console → Account settings → API keys, create a new one only if needed, check the project for branches, roles or functions you did not create. |
| **Supabase secret key or database password** (legacy) | High for the old copy of the data (frozen on 2026-12-15) | Roll it in the Supabase dashboard (Project Settings → API keys / Database). The proxies get the new key automatically. |
| **`MODERATION_LIST_SIGNING_KEY`** | High: someone could forge suspension lists | See [signing key rotation](#signing-key-rotation). |
| **`RATE_LIMIT_SALT`** | Low | Set a new random value in the env file and redeploy. Effect: web rate-limit counters restart. |
| **`RESEND_API_KEY`** | Medium: someone can send email as your Resend account | Revoke it in Resend, create a new one, put it in the env file and redeploy. |
| **ntfy topic / token** | Medium: someone can read alert pushes (references and categories only) | Pick a new random topic (and token), update `NTFY_TOPIC_URL`/`NTFY_TOKEN`, resubscribe the phone. |
| **A moderator's mailbox** | High: email codes give admin access | Remove them from `moderators` at once; Neon Console → Auth → Users → delete the user (ends their sessions); review their recent actions in `moderation_actions`. |

### Signing key rotation

The app trusts exactly one list key, `services.moderation.listPublicKey`,
compiled into the app. Effects of rotating:

1. `deno run neon/scripts/generate-signing-key.ts` → new seed and public key.
2. Put the new seed in the env file as `MODERATION_LIST_SIGNING_KEY` and
   redeploy (BACKEND.md step 7). From now on lists are signed with the new key.
   Also update `NEON_LIST_PUBLIC_KEY` in `supabase/functions/_shared/neon.ts`
   and redeploy the legacy proxies, or they refuse the new list (502) and
   builds 11 and 12 keep their last good list.
   (The old key builds 11 and 12 trust is the Supabase secret
   `MODERATION_LIST_SIGNING_KEY`; if that one leaks, `supabase secrets set` a
   new one: those builds then keep their last list, which fails closed.)
3. Installed apps still expect the old key, so they **reject** new lists and
   keep their last good list (they fail closed: no new suspensions reach them,
   none are lost). Ship an app update with the new `listPublicKey` as fast as
   possible; App Review can be asked for an expedited review.
4. Until users update, whoever holds the leaked key could forge lists that
   installed apps accept (suspending innocent ids or dropping suspensions),
   but only if they can get the forged list onto a phone (the app downloads
   from the project URL over TLS, or later from peers). The app's rule of
   ignoring lists older than the one it has limits replays but not forgeries.
5. Planned rotation (no leak): better to first ship an app version that accepts
   both the current and the next key, then switch the secret, then drop the old
   key in a later version. That needs a small change on the app side
   (accepting a list of keys); worth doing before the first real rotation.

## 3. Spam waves

Signs: many reports in a short time, the same subject or reporter over and
over, nonsense text, Resend's daily limit reached.

Built-in limits: 30 signed reports per reporter per 24h and 200 per hour in
total; 5 web reports per client address per hour and 50 per hour in total.
Requests over a limit get 429 and are not stored or notified.

1. Find the pattern in the admin page (subject history, reporter peer ids,
   categories). Do **not** dismiss genuine reports caught in the wave.
2. **Website form being abused:** switch it off at once: add
   `WEB_FORM_DISABLED=1` to the env file and redeploy (BACKEND.md step 7).
   Web reports then get 503 `not_configured`; the app is unaffected. Put it
   back with `WEB_FORM_DISABLED=0` when calm.
3. **Fake reports against one person** (from many new identities): dismiss
   them with "spam wave, no violation" and note it on the subject. Do not
   suspend the victim.
4. **A real abuser sending spam to many people:** ban the subject once.
5. **Bulk dismiss** (owner, SQL editor; recorded in the audit log as a system
   action). Check the `select` first, then run the rest:
   ```sql
   -- preview
   select reference, kind, category, reporter_peer_id, received_at from public.reports
   where status = 'open' and received_at > now() - interval '6 hours' and <your condition>;
   -- apply
   with d as (
     update public.reports set status = 'dismissed', resolution = 'spam wave: <short description>', resolved_at = now()
     where status = 'open' and received_at > now() - interval '6 hours' and <your condition>
     returning id, subject_peer_id
   )
   insert into public.moderation_actions (report_id, subject_peer_id, actor, action, detail)
   select id, subject_peer_id, null, 'dismiss', jsonb_build_object('bulk', true, 'reason', 'spam wave') from d;
   ```
6. If email notifications ran out (Resend quota), rely on the admin page and
   ntfy until the next day; consider a paid Resend tier if it happens twice.
7. If the database is filling up, contact Neon support or upgrade
   temporarily rather than deleting evidence.

## 4. Data breach (personal data exposed or possibly exposed)

Personal data here: report text, display names, peer ids, web reporters'
emails, moderator emails.

1. **Contain**: rotate whatever leaked (section 2), remove any compromised
   moderator, and take the admin page offline if it is involved.
2. **Assess**: what data, whose, how many, since when, is it still exposed?
   `moderation_actions` shows every evidence view and decision (with actor);
   Neon function logs and the Console's monitoring show access for a limited
   period, so look early.
3. **GDPR**: if the breach is likely to put people's rights at risk, the
   controller must notify the competent supervisory authority **within 72
   hours of becoming aware of it**, and tell affected people without undue
   delay if the risk is high. Even if you decide not to notify, document the
   breach and the reasoning. Controller: **[LEGAL ENTITY NAME]**; supervisory
   authority: **[AUTHORITY FOR YOUR COUNTRY]**; privacy contact:
   **[PRIVACY CONTACT EMAIL]**. Get legal advice: **[LEGAL ADVISER]**.
4. **Tell Neon** (or Supabase, for the legacy copy) if their platform was
   involved (support ticket).
5. **Fix and review**: how did it happen, what prevents it next time; update
   this document.

## 5. SLA breach (a report went past 24 hours)

1. Handle the overdue report(s) now.
2. Add a note on each: why it was late ("moderator unavailable", "alerts not
   delivered", "backend down").
3. Find the cause: were alerts sent? (`select reference, alerts_sent from
   public.reports where reference = 'AL-...';` 3 means the overdue alert was
   claimed; then check the Resend dashboard and ntfy app.) Is the trigger
   running? (`neon logs query --project-id aged-grass-93789796 --branch main --source function --since 24h`
   should show one `moderation-alerts:` line an hour.)
4. Fix it: a second moderator, an extra notification channel, or a missing
   notification secret (BACKEND.md step 6).
5. If App Review asks, answer factually: what happened, when the report was
   handled, what changed so it does not happen again.
