-- AirLink moderation backend: reports, suspensions, the append-only audit log,
-- row-level security and the moderator RPCs. See docs/moderation/BACKEND.md.
--
-- Access model:
--   anon           nothing at all (the app and website go through Edge Functions)
--   authenticated  SELECT on reports/suspensions/actions, and only if listed in
--                  moderators (RLS). Every write is a SECURITY DEFINER RPC that
--                  checks is_moderator() and writes the audit row in the same
--                  transaction. Evidence text is readable only through
--                  get_report_evidence(), which logs the view.
--   service_role   used by the Edge Functions only (submit_report, the signed
--                  list, SLA alerts).

create schema if not exists moderation_private;
revoke all on schema moderation_private from public;

-- ---------------------------------------------------------------- types

create type public.report_kind as enum ('report', 'block', 'web');
create type public.report_status as enum ('open', 'in_review', 'actioned', 'dismissed');
create type public.suspension_status as enum ('suspended', 'banned');
create type public.moderation_action_kind as enum (
  'view_evidence', 'note', 'set_status', 'dismiss', 'action_taken', 'suspend', 'ban', 'lift', 'purge'
);

-- timestamptz + interval is only STABLE in general (days/months depend on the
-- time zone); a fixed number of hours is not, so this wrapper is honestly
-- IMMUTABLE and can back a generated column.
create function public.plus_24h(ts timestamptz) returns timestamptz
language sql immutable parallel safe set search_path = ''
as $$ select ts + interval '24 hours' $$;

-- --------------------------------------------------------------- tables

create table public.reports (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique
    check (reference ~ '^AL-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$'),
  kind public.report_kind not null,
  category text not null
    check (category in ('harassment', 'hate', 'inappropriate', 'threat', 'spam', 'other', 'blocked')),
  description text check (char_length(description) <= 2000),
  subject_peer_id text check (subject_peer_id ~ '^[0-9A-HJKMNP-TV-Z]{16}$'),
  subject_display_name text check (char_length(subject_display_name) <= 64),
  subject_description text check (char_length(subject_description) <= 500),
  reporter_peer_id text check (reporter_peer_id ~ '^[0-9A-HJKMNP-TV-Z]{16}$'),
  content_kind text check (content_kind in ('message', 'name', 'game', 'profile', 'none')),
  content_text text check (char_length(content_text) <= 2000),
  content_sent_at timestamptz,
  contact_email text check (char_length(contact_email) <= 254),
  app_version text check (char_length(app_version) <= 32),
  app_build text check (char_length(app_build) <= 16),
  platform text check (char_length(platform) <= 16),
  created_at timestamptz,
  received_at timestamptz not null default now(),
  due_at timestamptz generated always as (public.plus_24h(received_at)) stored,
  status public.report_status not null default 'open',
  resolved_at timestamptz,
  resolution text check (char_length(resolution) <= 2000),
  alerts_sent integer not null default 0 check (alerts_sent between 0 and 3),
  -- Signed reports always name a reporter and a subject; web reports never name a reporter.
  check ((kind = 'web') = (reporter_peer_id is null)),
  check (kind = 'web' or subject_peer_id is not null)
);
comment on column public.reports.alerts_sent is
  '0 none, 1 "due in 12h" sent, 2 "due in 4h" sent, 3 "overdue" sent';
create index reports_open_due_idx on public.reports (due_at) where status in ('open', 'in_review');
create index reports_subject_idx on public.reports (subject_peer_id);
create index reports_reporter_idx on public.reports (reporter_peer_id, received_at);

create table public.suspensions (
  peer_id text primary key check (peer_id ~ '^[0-9A-HJKMNP-TV-Z]{16}$'),
  status public.suspension_status not null,
  reason text not null check (char_length(reason) between 1 and 1000),
  until timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  lifted_at timestamptz,
  lifted_by uuid,
  check (status = 'suspended' or until is null)
);

