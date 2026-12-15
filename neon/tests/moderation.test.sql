-- pgTAP: row-level security, moderator RPCs, audit log, rate limits, SLA
-- alerts and retention, against a Neon branch. Run with neon/tests/run-db-tests.sh
-- (it creates a throwaway branch, applies neon/migrations and deletes it).
begin;
create extension if not exists pgtap;
select plan(88);

-- Start from empty tables so counts do not depend on whatever the branch
-- already holds (a test branch is a copy of production). Everything is rolled
-- back at the end, and the branch is deleted afterwards.
-- Neon does not let the owner set session_replication_role, so the cleanup
-- uses the same transaction-local flag that purge_expired() uses.
select set_config('moderation.retention_purge', 'on', true);
delete from public.moderation_actions;
delete from public.reports;
delete from public.suspensions;
delete from public.rate_limits;
delete from public.moderators;
select set_config('moderation.retention_purge', 'off', true);

-- ------------------------------------------------------------------ fixtures
insert into neon_auth."user" (id, name, email, "emailVerified", "createdAt", "updatedAt")
values ('11111111-1111-1111-1111-111111111111', 'mod', 'mod@example.test', true, now(), now()),
       ('22222222-2222-2222-2222-222222222222', 'user', 'user@example.test', true, now(), now());
insert into public.moderators (user_id) values ('11111111-1111-1111-1111-111111111111');

create function pg_temp.report(ref text, kind text, reporter text, subject text) returns jsonb
language sql as $$
  select public.submit_report(jsonb_build_object(
    'reference', ref, 'kind', kind, 'category', case kind when 'block' then 'blocked' else 'harassment' end,
    'description', 'private words', 'reporter_peer_id', reporter, 'subject_peer_id', subject,
    'subject_display_name', 'Sam', 'content_kind', 'message', 'content_text', 'the evidence',
    'content_sent_at', 1733699990000, 'app_version', '1.0.0', 'app_build', '11', 'platform', 'ios',
    'created_at', 1733700000000))
$$;
create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true)
$$;

-- ------------------------------------------------- submit_report (service role)
select is(pg_temp.report('AL-0000-0001', 'report', 'RRRRRRRRRRRRRRRR', 'SSSSSSSSSSSSSSSS') ->> 'result', 'created',
  'a new report is created');
select is(pg_temp.report('AL-0000-0001', 'report', 'RRRRRRRRRRRRRRRR', 'SSSSSSSSSSSSSSSS') ->> 'result', 'duplicate',
  'resending the same reference is idempotent');
select is((select count(*)::int from public.reports where reference = 'AL-0000-0001'), 1, 'no duplicate row');
select is(pg_temp.report('AL-0000-0001', 'report', 'TTTTTTTTTTTTTTTT', 'SSSSSSSSSSSSSSSS') ->> 'result', 'conflict',
  'the same reference from another reporter is a conflict');
select is(pg_temp.report('AL-0000-0002', 'block', 'RRRRRRRRRRRRRRRR', 'SSSSSSSSSSSSSSSS') ->> 'result', 'created',
  'a block is stored');
select is(pg_temp.report('AL-0000-0003', 'report', 'TTTTTTTTTTTTTTTT', 'VVVVVVVVVVVVVVVV') ->> 'result', 'created',
  'a report about another subject');
select is((select due_at - received_at from public.reports where reference = 'AL-0000-0001'), interval '24 hours',
  'due_at is received_at + 24h');

-- 30 per reporter per rolling 24h (2 already sent by RRRR...)
select is((select count(*)::int from generate_series(3, 30) i
           where pg_temp.report('AL-1000-' || lpad(i::text, 4, '0'), 'report', 'RRRRRRRRRRRRRRRR', 'WWWWWWWWWWWWWWWW') ->> 'result' = 'created'),
  28, 'reports 3..30 within 24h are accepted');
select is(pg_temp.report('AL-1000-0031', 'report', 'RRRRRRRRRRRRRRRR', 'WWWWWWWWWWWWWWWW') ->> 'result', 'rate_limited',
  'the 31st report within 24h is rate-limited');

