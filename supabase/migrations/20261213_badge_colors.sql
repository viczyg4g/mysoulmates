-- ============================================================================
-- Badge colours per plan + global badge label
--
-- Additive only. plans are copied into backups first. No row is deleted.
-- The badge decision stays in badge_status(); colours come from plan data so
-- any paid plan added later gets its own colour row automatically.
-- ============================================================================

create schema if not exists backups;

do $$
begin
  if to_regclass('backups.plans_20261213') is null then
    execute 'create table backups.plans_20261213 as select * from public.plans';
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 1. Per-plan badge fields (new paid plans get Blue by default)
-- ----------------------------------------------------------------------------
alter table public.plans
  add column if not exists badge_color text not null default '#3B82F6',
  add column if not exists badge_check_color text not null default '#FFFFFF',
  add column if not exists badge_name text not null default 'Blue badge';

-- Seed the plans that exist today. This is data, not badge logic: the badge
-- still comes only from price > 0 and the member's own subscription dates.
update public.plans
  set badge_color = '#3B82F6',
      badge_check_color = '#FFFFFF',
      badge_name = 'Blue badge'
  where slug = 'test-plan' or name = 'Sharp plan';

update public.plans
  set badge_color = '#0E9F6E',
      badge_check_color = '#FFFFFF',
      badge_name = 'Emerald badge'
  where slug = 'starter-flame' or name = 'Starter Flame';

update public.plans
  set badge_color = '#8B5CF6',
      badge_check_color = '#FFFFFF',
      badge_name = 'Purple badge'
  where slug = 'passion-plus' or name = 'Passion Plus';

update public.plans
  set badge_color = 'linear-gradient(145deg, #FFE08A 0%, #F5B544 55%, #C98A1B 100%)',
      badge_check_color = '#2A1A06',
      badge_name = 'Gold badge'
  where slug = 'eternal-bond' or name = 'Eternal Bond';

-- Global label for the nav item and screen titles.
insert into public.app_settings (key, value)
values ('badge_label', 'Verified')
on conflict (key) do nothing;