create table public.moderation_actions (
  id bigint generated always as identity primary key,
  report_id uuid references public.reports (id),
  subject_peer_id text,
  actor uuid, -- null for the system (retention purge)
  action public.moderation_action_kind not null,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index moderation_actions_report_idx on public.moderation_actions (report_id);
create index moderation_actions_subject_idx on public.moderation_actions (subject_peer_id);

create table public.moderators (
  user_id uuid primary key references auth.users (id) on delete cascade,
  added_at timestamptz not null default now()
);

-- Web-form rate limiting only: a salted hash of the client address, kept 24h.
create table public.rate_limits (
  id bigint generated always as identity primary key,
  key text not null,
  created_at timestamptz not null default now()
);
create index rate_limits_key_idx on public.rate_limits (key, created_at);

-- ------------------------------------------------------ append-only audit

create function moderation_private.reject_audit_change() returns trigger
language plpgsql set search_path = ''
as $$
begin
  raise exception 'moderation_actions is append-only' using errcode = '42501';
end
$$;

create trigger moderation_actions_no_update_delete
  before update or delete on public.moderation_actions
  for each row execute function moderation_private.reject_audit_change();
create trigger moderation_actions_no_truncate
  before truncate on public.moderation_actions
  for each statement execute function moderation_private.reject_audit_change();

-- --------------------------------------------------- row-level security

alter table public.reports enable row level security;
alter table public.suspensions enable row level security;
alter table public.moderation_actions enable row level security;
alter table public.moderators enable row level security;
alter table public.rate_limits enable row level security;

revoke all on public.reports, public.suspensions, public.moderation_actions, public.moderators,
  public.rate_limits from public, anon, authenticated;
revoke update, delete, truncate on public.moderation_actions from service_role;

create function public.is_moderator() returns boolean
language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.moderators where user_id = (select auth.uid())) $$;

-- Evidence columns (description, content_text, contact_email, subject_description)
-- are deliberately not granted: they are read through get_report_evidence().
grant select (
  id, reference, kind, category, subject_peer_id, subject_display_name, reporter_peer_id, content_kind,
  content_sent_at, app_version, app_build, platform, created_at, received_at, due_at, status, resolved_at,
  resolution, alerts_sent
) on public.reports to authenticated;
grant select on public.suspensions, public.moderation_actions to authenticated;
grant select on public.moderators to authenticated;

create policy reports_moderators_read on public.reports
  for select to authenticated using ((select public.is_moderator()));
create policy suspensions_moderators_read on public.suspensions
  for select to authenticated using ((select public.is_moderator()));
create policy actions_moderators_read on public.moderation_actions
  for select to authenticated using ((select public.is_moderator()));
create policy moderators_read_self on public.moderators
  for select to authenticated using (user_id = (select auth.uid()));

-- ------------------------------------------------------ moderator RPCs

create function moderation_private.require_moderator() returns uuid
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null or not exists (select 1 from public.moderators where user_id = v_uid) then
    raise exception 'not a moderator' using errcode = '42501';
  end if;
  return v_uid;
end
$$;

create function public.report_queue()
returns table (
  id uuid, reference text, kind public.report_kind, category text, status public.report_status,
  subject_peer_id text, subject_display_name text, received_at timestamptz, due_at timestamptz,
  alerts_sent integer, subject_report_count bigint, subject_block_count bigint,
  subject_suspension public.suspension_status
)
language sql stable security invoker set search_path = ''
as $$
  select r.id, r.reference, r.kind, r.category, r.status, r.subject_peer_id, r.subject_display_name,
    r.received_at, r.due_at, r.alerts_sent,
    (select count(*) from public.reports x where x.subject_peer_id = r.subject_peer_id),
    (select count(*) from public.reports x where x.subject_peer_id = r.subject_peer_id and x.kind = 'block'),
    (select s.status from public.suspensions s
      where s.peer_id = r.subject_peer_id and s.lifted_at is null and (s.until is null or s.until > now()))
  from public.reports r
  where r.status in ('open', 'in_review')
  order by r.due_at, r.received_at