-- web form: 5 per hashed client per hour
create function pg_temp.web(ref text, k text) returns jsonb language sql as $$
  select public.submit_report(jsonb_build_object('reference', ref, 'kind', 'web', 'category', 'threat',
    'description', 'web words', 'contact_email', 'a@example.test'), k)
$$;
select is((select count(*)::int from generate_series(1, 5) i
           where pg_temp.web('AL-2000-000' || i, 'hash-a') ->> 'result' = 'created'), 5, 'five web reports per hour');
select is(pg_temp.web('AL-2000-0006', 'hash-a') ->> 'result', 'rate_limited', 'the sixth is rate-limited');
select is(pg_temp.web('AL-2000-0007', 'hash-b') ->> 'result', 'created', 'another client is not affected');
select is(pg_temp.web('AL-2000-0001', 'hash-c') ->> 'result', 'duplicate', 'web resend is idempotent');
select throws_ok($$ select public.submit_report('{"reference":"AL-2000-0009","kind":"web","category":"spam","description":"x"}'::jsonb) $$,
  '22023', null, 'web reports need a rate-limit key');
select is((select count(*)::int from public.rate_limits where key = 'hash-a'), 5, 'only the hash is kept for rate limiting');

-- ------------------------------------------------------------- anonymous
set local role anonymous;
select throws_ok('select id from public.reports', '42501', null, 'anonymous cannot read reports');
select throws_ok('select * from public.suspensions', '42501', null, 'anonymous cannot read suspensions');
select throws_ok('select * from public.moderation_actions', '42501', null, 'anonymous cannot read the audit log');
select throws_ok('select * from public.moderators', '42501', null, 'anonymous cannot read moderators');
select throws_ok('select * from public.rate_limits', '42501', null, 'anonymous cannot read rate limits');
select throws_ok($$ insert into public.reports (reference, kind, category, reporter_peer_id, subject_peer_id)
  values ('AL-3000-0001', 'report', 'spam', 'RRRRRRRRRRRRRRRR', 'SSSSSSSSSSSSSSSS') $$, '42501', null, 'anonymous cannot insert reports');
select throws_ok($$ insert into public.suspensions (peer_id, status, reason) values ('SSSSSSSSSSSSSSSS', 'banned', 'x') $$,
  '42501', null, 'anonymous cannot insert suspensions');
select throws_ok($$ select public.submit_report('{}'::jsonb, 'k') $$, '42501', null, 'anonymous cannot call submit_report');
select throws_ok('select * from public.report_queue()', '42501', null, 'anonymous cannot call report_queue');
select throws_ok($$ select public.set_report_status(gen_random_uuid(), 'dismissed', 'x') $$, '42501', null,
  'anonymous cannot call set_report_status');
select throws_ok($$ select public.suspend_peer('SSSSSSSSSSSSSSSS', 'banned', 'x') $$, '42501', null,
  'anonymous cannot call suspend_peer');
select throws_ok('select * from public.moderation_list_entries()', '42501', null, 'anonymous cannot call moderation_list_entries');
select throws_ok('select * from public.claim_sla_alerts()', '42501', null, 'anonymous cannot call claim_sla_alerts');
reset role;

-- ------------------------------------------- authenticated, not a moderator
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select is((select count(*)::int from public.reports), 0, 'a non-moderator sees no reports');
select is((select count(*)::int from public.suspensions), 0, 'a non-moderator sees no suspensions');
select is((select count(*)::int from public.moderation_actions), 0, 'a non-moderator sees no audit rows');
select is((select count(*)::int from public.report_queue()), 0, 'a non-moderator gets an empty queue');
select is(public.is_moderator(), false, 'is_moderator() is false');
select throws_ok($$ select public.set_report_status((select gen_random_uuid()), 'in_review') $$, '42501',
  'not a moderator', 'set_report_status refuses a non-moderator');
select throws_ok($$ select public.suspend_peer('SSSSSSSSSSSSSSSS', 'banned', 'x') $$, '42501', 'not a moderator',
  'suspend_peer refuses a non-moderator');
