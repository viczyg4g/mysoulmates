-- ============================================================================
-- Editable free-connection counts, by gender
--
-- Additive only. Nothing is dropped, no existing row is rewritten, and all
-- three settings ship at 3 — exactly today's hardcoded gift — so behaviour is
-- unchanged until an admin edits the numbers.
--
-- What changes, in one place:
--   * app_settings gains `free_connections_men`, `free_connections_women` and
--     `free_connections_default`, each '3'. A value of 'unlimited' is allowed.
--   * `free_connection_amount_for(gender)` resolves the setting for a gender
--     (woman/female -> women, man/male -> men, anything else -> default) and
--     returns the integer amount, or 2147483647 for unlimited (the same value a
--     null plan match_limit produces in `member_allowance`, so the existing
--     allowance / member_can_open arithmetic needs no change).
--   * `grant_free_connections()` (AFTER INSERT on profiles) now writes the
--     resolved amount into `connection_grants` instead of the literal 3, and
--     stamps it on the account (`profiles.free_connections_granted`,
--     `profiles.free_connections_unlimited`). It is the SAME row that already
--     backs the free balance, so there is still one free-connection system.
--   * Existing members keep their earlier grant: the trigger only runs on
--     INSERT, and the stamp columns stay null/false on every older account.
--   * New admin RPCs: admin_free_connection_settings (read) and
--     admin_set_free_connections (save all three, validated).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 0. Safety copies of the tables this migration writes to
-- ----------------------------------------------------------------------------
create schema if not exists backups;

do $$
begin
  if to_regclass('backups.app_settings_20261219') is null then
    execute 'create table backups.app_settings_20261219 as select * from public.app_settings';
  end if;
  if to_regclass('backups.profiles_20261219') is null then
    execute 'create table backups.profiles_20261219 as select * from public.profiles';
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 1. The three settings, at today's value
-- ----------------------------------------------------------------------------
insert into public.app_settings (key, value)
values ('free_connections_men', '3')
on conflict (key) do nothing;

insert into public.app_settings (key, value)
values ('free_connections_women', '3')
on conflict (key) do nothing;

insert into public.app_settings (key, value)
values ('free_connections_default', '3')
on conflict (key) do nothing;

-- ----------------------------------------------------------------------------
-- 2. The stamp columns on profiles (new accounts only)
-- ----------------------------------------------------------------------------
alter table public.profiles
  add column if not exists free_connections_granted integer;
alter table public.profiles
  add column if not exists free_connections_unlimited boolean not null default false;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'profiles_free_connections_granted_check'
  ) then
    alter table public.profiles
      add constraint profiles_free_connections_granted_check
      check (free_connections_granted is null or free_connections_granted >= 0);
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 3. Resolve the amount for one gender
--    2147483647 is "unlimited": the same sentinel `member_allowance` already
--    returns for a plan whose match_limit is null, so member_can_open, the
--    feed `unlocked` flags and use_connection all treat it as never running out.
-- ----------------------------------------------------------------------------
create or replace function public.free_connection_amount_for(p_gender text)
returns integer
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_key text;
  v_value text;
begin
  v_key := case
    when lower(coalesce(p_gender, '')) in ('woman', 'women', 'female', 'f')
      then 'free_connections_women'
    when lower(coalesce(p_gender, '')) in ('man', 'men', 'male', 'm')
      then 'free_connections_men'
    else 'free_connections_default'
  end;

  select nullif(btrim(value), '') into v_value
  from public.app_settings where key = v_key;

  -- A missing/blank gender setting follows the default, then the old 3.
  if v_value is null then
    select nullif(btrim(value), '') into v_value
    from public.app_settings where key = 'free_connections_default';
  end if;

  if lower(coalesce(v_value, '')) = 'unlimited' then
    return 2147483647;
  end if;

  if coalesce(v_value, '') ~ '^[0-9]{1,7}$' then
    return least(greatest(v_value::integer, 0), 1000000);
  end if;

  return 3;
end;
$$;

