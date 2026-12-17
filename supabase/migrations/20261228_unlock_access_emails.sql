-- Unlock access emails
-- 1. Admin knob (default ON).
insert into public.app_settings (key, value)
values ('unlock_email_alerts', 'true')
on conflict (key) do nothing;

-- 2. Per-account flag so the "account unlocked" email is sent only once.
alter table public.profiles
  add column if not exists access_granted_email_sent boolean not null default false;

-- 3. Make admin_unlock_all_unpaid return the ids that were just unlocked.
create or replace function public.admin_unlock_all_unpaid()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ids uuid[] := '{}';
begin
  perform public.assert_admin();

  with unlocked as (
    update public.profiles
    set account_status = 'free'
    where account_status = 'awaiting_payment'
    returning id
  )
  select coalesce(array_agg(id), '{}') into v_ids from unlocked;

  return jsonb_build_object(
    'ok', true,
    'unlocked', coalesce(array_length(v_ids, 1), 0),
    'profile_ids', to_jsonb(v_ids)
  );
end;
$$;

revoke all on function public.admin_unlock_all_unpaid() from public, anon;
grant execute on function public.admin_unlock_all_unpaid() to authenticated;

-- 4. Admin knob setter.
create or replace function public.admin_set_unlock_email_alerts(p_enabled boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.assert_admin();

  insert into public.app_settings (key, value, updated_at, updated_by)
  values (
    'unlock_email_alerts',
    case when p_enabled then 'true' else 'false' end,
    now(),
    coalesce(auth.jwt() ->> 'email', 'admin')
  )
  on conflict (key) do update
  set value = excluded.value,
      updated_at = now(),
      updated_by = excluded.updated_by;

  return jsonb_build_object('ok', true, 'value', case when p_enabled then 'true' else 'false' end);
end;
$$;

revoke all on function public.admin_set_unlock_email_alerts(boolean) from public, anon;
grant execute on function public.admin_set_unlock_email_alerts(boolean) to authenticated;

notify pgrst, 'reload schema';