select throws_ok($$ select public.lift_suspension('SSSSSSSSSSSSSSSS', 'x') $$, '42501', 'not a moderator',
  'lift_suspension refuses a non-moderator');
select throws_ok($$ select public.add_note(gen_random_uuid(), 'x') $$, '42501', 'not a moderator',
  'add_note refuses a non-moderator');
select throws_ok($$ select * from public.get_report_evidence(gen_random_uuid()) $$, '42501', 'not a moderator',
  'get_report_evidence refuses a non-moderator');
select throws_ok($$ select public.submit_report('{}'::jsonb, 'k') $$, '42501', null,
  'authenticated users cannot call submit_report');
select throws_ok($$ update public.reports set status = 'dismissed' $$, '42501', null, 'no direct update on reports');
reset role;

-- ----------------------------------------------------------------- moderator
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select is(public.is_moderator(), true, 'is_moderator() is true');
select is((select count(*)::int from public.reports), 37, 'a moderator sees every report');
select throws_ok('select description from public.reports', '42501', null,
  'evidence columns are not directly readable, even by a moderator');
select is((select count(*)::int from public.report_queue()), 37, 'the queue lists every open report');
select is((select subject_report_count from public.report_queue() where reference = 'AL-0000-0001'), 2::bigint,
  'per-subject count includes the block');
select is((select subject_block_count from public.report_queue() where reference = 'AL-0000-0001'), 1::bigint,
  'per-subject block count');
select is((select description from public.get_report_evidence((select id from public.reports where reference = 'AL-0000-0001'))),
  'private words', 'get_report_evidence returns the text');
select is((select count(*)::int from public.moderation_actions where action = 'view_evidence'), 1,
  'viewing evidence is audited');

select lives_ok($$ select public.set_report_status((select id from public.reports where reference = 'AL-0000-0001'), 'in_review') $$,
  'mark in review');
select throws_ok($$ select public.set_report_status((select id from public.reports where reference = 'AL-0000-0001'), 'dismissed') $$,
  '22023', null, 'dismissing needs a reason');
select lives_ok($$ select public.add_note((select id from public.reports where reference = 'AL-0000-0001'), 'asked for context') $$,
  'add a note');
select lives_ok($$ select public.suspend_peer('SSSSSSSSSSSSSSSS', 'suspended', 'harassment, first offence',
  now() + interval '7 days', (select id from public.reports where reference = 'AL-0000-0001')) $$, 'suspend for 7 days');
select throws_ok($$ select public.suspend_peer('SSSSSSSSSSSSSSSS', 'banned', 'x', now() + interval '1 day') $$,
  '22023', null, 'a ban has no end date');
select throws_ok($$ select public.suspend_peer('not-a-peer-id', 'banned', 'x') $$, '22023', null, 'peer id is validated');
select lives_ok($$ select public.set_report_status((select id from public.reports where reference = 'AL-0000-0001'),
  'actioned', 'suspended 7 days') $$, 'close as actioned');
select is((select subject_suspension from public.report_queue() where reference = 'AL-0000-0003'), null,
  'other subjects are not suspended');
select results_eq(
  $$ select action::text from public.moderation_actions
     where report_id = (select id from public.reports where reference = 'AL-0000-0001') order by id $$,
  array['view_evidence', 'set_status', 'note', 'suspend', 'action_taken'],
  'every moderator action is in the audit trail, in order');
select is((select actor from public.moderation_actions where action = 'suspend'),
  '11111111-1111-1111-1111-111111111111'::uuid, 'the audit row names the moderator');
select throws_ok($$ select * from public.moderation_list_entries() $$, '42501', null,
  'moderators cannot call the service-role list function');
select throws_ok($$ delete from public.moderation_actions $$, '42501', null, 'a moderator cannot delete audit rows');
reset role;

-- ------------------------------------------------- audit log is append-only
select throws_ok($$ update public.moderation_actions set detail = '{}' $$, '42501', 'moderation_actions is append-only',
  'UPDATE on the audit log is rejected even for the owner');
