-- ============================================================================
-- Web Push delivery + automatic interest expiry
--
-- 1. `pg_net` lets the database call the `send-push` Edge Function on every
--    new notification, so a phone gets a pop-up even with the site closed.
--    The webhook secret lives in Supabase Vault, never in this file.
-- 2. `pg_cron` expires pending interests 14 days after they were sent, so a
--    stale request never sits in a member's panel.
--
-- Additive only. If an extension is unavailable the rest of the app keeps
-- working: the bell still updates over Realtime.
-- ============================================================================

create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron;

-- One shared secret for the database -> Edge Function call. Created once; the
-- function's WEBHOOK_SECRET is set from this value out of band.
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'push_webhook_secret') then
    perform vault.create_secret(
      encode(gen_random_bytes(32), 'hex'),
      'push_webhook_secret',
      'Shared secret for the notifications -> send-push webhook'
    );
  end if;
end $$;

create or replace function public.notifications_send_push()
returns trigger
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_secret text;
begin
  select decrypted_secret into v_secret
  from vault.decrypted_secrets
  where name = 'push_webhook_secret'
  limit 1;

  if v_secret is null then
    return new;
  end if;

  perform net.http_post(
    url := 'https://apaibfzvbfkvguddbgcn.supabase.co/functions/v1/send-push',
    body := jsonb_build_object(
      'type', 'INSERT',
      'table', 'notifications',
      'schema', 'public',
      'record', to_jsonb(new)
    ),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-webhook-secret', v_secret
    ),
    timeout_milliseconds := 5000
  );

  return new;
end;
$$;

drop trigger if exists notifications_push_webhook on public.notifications;
create trigger notifications_push_webhook
  after insert on public.notifications
  for each row execute function public.notifications_send_push();

-- Expiry sweep: pending interests older than 14 days become 'expired'.
do $$
begin
  perform cron.unschedule('expire-interests')
  where exists (select 1 from cron.job where jobname = 'expire-interests');
exception when others then
  null;
end $$;

select cron.schedule(
  'expire-interests',
  '*/15 * * * *',
  $$update public.interests set status = 'expired' where status = 'pending' and expires_at < now()$$
);