$$;

create function public.get_report_evidence(p_report_id uuid)
returns table (
  description text, content_kind text, content_text text, content_sent_at timestamptz,
  contact_email text, subject_description text
)
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := moderation_private.require_moderator();
begin
  insert into public.moderation_actions (report_id, subject_peer_id, actor, action)
  select r.id, r.subject_peer_id, v_actor, 'view_evidence' from public.reports r where r.id = p_report_id;
  if not found then
    raise exception 'report not found' using errcode = 'P0002';
  end if;
  return query
    select r.description, r.content_kind, r.content_text, r.content_sent_at, r.contact_email, r.subject_description
    from public.reports r where r.id = p_report_id;
end
$$;

create function public.set_report_status(
  p_report_id uuid, p_status public.report_status, p_resolution text default null
) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := moderation_private.require_moderator();
  v_resolved boolean := p_status in ('actioned', 'dismissed');
  v_old public.report_status;
  v_subject text;
begin
  if v_resolved and coalesce(btrim(p_resolution), '') = '' then
    raise exception 'a resolution is required to close a report' using errcode = '22023';
  end if;
  select status, subject_peer_id into v_old, v_subject from public.reports where id = p_report_id for update;
  if not found then
    raise exception 'report not found' using errcode = 'P0002';
  end if;
  update public.reports
    set status = p_status,
        resolution = case when v_resolved then p_resolution end,
        resolved_at = case when v_resolved then now() end
    where id = p_report_id;
  insert into public.moderation_actions (report_id, subject_peer_id, actor, action, detail)
  values (
    p_report_id, v_subject, v_actor,
    case p_status when 'dismissed' then 'dismiss' when 'actioned' then 'action_taken' else 'set_status' end
      ::public.moderation_action_kind,
    jsonb_build_object('from', v_old, 'to', p_status, 'resolution', p_resolution)
  );
end
$$;

create function public.suspend_peer(
  p_peer_id text, p_status public.suspension_status, p_reason text,
  p_until timestamptz default null, p_report_id uuid default null
) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := moderation_private.require_moderator();
begin
  if p_peer_id is null or p_peer_id !~ '^[0-9A-HJKMNP-TV-Z]{16}$' then
    raise exception 'invalid peer id' using errcode = '22023';
  end if;
  if coalesce(btrim(p_reason), '') = '' then
    raise exception 'a reason is required' using errcode = '22023';
  end if;
  if p_status = 'banned' and p_until is not null then
    raise exception 'a ban has no end date' using errcode = '22023';
  end if;
  if p_until is not null and p_until <= now() then
    raise exception 'the end date must be in the future' using errcode = '22023';
  end if;
  if p_report_id is not null and not exists (select 1 from public.reports where id = p_report_id) then
    raise exception 'report not found' using errcode = 'P0002';
  end if;
  insert into public.suspensions as s (peer_id, status, reason, until, created_by)
  values (p_peer_id, p_status, p_reason, p_until, v_actor)
  on conflict (peer_id) do update
    set status = excluded.status, reason = excluded.reason, until = excluded.until,
        created_at = now(), created_by = excluded.created_by, lifted_at = null, lifted_by = null;
  insert into public.moderation_actions (report_id, subject_peer_id, actor, action, detail)
  values (
    p_report_id, p_peer_id, v_actor,
    case p_status when 'banned' then 'ban' else 'suspend' end::public.moderation_action_kind,
    jsonb_build_object('reason', p_reason, 'until', p_until)
  );
end
$$;