select throws_ok($$ delete from public.moderation_actions $$, '42501', 'moderation_actions is append-only',
  'DELETE on the audit log is rejected even for the owner');
select throws_ok($$ truncate public.moderation_actions cascade $$, '42501', 'moderation_actions is append-only',
  'TRUNCATE on the audit log is rejected');

-- ------------------------------------------------------------ signed list
select results_eq($$ select peer_id, status::text from public.moderation_list_entries() $$,
  $$ values ('SSSSSSSSSSSSSSSS'::text, 'suspended'::text) $$, 'the list has the active suspension');
insert into public.suspensions (peer_id, status, reason, until) values ('XXXXXXXXXXXXXXXX', 'suspended', 'old', now() - interval '1 day');
select is((select count(*)::int from public.moderation_list_entries() where peer_id = 'XXXXXXXXXXXXXXXX'), 0,
  'expired suspensions are not listed');
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select lives_ok($$ select public.lift_suspension('SSSSSSSSSSSSSSSS', 'appeal accepted') $$, 'lift a suspension');
reset role;
select is((select count(*)::int from public.moderation_list_entries()), 0, 'lifted suspensions are not listed');

-- ---------------------------------------------------------------- SLA alerts
update public.reports set received_at = now() - interval '13 hours' where reference = 'AL-0000-0003';
update public.reports set received_at = now() - interval '25 hours' where reference in ('AL-0000-0002', 'AL-2000-0007');
select results_eq($$ select reference, level from public.claim_sla_alerts() order by reference $$,
  $$ values ('AL-0000-0003'::text, 1), ('AL-2000-0007'::text, 3) $$,
  '12h and overdue alerts are claimed; blocks have no SLA');
select is((select count(*)::int from public.claim_sla_alerts()), 0, 'a second run claims nothing');
update public.reports set received_at = now() - interval '21 hours' where reference = 'AL-0000-0003';
select results_eq($$ select reference, level from public.claim_sla_alerts() $$,
  $$ values ('AL-0000-0003'::text, 2) $$, 'the 20h alert is claimed once');

-- ----------------------------------------------------------------- retention
update public.reports set resolved_at = now() - interval '181 days' where reference = 'AL-0000-0001';
insert into public.rate_limits (key, created_at) values ('old', now() - interval '25 hours');
select is(moderation_private.purge_expired(), 1, 'one resolved report is past retention');
select is((select row(description, content_text, subject_display_name)::text from public.reports where reference = 'AL-0000-0001'),
  row(null::text, null::text, null::text)::text, 'its text is erased');
select is((select count(*)::int from public.rate_limits where key = 'old'), 0, 'rate-limit rows older than 24h are purged');

-- Decisions: kept while in force and one year after they end; closed reports
-- one year after closing unless a decision about that person is still kept.
insert into public.suspensions (peer_id, status, reason, created_at, lifted_at) values
  ('K000000000000001', 'suspended', 'lifted long ago', now() - interval '2 years', now() - interval '13 months');
insert into public.suspensions (peer_id, status, reason, until, created_at) values
  ('E000000000000001', 'suspended', 'ran out long ago', now() - interval '13 months', now() - interval '2 years');
insert into public.suspensions (peer_id, status, reason, created_at) values
  ('B000000000000001', 'banned', 'banned', now() - interval '3 years');
insert into public.reports (reference, kind, category, reporter_peer_id, subject_peer_id, received_at, status, resolved_at) values
  ('AL-7000-0001', 'report', 'harassment', 'R000000000000001', 'K000000000000001', now() - interval '2 years', 'actioned', now() - interval '13 months'),
  ('AL-7000-0002', 'report', 'harassment', 'R000000000000001', 'B000000000000001', now() - interval '3 years', 'actioned', now() - interval '2 years'),
  ('AL-7000-0003', 'report', 'spam', 'R000000000000001', 'N000000000000001', now() - interval '100 days', 'dismissed', now() - interval '100 days'),
  ('AL-7000-0004', 'block', 'blocked', 'R000000000000001', 'N000000000000002', now() - interval '13 months', 'open', null);
