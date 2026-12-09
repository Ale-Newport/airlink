# Moderation incident response

What to do when the moderation backend misbehaves, a key leaks, a spam wave
hits, or data may have been exposed. Setup and architecture:
[BACKEND.md](BACKEND.md). Daily work: [MODERATION_RUNBOOK.md](MODERATION_RUNBOOK.md).

For every incident: write down what you saw and did, with UTC times, as you go
(a private document, not the repository). Afterwards, add a short note to each
affected report in the admin page.

## 1. Backend down

Symptoms: the admin page cannot load, the keepalive workflow fails, the app
cannot send reports, no alerts arrive.

1. Check the Supabase status page and the project dashboard.
2. **Paused project** (free tier, inactivity): restore it from the dashboard.
   Then check the keepalive workflow is enabled (GitHub disables scheduled
   workflows after 60 days without repository activity) and that the
   `MODERATION_URL` variable is right.
3. **Function errors**: Edge Functions → the function → Logs. Logs contain
   only references, categories and error codes. Typical causes:
   `not_configured` (a secret is missing: `supabase secrets list`),
   `storage_failed` (database unreachable or a migration missing:
   `supabase db push`).
4. **Database full** (500 MB): see section 3 (most likely a flood); delete
   nothing from `moderation_actions` (it is append-only by design).
5. While it is down, reports wait on the phones and are resent with the same
   reference (safe: the endpoint is idempotent). Afterwards, check the queue:
   the deadlines count from when the server **received** each report.
6. Alerts missed? Run `select moderation_private.call_alerts_function();` in
   the SQL editor and check the queue by hand.

## 2. Key or secret leak

| What leaked | Severity | What to do |
|---|---|---|
| **anon / publishable key** | Low: it is public by design and has no table access | Nothing urgent. Rotating it needs an app update, so only rotate if it is being abused (and then also add rate limits in the dashboard). |
| **service-role / secret key** | **Critical**: full database access | Immediately: Project Settings → API keys → roll/revoke the secret key (or, for legacy JWT keys, generate a new JWT secret, which also invalidates the anon key and every session). Functions get the new key automatically; redeploy them to be sure. If the anon key changed, update `packages/config/src/services.ts` and ship app and site updates. Then treat it as a possible breach (section 4): review `moderation_actions`, `suspensions` and recent `reports` for changes you did not make. |
| **Database password** | **Critical** | Project Settings → Database → reset the password. Then as above. |
| **`MODERATION_LIST_SIGNING_KEY`** | High: someone could forge suspension lists | See [signing key rotation](#signing-key-rotation). |
| **`MODERATION_CRON_SECRET`** | Low: lets someone trigger alert digests | New value: `supabase secrets set MODERATION_CRON_SECRET=<new>` and in SQL `select vault.update_secret((select id from vault.secrets where name = 'moderation_cron_secret'), '<new>');` |
| **`RATE_LIMIT_SALT`** | Low | Set a new random value. Effect: web rate-limit counters restart. |
| **`RESEND_API_KEY`** | Medium: someone can send email as your Resend account | Revoke it in Resend, create a new one, `supabase secrets set RESEND_API_KEY=<new>`. |
| **ntfy topic / token** | Medium: someone can read alert pushes (references and categories only) | Pick a new random topic (and token), update `NTFY_TOPIC_URL`/`NTFY_TOKEN`, resubscribe the phone. |
| **A moderator's mailbox** | High: email codes give admin access | Remove them from `moderators` at once; Authentication → Users → sign them out / delete; review their recent actions in `moderation_actions`. |

### Signing key rotation

The app trusts exactly one list key, `services.moderation.listPublicKey`,
compiled into the app. Effects of rotating:

1. `deno run supabase/scripts/generate-signing-key.ts` → new seed and public key.
2. `supabase secrets set MODERATION_LIST_SIGNING_KEY=<new seed>`. From now on
   lists are signed with the new key.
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
2. **Website form being abused:** switch it off at once with
   `supabase secrets unset RATE_LIMIT_SALT` (web reports then get 503
   `not_configured`; the app is unaffected). Put it back when calm.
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
7. If the database is filling up, contact Supabase support or upgrade
   temporarily rather than deleting evidence.

## 4. Data breach (personal data exposed or possibly exposed)

Personal data here: report text, display names, peer ids, web reporters'
emails, moderator emails.

1. **Contain**: rotate whatever leaked (section 2), remove any compromised
   moderator, and take the admin page offline if it is involved.
2. **Assess**: what data, whose, how many, since when, is it still exposed?
   `moderation_actions` shows every evidence view and decision (with actor);
   Supabase logs show API access for a limited period, so look early.
3. **GDPR**: if the breach is likely to put people's rights at risk, the
   controller must notify the competent supervisory authority **within 72
   hours of becoming aware of it**, and tell affected people without undue
   delay if the risk is high. Even if you decide not to notify, document the
   breach and the reasoning. Controller: **[LEGAL ENTITY NAME]**; supervisory
   authority: **[AUTHORITY FOR YOUR COUNTRY]**; privacy contact:
   **[PRIVACY CONTACT EMAIL]**. Get legal advice: **[LEGAL ADVISER]**.
4. **Tell Supabase** if their platform was involved (support ticket).
5. **Fix and review**: how did it happen, what prevents it next time; update
   this document.

## 5. SLA breach (a report went past 24 hours)

1. Handle the overdue report(s) now.
2. Add a note on each: why it was late ("moderator unavailable", "alerts not
   delivered", "backend down").
3. Find the cause: were alerts sent? (`select reference, alerts_sent from
   public.reports where reference = 'AL-...';` 3 means the overdue alert was
   claimed; then check the Resend dashboard and ntfy app.) Is the cron job
   running? (`select * from cron.job_run_details order by start_time desc limit 10;`
   and `select * from net._http_response order by id desc limit 5;`)
4. Fix it: a second moderator, an extra notification channel, or repaired
   Vault secrets (BACKEND.md step 7).
5. If App Review asks, answer factually: what happened, when the report was
   handled, what changed so it does not happen again.
