-- Scheduled jobs: the hourly SLA alert call and the daily retention purge.
--
-- The alert job calls the moderation-alerts Edge Function over HTTP (pg_net).
-- It needs two Vault secrets that cannot live in a migration, so it does
-- nothing until the owner runs, once, in the SQL editor:
--
--   select vault.create_secret('https://<project-ref>.supabase.co/functions/v1/moderation-alerts',
--                              'moderation_alerts_url');
--   select vault.create_secret('<same value as the MODERATION_CRON_SECRET function secret>',
--                              'moderation_cron_secret');
--
-- See docs/moderation/BACKEND.md, "Schedule the SLA alerts".

create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

create function moderation_private.call_alerts_function() returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  v_url text;
  v_secret text;
begin
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'moderation_alerts_url';
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'moderation_cron_secret';
  if v_url is null or v_secret is null then
    raise notice 'moderation alerts not configured: add the Vault secrets moderation_alerts_url and moderation_cron_secret';
    return null;
  end if;
  return net.http_post(
    url := v_url,
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-moderation-cron-secret', v_secret),
    timeout_milliseconds := 20000
  );
end
$$;

revoke all on function moderation_private.call_alerts_function() from public, anon, authenticated, service_role;

-- cron.schedule() with a job name replaces an existing job of that name, so
-- re-running this migration is harmless.
select cron.schedule('moderation-sla-alerts', '5 * * * *', 'select moderation_private.call_alerts_function()');
select cron.schedule('moderation-retention', '15 3 * * *', 'select moderation_private.purge_expired()');
