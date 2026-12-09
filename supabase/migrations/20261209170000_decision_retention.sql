-- Retention for decisions and closed reports, as the Privacy Policy states:
--
--   - the free text of a closed report is erased 180 days after it is closed
--     (unchanged);
--   - the record of a decision (the AirLink ID, the decision, its date) is kept
--     while a suspension or ban is in force and for one year afterwards;
--   - a closed report, and the audit entries about it, are deleted one year
--     after it was closed, unless a decision about that person is still kept;
--   - a block notice nobody resolved is deleted one year after it arrived,
--     on the same condition.
--
-- The audit log stays append-only for everyone, moderators included. Only
-- this function may delete from it, and only rows past retention: it sets a
-- transaction-local flag that the trigger checks.

create or replace function moderation_private.reject_audit_change() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if tg_op = 'DELETE' and current_setting('moderation.retention_purge', true) = 'on' then
    return old;
  end if;
  raise exception 'moderation_actions is append-only' using errcode = '42501';
end
$$;

drop function moderation_private.purge_expired(interval);

create function moderation_private.purge_expired(
  p_retention interval default interval '180 days',
  p_decision_retention interval default interval '1 year'
)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_count integer;
  v_suspensions integer;
  v_reports integer;
  v_actions integer;
begin
  -- 1. Erase the free text of reports closed more than p_retention ago.
  with purged as (
    update public.reports
      set description = null, content_text = null, contact_email = null,
          subject_description = null, subject_display_name = null
      where status in ('actioned', 'dismissed')
        and resolved_at < now() - p_retention
        and (description is not null or content_text is not null or contact_email is not null
             or subject_description is not null or subject_display_name is not null)
      returning id, subject_peer_id
  )
  insert into public.moderation_actions (report_id, subject_peer_id, actor, action, detail)
  select id, subject_peer_id, null, 'purge', jsonb_build_object('retention', p_retention::text)
  from purged;
  get diagnostics v_count = row_count;

  -- 2. Decisions that ended (lifted, or a suspension that ran out) more than
  --    p_decision_retention ago. A ban in force is never "ended".
  delete from public.suspensions
    where coalesce(lifted_at, case when status = 'suspended' then until end) < now() - p_decision_retention;
  get diagnostics v_suspensions = row_count;

  -- 3. Closed reports (and unresolved block notices) older than
  --    p_decision_retention whose subject has no decision still kept, with
  --    their audit entries; then audit entries about such people that are
  --    not tied to a report.
  perform set_config('moderation.retention_purge', 'on', true);

  with expired as (
    select r.id
    from public.reports r
    where ((r.status in ('actioned', 'dismissed') and r.resolved_at < now() - p_decision_retention)
           or (r.kind = 'block' and r.status in ('open', 'in_review')
               and r.received_at < now() - p_decision_retention))
      and not exists (select 1 from public.suspensions s where s.peer_id = r.subject_peer_id)
  ),
  actions as (
    delete from public.moderation_actions a using expired e where a.report_id = e.id returning 1
  ),
  reports as (
    delete from public.reports r using expired e where r.id = e.id returning 1
  )
  select (select count(*) from actions), (select count(*) from reports) into v_actions, v_reports;

  with gone as (
    delete from public.moderation_actions a
      where a.report_id is null
        and a.subject_peer_id is not null
        and a.created_at < now() - p_decision_retention
        and not exists (select 1 from public.suspensions s where s.peer_id = a.subject_peer_id)
        and not exists (select 1 from public.reports r where r.subject_peer_id = a.subject_peer_id)
      returning 1
  )
  select v_actions + count(*) into v_actions from gone;

  perform set_config('moderation.retention_purge', 'off', true);

  -- One entry for the run, naming no one.
  if v_suspensions + v_reports + v_actions > 0 then
    insert into public.moderation_actions (report_id, subject_peer_id, actor, action, detail)
    values (null, null, null, 'purge', jsonb_build_object(
      'decision_retention', p_decision_retention::text,
      'suspensions', v_suspensions, 'reports', v_reports, 'audit_entries', v_actions));
  end if;

  delete from public.rate_limits where created_at < now() - interval '24 hours';
  return v_count;
end
$$;

revoke all on function moderation_private.purge_expired(interval, interval) from public, anon, authenticated, service_role;