revoke all on function public.free_connection_amount_for(text) from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 4. The grant: one row in connection_grants (unchanged table, unchanged
--    source), amount resolved from the settings, stamped on the account.
--    An insert that finds an existing grant row never re-stamps.
-- ----------------------------------------------------------------------------
create or replace function public.grant_free_connections()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_amount integer;
  v_unlimited boolean;
  v_grant_id uuid;
begin
  if new.user_id is null then
    return new;
  end if;

  v_amount := public.free_connection_amount_for(new.gender);
  v_unlimited := v_amount >= 2147483647;

  insert into public.connection_grants (user_id, amount, source)
  values (new.user_id, v_amount, 'free_signup')
  on conflict (user_id, source) do nothing
  returning id into v_grant_id;

  -- Only a brand-new grant is stamped. Re-creating a profile for an account
  -- that already received its free connections leaves the old amount alone.
  if v_grant_id is not null then
    update public.profiles p
    set free_connections_granted = case when v_unlimited then null else v_amount end,
        free_connections_unlimited = v_unlimited
    where p.id = new.id;
  end if;

  return new;
end;
$$;

drop trigger if exists profiles_grant_free_connections on public.profiles;
create trigger profiles_grant_free_connections
  after insert on public.profiles
  for each row execute function public.grant_free_connections();

-- ----------------------------------------------------------------------------
-- 5. Admin RPCs
-- ----------------------------------------------------------------------------
create or replace function public.admin_free_connection_settings()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_men text;
  v_women text;
  v_default text;
begin
  perform public.assert_admin();

  select nullif(btrim(value), '') into v_men
  from public.app_settings where key = 'free_connections_men';
  select nullif(btrim(value), '') into v_women
  from public.app_settings where key = 'free_connections_women';
  select nullif(btrim(value), '') into v_default
  from public.app_settings where key = 'free_connections_default';

  return jsonb_build_object(
    'men', coalesce(v_men, '3'),
    'women', coalesce(v_women, '3'),
    'default', coalesce(v_default, '3')
  );
end;
$$;

revoke all on function public.admin_free_connection_settings() from public, anon;
grant execute on function public.admin_free_connection_settings() to authenticated;

create or replace function public.admin_set_free_connections(
  p_men text,
  p_women text,
  p_default text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_men text := lower(btrim(coalesce(p_men, '')));
  v_women text := lower(btrim(coalesce(p_women, '')));
  v_default text := lower(btrim(coalesce(p_default, '')));
  v_actor text := coalesce(auth.jwt() ->> 'email', 'admin');
begin
  perform public.assert_admin();

  if v_men <> 'unlimited' and v_men !~ '^[0-9]{1,7}$' then
    return jsonb_build_object('ok', false, 'error', 'invalid_men');
  end if;
  if v_women <> 'unlimited' and v_women !~ '^[0-9]{1,7}$' then
    return jsonb_build_object('ok', false, 'error', 'invalid_women');
  end if;
  if v_default <> 'unlimited' and v_default !~ '^[0-9]{1,7}$' then
    return jsonb_build_object('ok', false, 'error', 'invalid_default');
  end if;

  insert into public.app_settings (key, value, updated_at, updated_by)
  values ('free_connections_men', v_men, now(), v_actor)
  on conflict (key) do update
  set value = excluded.value,
      updated_at = now(),
      updated_by = excluded.updated_by;

  insert into public.app_settings (key, value, updated_at, updated_by)
  values ('free_connections_women', v_women, now(), v_actor)
  on conflict (key) do update
  set value = excluded.value,
      updated_at = now(),
      updated_by = excluded.updated_by;

  insert into public.app_settings (key, value, updated_at, updated_by)
  values ('free_connections_default', v_default, now(), v_actor)
  on conflict (key) do update
  set value = excluded.value,
      updated_at = now(),
      updated_by = excluded.updated_by;

  return jsonb_build_object(
    'ok', true,
    'men', v_men,
    'women', v_women,
    'default', v_default,
    'amounts', jsonb_build_object(
      'man', public.free_connection_amount_for('man'),
      'woman', public.free_connection_amount_for('woman'),
      'other', public.free_connection_amount_for(null)
    )
  );
end;
$$;

revoke all on function public.admin_set_free_connections(text, text, text) from public, anon;
grant execute on function public.admin_set_free_connections(text, text, text) to authenticated;
