-- ============================================================================
-- "Onboarding hints" — the Discover slide peek and the location shine
--
-- Additive only: one app_settings row and three new functions. Nothing is
-- dropped or rewritten, and no existing behaviour changes unless an admin
-- turns the switch off.
--
-- The hints themselves live in the browser (they are per-device teaching
-- nudges, not member data). This migration only provides the site-wide
-- on/off switch an admin can flip:
--   * onboarding_hint_settings()          — read by the member's browser
--   * admin_onboarding_hint_settings()    — read by the admin console
--   * admin_set_onboarding_hints(boolean) — write
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 0. Safety copy of the settings table
-- ----------------------------------------------------------------------------
create schema if not exists backups;

do $$
begin
  if to_regclass('backups.app_settings_20261221') is null then
    execute 'create table backups.app_settings_20261221 as select * from public.app_settings';
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 1. The switch, on by default
-- ----------------------------------------------------------------------------
insert into public.app_settings (key, value)
values ('onboarding_hints', 'on')
on conflict (key) do nothing;

-- ----------------------------------------------------------------------------
-- 2. The member-facing read (no admin needed)
-- ----------------------------------------------------------------------------
create or replace function public.onboarding_hint_settings()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'enabled',
    coalesce(
      (
        select lower(btrim(value)) = 'on'
        from public.app_settings
        where key = 'onboarding_hints'
      ),
      true
    )
  );
$$;

revoke all on function public.onboarding_hint_settings() from public, anon;
grant execute on function public.onboarding_hint_settings() to authenticated;

-- ----------------------------------------------------------------------------
-- 3. Admin read and save
-- ----------------------------------------------------------------------------
create or replace function public.admin_onboarding_hint_settings()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_value text;
begin
  perform public.assert_admin();

  select lower(btrim(coalesce(value, 'on'))) into v_value
  from public.app_settings where key = 'onboarding_hints';

  return jsonb_build_object('enabled', coalesce(v_value, 'on') = 'on');
end;
$$;

revoke all on function public.admin_onboarding_hint_settings() from public, anon;
grant execute on function public.admin_onboarding_hint_settings() to authenticated;

create or replace function public.admin_set_onboarding_hints(p_enabled boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.assert_admin();

  insert into public.app_settings (key, value, updated_at, updated_by)
  values (
    'onboarding_hints',
    case when coalesce(p_enabled, true) then 'on' else 'off' end,
    now(),
    auth.uid()::text
  )
  on conflict (key) do update
    set value = excluded.value,
        updated_at = now(),
        updated_by = excluded.updated_by;

  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.admin_set_onboarding_hints(boolean) from public, anon;
grant execute on function public.admin_set_onboarding_hints(boolean) to authenticated;