insert into public.moderation_actions (report_id, subject_peer_id, action, created_at)
  select id, subject_peer_id, 'action_taken', now() - interval '13 months' from public.reports where reference = 'AL-7000-0001';
insert into public.moderation_actions (subject_peer_id, action, created_at) values
  ('K000000000000001', 'suspend', now() - interval '2 years');
select lives_ok('select moderation_private.purge_expired()', 'the retention purge runs');
select is((select count(*)::int from public.suspensions where peer_id in ('K000000000000001', 'E000000000000001')), 0,
  'decisions that ended more than a year ago are deleted');
select is((select count(*)::int from public.suspensions where peer_id = 'B000000000000001'), 1, 'a ban in force is kept');
select is((select count(*)::int from public.reports where reference in ('AL-7000-0001', 'AL-7000-0004')), 0,
  'old closed reports and old block notices are deleted');
select is((select count(*)::int from public.reports where reference in ('AL-7000-0002', 'AL-7000-0003')), 2,
  'reports about a banned person, and recent ones, are kept');
select is((select count(*)::int from public.moderation_actions where subject_peer_id = 'K000000000000001'), 0,
  'the audit entries about an expired decision are deleted');
select ok(exists (select 1 from public.moderation_actions where action = 'purge' and subject_peer_id is null
                  and detail ? 'decision_retention'), 'the purge leaves one entry that names no one');
select throws_ok('delete from public.moderation_actions', '42501', null, 'outside the purge the audit log is still append-only');

-- ------------------------------------------------- global web-report ceiling
select is((select count(*)::int from generate_series(1, 45) i
           where pg_temp.web('AL-4000-' || lpad(i::text, 4, '0'), 'key-' || i) ->> 'result' = 'created'), 45,
  'web reports from many clients are accepted up to 50 per hour in total (5 already this hour)');
select is(pg_temp.web('AL-4000-0046', 'key-fresh') ->> 'result', 'rate_limited', 'the 51st web report in an hour is refused');

-- ---------------------------------------------- global signed-report ceiling
select ok((select bool_and(pg_temp.report('AL-5' || lpad(i::text, 3, '0') || '-0000', 'report',
             'Q' || lpad(i::text, 15, '0'), 'SSSSSSSSSSSSSSSS') ->> 'result' = 'created')
           from generate_series(1, 200 - (select count(*)::int from public.reports
                                          where kind <> 'web' and received_at > now() - interval '1 hour')) i),
  'signed reports from many devices are accepted up to 200 per hour in total');
select is(pg_temp.report('AL-6000-0000', 'report', 'P000000000000001', 'SSSSSSSSSSSSSSSS') ->> 'result', 'rate_limited',
  'the 201st signed report in an hour is refused, even from a new device');

-- ------------------------------------------------------- moderation_api role
-- The Neon Function's role: the four functions it needs, no table access.
select ok(has_function_privilege('moderation_api', 'public.submit_report(jsonb, text)', 'execute')
  and has_function_privilege('moderation_api', 'public.moderation_list_entries()', 'execute')
  and has_function_privilege('moderation_api', 'public.claim_sla_alerts()', 'execute')
  and has_function_privilege('moderation_api', 'moderation_private.purge_expired(interval, interval)', 'execute'),
  'moderation_api can run submit_report, the list, the SLA claim and the purge');
select ok(not has_function_privilege('moderation_api', 'public.set_report_status(uuid, public.report_status, text)', 'execute')
  and not has_function_privilege('moderation_api', 'public.suspend_peer(text, public.suspension_status, text, timestamptz, uuid)', 'execute'),
  'moderation_api cannot run moderator RPCs');
select ok(not has_table_privilege('moderation_api', 'public.reports', 'select')
  and not has_table_privilege('moderation_api', 'public.moderation_actions', 'insert')
  and not has_table_privilege('authenticated', 'public.reports', 'insert')
  and not has_table_privilege('anonymous', 'public.suspensions', 'select'),
  'no direct table privileges for the function role or the Data API roles');

select * from finish();
rollback;