-- ----------------------------------------------------------------------------
-- 2. The badge decision, now carrying the plan's colour and badge name
-- ----------------------------------------------------------------------------
create or replace function public.badge_status(p_user_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_caller uuid := auth.uid();
  v_target uuid := coalesce(p_user_id, auth.uid());
  v_profile public.profiles;
  v_self boolean := false;
  v_hidden boolean := false;
  v_ends_overridden boolean := false;
  v_override_ends timestamptz;
  v_started timestamptz;
  v_ends timestamptz;
  v_plan_id uuid;
  v_plan text;
  v_badge_name text;
  v_badge_color text;
  v_badge_check text;
  v_total integer;
  v_days integer;
begin
  if v_target is null then
    return jsonb_build_object(
      'has_badge', false,
      'plan_id', null,
      'plan_name', null,
      'badge_name', null,
      'badge_color', null,
      'badge_check_color', null,
      'starts_at', null,
      'ends_at', null,
      'days_left', null,
      'total_days', null,
      'hidden_by_admin', false,
      'has_paid_plan', false
    );
  end if;

  v_self := v_caller is not null and v_caller = v_target;

  select * into v_profile from public.profiles where user_id = v_target limit 1;

  select o.hidden, o.ends_at_overridden, o.plan_ends_at
  into v_hidden, v_ends_overridden, v_override_ends
  from public.member_badge_overrides o
  where o.user_id = v_target;

  v_hidden := coalesce(v_hidden, false);
  v_ends_overridden := coalesce(v_ends_overridden, false);

  select c.started_at, c.ends_at, c.plan_id, c.plan_name, c.badge_name,
         c.badge_color, c.badge_check_color, c.duration_days
  into v_started, v_ends, v_plan_id, v_plan, v_badge_name,
       v_badge_color, v_badge_check, v_total
  from (
    select
      pay.paid_at as started_at,
      case
        when v_ends_overridden then v_override_ends
        when pl.duration_days is null then null
        else pay.paid_at + make_interval(days => pl.duration_days)
      end as ends_at,
      pl.id as plan_id,
      pl.name as plan_name,
      pl.badge_name,
      pl.badge_color,
      pl.badge_check_color,
      pl.duration_days
    from public.payments pay
    join public.plans pl on pl.id = pay.plan_id
    where pay.status = 'paid'
      and pay.paid_at is not null
      and coalesce(pl.is_paid, pl.price_ngn > 0)
      and (
        (v_profile.payment_id is not null and pay.id = v_profile.payment_id)
        or (v_profile.lead_id is not null and pay.lead_id = v_profile.lead_id)
        or (
          v_self
          and exists (
            select 1
            from public.leads l
            where l.id = pay.lead_id
              and lower(l.email) = lower(nullif(auth.jwt() ->> 'email', ''))
          )
        )
      )

    union all

    select
      mm.granted_at,
      case when v_ends_overridden then v_override_ends else mm.expires_at end,
      pl.id,
      pl.name,
      pl.badge_name,
      pl.badge_color,
      pl.badge_check_color,
      pl.duration_days
    from public.manual_memberships mm
    join public.profiles p on p.id = mm.profile_id
    join public.plans pl on pl.id = mm.plan_id
    where p.user_id = v_target
      and mm.revoked_at is null
      and coalesce(pl.is_paid, pl.price_ngn > 0)
  ) c
  where (c.ends_at is null or c.ends_at > now())
    and not v_hidden
  order by c.ends_at desc nulls first, c.started_at desc nulls last
  limit 1;

  if v_plan is not null and v_ends is not null then
    v_days := greatest(ceiling(extract(epoch from (v_ends - now())) / 86400.0)::integer, 0);
  else
    v_days := null;
  end if;

  return jsonb_build_object(
    'has_badge', v_plan is not null,
    'plan_id', v_plan_id,
    'plan_name', v_plan,
    'badge_name', v_badge_name,
    'badge_color', v_badge_color,
    'badge_check_color', v_badge_check,
    'starts_at', v_started,
    'ends_at', v_ends,
    'days_left', case when v_plan is not null then v_days else null end,
    'total_days', case when v_plan is not null then v_total else null end,
    'hidden_by_admin', v_hidden,
    'has_paid_plan', v_plan is not null
  );
end;
$$;

revoke all on function public.badge_status(uuid) from public, anon;
grant execute on function public.badge_status(uuid) to authenticated;

-- Badge colours for a page of profiles, in one round trip. Used by Discover,
-- Likes/Interests and the full profile without changing those big RPCs.
create or replace function public.member_badge_colors(p_profile_ids uuid[])
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_result jsonb;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  select coalesce(jsonb_agg(entry.row), '[]'::jsonb)
  into v_result
  from (
    select jsonb_build_object(
      'profile_id', p.id,
      'has_badge', coalesce((b.s ->> 'has_badge')::boolean, false),
      'plan_name', b.s ->> 'plan_name',
      'badge_name', b.s ->> 'badge_name',
      'badge_color', b.s ->> 'badge_color',
      'badge_check_color', b.s ->> 'badge_check_color'
    ) as row
    from public.profiles p
    cross join lateral (select public.badge_status(p.user_id) as s) b
    where p.user_id is not null
      and p.id = any (coalesce(p_profile_ids, array[]::uuid[]))
  ) entry;

  return v_result;
end;
$$;

revoke all on function public.member_badge_colors(uuid[]) from public, anon;
grant execute on function public.member_badge_colors(uuid[]) to authenticated;

-- ----------------------------------------------------------------------------
-- 3. Global BADGE_LABEL (nav item and screen titles)
-- ----------------------------------------------------------------------------
create or replace function public.badge_label()
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce((select value from public.app_settings where key = 'badge_label'), 'Verified')
$$;

revoke all on function public.badge_label() from public, anon;
grant execute on function public.badge_label() to authenticated;

create or replace function public.admin_set_badge_label(p_label text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_label text := nullif(trim(coalesce(p_label, '')), '');
begin
  if not public.is_admin() then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  if v_label is null or char_length(v_label) > 30 then
    return jsonb_build_object('ok', false, 'error', 'invalid_label');
  end if;

  insert into public.app_settings (key, value, updated_at, updated_by)
  values ('badge_label', v_label, now(), auth.jwt() ->> 'email')
  on conflict (key) do update
    set value = excluded.value,
        updated_at = now(),
        updated_by = excluded.updated_by;

  return jsonb_build_object('ok', true, 'badge_label', v_label);
end;
$$;

revoke all on function public.admin_set_badge_label(text) from public, anon;
grant execute on function public.admin_set_badge_label(text) to authenticated;

-- ----------------------------------------------------------------------------
-- 4. Admin: edit one plan's badge colour/name
-- ----------------------------------------------------------------------------
create or replace function public.admin_set_plan_badge(
  p_plan_id uuid,
  p_badge_name text,
  p_badge_color text,
  p_badge_check_color text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_name text := nullif(trim(coalesce(p_badge_name, '')), '');
  v_color text := nullif(trim(coalesce(p_badge_color, '')), '');
  v_check text := nullif(trim(coalesce(p_badge_check_color, '')), '');
begin
  if not public.is_admin() then
    raise exception 'not_authorized' using errcode = '42501';
  end if;

  if p_plan_id is null then
    return jsonb_build_object('ok', false, 'error', 'missing_plan');
  end if;
  if v_name is null or char_length(v_name) > 40 then
    return jsonb_build_object('ok', false, 'error', 'invalid_name');
  end if;
  if v_color is null or char_length(v_color) > 200
     or not (v_color ~* '^#[0-9a-f]{6}$' or v_color ~* '^linear-gradient\(') then
    return jsonb_build_object('ok', false, 'error', 'invalid_color');
  end if;
  if v_check is null or v_check !~* '^#[0-9a-f]{6}$' then
    return jsonb_build_object('ok', false, 'error', 'invalid_check_color');
  end if;

  update public.plans
     set badge_name = v_name,
         badge_color = v_color,
         badge_check_color = v_check
   where id = p_plan_id;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'plan_not_found');
  end if;

  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.admin_set_plan_badge(uuid, text, text, text) from public, anon;
grant execute on function public.admin_set_plan_badge(uuid, text, text, text) to authenticated;

-- ----------------------------------------------------------------------------
-- 5. Admin overview carries the colour too
-- ----------------------------------------------------------------------------
create or replace function public.admin_badge_overview(p_profile_ids uuid[] default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_admin() then
    raise exception 'not_authorized' using errcode = '42501';
  end if;

  return coalesce((
    select jsonb_agg(entry.row order by entry.full_name)
    from (
      select
        p.full_name,
        jsonb_build_object(
          'profile_id', p.id,
          'user_id', p.user_id,
          'full_name', p.full_name,
          'has_badge', coalesce((b.s ->> 'has_badge')::boolean, false),
          'plan_name', b.s ->> 'plan_name',
          'badge_name', b.s ->> 'badge_name',
          'badge_color', b.s ->> 'badge_color',
          'badge_check_color', b.s ->> 'badge_check_color',
          'ends_at', b.s ->> 'ends_at',
          'days_left', (b.s ->> 'days_left')::integer,
          'total_days', (b.s ->> 'total_days')::integer,
          'hidden_by_admin', coalesce((b.s ->> 'hidden_by_admin')::boolean, false),
          'has_paid_plan', coalesce((b.s ->> 'has_paid_plan')::boolean, false)
        ) as row
      from public.profiles p
      cross join lateral (select public.badge_status(p.user_id) as s) b
      where p.user_id is not null
        and (p_profile_ids is null or p.id = any (p_profile_ids))
    ) entry
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.admin_badge_overview(uuid[]) from public, anon;
grant execute on function public.admin_badge_overview(uuid[]) to authenticated;

-- ----------------------------------------------------------------------------
-- 6. Discover ordering: Boosted first, then badge by plan price, then rest
--    Eligibility rules stay in mate_feed(); this only re-sorts its cards.
-- ----------------------------------------------------------------------------
create or replace function public.mate_feed_ranked(
  p_state text default null,
  p_limit integer default 200,
  p_verified_only boolean default false
)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with base as (
    select value as card, ordinality
    from jsonb_array_elements(public.mate_feed(p_state, p_limit, p_verified_only)) with ordinality
  )
  select coalesce(
    jsonb_agg(card order by boosted desc, badge_rank desc nulls last, ordinality),
    '[]'::jsonb
  )
  from (
    select
      card,
      ordinality,
      coalesce((card ->> 'boosted')::boolean, false) as boosted,
      coalesce((
        select pl.price_ngn
        from public.profiles p
        cross join lateral (select public.badge_status(p.user_id) as s) b
        join public.plans pl on pl.id = (b.s ->> 'plan_id')::uuid
        where p.id = (card ->> 'id')::uuid
      ), 0) as badge_rank
    from base
  ) sorted;
$$;

revoke all on function public.mate_feed_ranked(text, integer, boolean) from public, anon;
grant execute on function public.mate_feed_ranked(text, integer, boolean) to authenticated;

-- ----------------------------------------------------------------------------
-- 7. Notifications use each plan's badge name
-- ----------------------------------------------------------------------------
create or replace function public.badge_notify_paid_plan()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid;
  v_badge text;
  v_plan text;
  v_days integer;
  v_body text;
begin
  if new.status <> 'paid' or (tg_op = 'UPDATE' and old.status = 'paid') then
    return new;
  end if;

  select p.user_id, pl.badge_name, pl.name, pl.duration_days
  into v_user, v_badge, v_plan, v_days
  from public.profiles p
  join public.plans pl on pl.id = new.plan_id
  where (p.lead_id = new.lead_id or p.payment_id = new.id)
    and p.user_id is not null
  limit 1;

  if v_user is null then
    return new;
  end if;

  v_badge := coalesce(v_badge, public.badge_name());

  v_body := case
    when v_days is null then 'Your ' || v_badge || ' is now active with your ' || coalesce(v_plan, 'paid') || ' plan.'
    else 'Your ' || v_badge || ' is now active for ' || v_days || ' days'
  end;

  perform public.notify_user(
    v_user,
    'badge_active',
    'Your ' || v_badge || ' is now active',
    v_body,
    null,
    null,
    '/me'
  );

  return new;
end;
$$;

drop trigger if exists payments_badge_notice on public.payments;
create trigger payments_badge_notice
  after insert or update of status on public.payments
  for each row execute function public.badge_notify_paid_plan();