create function public.lift_suspension(p_peer_id text, p_reason text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := moderation_private.require_moderator();
  v_old public.suspension_status;
begin
  if coalesce(btrim(p_reason), '') = '' then
    raise exception 'a reason is required' using errcode = '22023';
  end if;
  update public.suspensions set lifted_at = now(), lifted_by = v_actor
    where peer_id = p_peer_id and lifted_at is null
    returning status into v_old;
  if not found then
    raise exception 'no active suspension for this peer' using errcode = 'P0002';
  end if;
  insert into public.moderation_actions (subject_peer_id, actor, action, detail)
  values (p_peer_id, v_actor, 'lift', jsonb_build_object('reason', p_reason, 'was', v_old));
end
$$;

create function public.add_note(p_report_id uuid, p_note text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := moderation_private.require_moderator();
begin
  if coalesce(btrim(p_note), '') = '' or char_length(p_note) > 2000 then
    raise exception 'a note must be 1-2000 characters' using errcode = '22023';
  end if;
  insert into public.moderation_actions (report_id, subject_peer_id, actor, action, detail)
  select r.id, r.subject_peer_id, v_actor, 'note', jsonb_build_object('note', p_note)
  from public.reports r where r.id = p_report_id;
  if not found then
    raise exception 'report not found' using errcode = 'P0002';
  end if;
end
$$;

-- ------------------------------------------- service-role (Edge Functions)

-- Idempotent on reference and rate-limited, all in one transaction:
--   signed (app): 30 per reporter per rolling 24h, 200 per hour in total
--   web form:     5 per client-address hash per hour, 50 per hour in total
create function public.submit_report(p_report jsonb, p_rate_key text default null) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_kind public.report_kind := (p_report ->> 'kind')::public.report_kind;
  v_reporter text := p_report ->> 'reporter_peer_id';
  v_existing public.reports%rowtype;
  v_received timestamptz;
begin
  -- Serialise requests from one sender so concurrent requests cannot both pass the count.
  perform pg_advisory_xact_lock(hashtextextended('airlink-moderation:' || coalesce(v_reporter, p_rate_key, ''), 0));

  select * into v_existing from public.reports where reference = p_report ->> 'reference';
  if found then
    if v_existing.kind = v_kind and v_existing.reporter_peer_id is not distinct from v_reporter then
      return jsonb_build_object('result', 'duplicate', 'reference', v_existing.reference,
        'received_at', floor(extract(epoch from v_existing.received_at) * 1000)::bigint);
    end if;
    return jsonb_build_object('result', 'conflict');
  end if;

  if v_kind = 'web' then
    if p_rate_key is null then
      raise exception 'web reports need a rate-limit key' using errcode = '22023';
    end if;
    if (select count(*) from public.rate_limits
        where key = p_rate_key and created_at > now() - interval '1 hour') >= 5 then
      return jsonb_build_object('result', 'rate_limited');
    end if;
    -- A global ceiling too: the client address can be rotated by a determined
    -- sender, and every stored report costs an email.
    if (select count(*) from public.reports
        where kind = 'web' and received_at > now() - interval '1 hour') >= 50 then
      return jsonb_build_object('result', 'rate_limited');
    end if;
    insert into public.rate_limits (key) values (p_rate_key);
  elsif (select count(*) from public.reports
         where reporter_peer_id = v_reporter and received_at > now() - interval '24 hours') >= 30 then
    return jsonb_build_object('result', 'rate_limited');
  -- Identities are free to create, so also cap all signed reports together.
  elsif (select count(*) from public.reports
         where kind <> 'web' and received_at > now() - interval '1 hour') >= 200 then
    return jsonb_build_object('result', 'rate_limited');
  end if;

  insert into public.reports (
    reference, kind, category, description, reporter_peer_id, subject_peer_id, subject_display_name,
    subject_description, content_kind, content_text, content_sent_at, contact_email, app_version, app_build,
    platform, created_at
  ) values (
    p_report ->> 'reference', v_kind, p_report ->> 'category', p_report ->> 'description', v_reporter,
    p_report ->> 'subject_peer_id', p_report ->> 'subject_display_name', p_report ->> 'subject_description',
    p_report ->> 'content_kind', p_report ->> 'content_text',
    to_timestamp((p_report ->> 'content_sent_at')::bigint / 1000.0), p_report ->> 'contact_email',
    p_report ->> 'app_version', p_report ->> 'app_build', p_report ->> 'platform',
    to_timestamp((p_report ->> 'created_at')::bigint / 1000.0)
  )
  on conflict (reference) do nothing
  returning received_at into v_received;

  if v_received is null then
    return jsonb_build_object('result', 'conflict'); -- lost a race for the same reference
  end if;
  return jsonb_build_object('result', 'created', 'reference', p_report ->> 'reference',
    'received_at', floor(extract(epoch from v_received) * 1000)::bigint);
end
$$;

create function public.moderation_list_entries()
returns table (peer_id text, status public.suspension_status, until_ms bigint)
language sql stable security definer set search_path = ''
as $$
  select s.peer_id, s.status, floor(extract(epoch from s.until) * 1000)::bigint
  from public.suspensions s
  where s.lifted_at is null and (s.until is null or s.until > now())
  order by s.peer_id
$$;

-- Marks and returns every unresolved report that crossed an SLA threshold
-- since the last call: 12h (level 1), 20h (level 2), 24h (level 3). A report
-- that skipped levels (e.g. the job was down) gets only the highest one.
-- Blocks are informational and have no SLA.
create function public.claim_sla_alerts()
returns table (reference text, kind public.report_kind, category text, received_at_ms bigint, level integer)
language sql volatile security definer set search_path = ''
as $$
  with due as (
    select r.id,
      case
        when now() >= r.due_at then 3
        when now() >= r.received_at + interval '20 hours' then 2
        when now() >= r.received_at + interval '12 hours' then 1
        else 0
      end as level
    from public.reports r
    where r.status in ('open', 'in_review') and r.kind <> 'block' and r.alerts_sent < 3
  )
  update public.reports r set alerts_sent = due.level
  from due
  where r.id = due.id and due.level > r.alerts_sent
  returning r.reference, r.kind, r.category, floor(extract(epoch from r.received_at) * 1000)::bigint, due.level
$$;

-- --------------------------------------------------------------- retention

-- PROPOSED DEFAULT (owner to confirm): 180 days after a report is resolved,
-- its free text and contact details are erased. The row skeleton (reference,
-- category, peer ids, times, status, resolution) and the audit log remain.
create function moderation_private.purge_expired(p_retention interval default interval '180 days')
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_count integer;
begin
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

  delete from public.rate_limits where created_at < now() - interval '24 hours';
  return v_count;
end
$$;

-- ------------------------------------------------------------- privileges

revoke all on function public.is_moderator() from public, anon;
revoke all on function public.report_queue() from public, anon;
revoke all on function public.get_report_evidence(uuid) from public, anon;
revoke all on function public.set_report_status(uuid, public.report_status, text) from public, anon;
revoke all on function public.suspend_peer(text, public.suspension_status, text, timestamptz, uuid) from public, anon;
revoke all on function public.lift_suspension(text, text) from public, anon;
revoke all on function public.add_note(uuid, text) from public, anon;
grant execute on function public.is_moderator(), public.report_queue(), public.get_report_evidence(uuid),
  public.set_report_status(uuid, public.report_status, text),
  public.suspend_peer(text, public.suspension_status, text, timestamptz, uuid),
  public.lift_suspension(text, text), public.add_note(uuid, text)
  to authenticated;

revoke all on function public.submit_report(jsonb, text) from public, anon, authenticated;
revoke all on function public.moderation_list_entries() from public, anon, authenticated;
revoke all on function public.claim_sla_alerts() from public, anon, authenticated;
grant execute on function public.submit_report(jsonb, text), public.moderation_list_entries(),
  public.claim_sla_alerts() to service_role;

revoke all on all functions in schema moderation_private from public, anon, authenticated, service_role;
