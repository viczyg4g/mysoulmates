-- ============================================================================
-- Pay-before-access wall, dormant by default
--
-- Additive only. Nothing is dropped or rewritten for real members, no row is
-- deleted, and the master knob ships OFF: every account that exists today keeps
-- full free access, and a brand-new sign-up gets exactly what it gets today
-- until the owner switches `new_user_access_mode` to 'payment_required'.
--
-- What changes, in one place:
--   * profiles gains the wall flag `account_status`
--     (free / awaiting_payment / active / expired) plus plan_started_at,
--     plan_expires_at and plan_rank. The existing views member_membership and
--     member_allowance stay the read model for plan name, allowance and usage.
--   * a BEFORE INSERT trigger stamps the flag at registration time, reading the
--     knob, and never touches an account that already exists.
--   * the secure functions and both discovery RPCs refuse a walled account, so
--     the wall cannot be bypassed by calling the API directly.
--   * plans: Sharp is ₦3,000, Serious Seeker is added between Passion Plus
--     and Eternal Bond, and Eternal Bond gains a monthly slot limit.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 0. Safety copies of the tables this migration writes to
-- ----------------------------------------------------------------------------
create schema if not exists backups;

do $$
begin
  if to_regclass('backups.plans_20261215') is null then
    execute 'create table backups.plans_20261215 as select * from public.plans';
  end if;
  if to_regclass('backups.profiles_20261215') is null then
    execute 'create table backups.profiles_20261215 as select * from public.profiles';
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 1. The wall flag on profiles (the single wall state; views stay the source
--    of truth for the plan itself)
-- ----------------------------------------------------------------------------
alter table public.profiles
  add column if not exists account_status text not null default 'free';
alter table public.profiles add column if not exists plan_started_at timestamptz;
alter table public.profiles add column if not exists plan_expires_at timestamptz;
alter table public.profiles add column if not exists plan_rank integer not null default 0;

-- Set once, on every account that exists at launch, and never again: a
-- grandfather flag rather than a date cutoff.
alter table public.profiles
  add column if not exists access_grandfathered boolean not null default false;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'profiles_account_status_check'
  ) then
    alter table public.profiles
      add constraint profiles_account_status_check
      check (account_status in ('free', 'awaiting_payment', 'active', 'expired'));
  end if;
end $$;

create index if not exists profiles_account_status_idx
  on public.profiles (account_status);

-- B) EXISTING USERS ARE NEVER TOUCHED. Every account that exists right now is
--    marked free and grandfathered; new rows default to false, so flipping the
--    knob later can only ever affect people who register after the flip.
update public.profiles
set account_status = 'free',
    access_grandfathered = true,
    plan_started_at = null,
    plan_expires_at = null
where access_grandfathered = false;

-- ----------------------------------------------------------------------------
-- 2. Knobs (editable from the admin dashboard)
-- ----------------------------------------------------------------------------
insert into public.app_settings (key, value)
values ('new_user_access_mode', 'free_access')
on conflict (key) do nothing;

insert into public.app_settings (key, value)
values ('eternal_bond_monthly_limit', '10')
on conflict (key) do nothing;

insert into public.app_settings (key, value)
values (
  'payment_headline',
  'MySoulmates is for people who are serious about finding a partner. Paid membership keeps out time-wasters and fake profiles.'
)
on conflict (key) do nothing;

insert into public.app_settings (key, value)
values (
  'payment_reason',
  'Every profile is personally reviewed. A small membership fee keeps the pool real, and your account unlocks instantly once payment is confirmed.'
)
on conflict (key) do nothing;

-- ----------------------------------------------------------------------------
-- 3. Plans: Sharp ₦3,000, Serious Seeker between Passion Plus and Eternal Bond
-- ----------------------------------------------------------------------------
update public.plans
set price_ngn = 3000
where slug = 'test-plan';

insert into public.plans (
  slug, name, tagline, badge, headline, price_ngn, features, fine_print,
  duration_days, match_limit, sort_order, is_featured, is_active,
  free_boosts, badge_name, badge_color, badge_check_color
)
select
  'serious-seeker',
  'Serious Seeker',
  'For members who are ready to meet someone this season',
  'SERIOUS',
  'Ninety days of unlimited introductions, priority placement and two free Boosts.',
  30000,
  to_jsonb(array[
    'Unlimited connections for 90 days',
    'Priority placement in Find my match',
    '2 free Boosts when your plan starts',
    'Highest badge colour',
    'Full details and WhatsApp contact'
  ]::text[]),
  'One payment, ninety days. Your account unlocks instantly once payment is confirmed.',
  90,
  null,
  4,
  false,
  true,
  2,
  'Rose badge',
  '#D6336C',
  '#FFFFFF'
where not exists (select 1 from public.plans where slug = 'serious-seeker');

-- Eternal Bond now sits after Serious Seeker.
update public.plans set sort_order = 5 where slug = 'eternal-bond';

-- Rose is only for Serious Seeker; Eternal Bond keeps its gold badge.
update public.plans
set badge_color = 'linear-gradient(145deg, #FFE08A 0%, #F5B544 55%, #C98A1B 100%)',
    badge_check_color = '#FFFFFF',
    badge_name = 'Gold badge'
where slug = 'eternal-bond';

-- ----------------------------------------------------------------------------
-- 4. Eternal Bond: limited, hand-picked introductions (monthly slot counter)
-- ----------------------------------------------------------------------------
create table if not exists public.eternal_bond_reservations (
  payment_id uuid primary key references public.payments (id) on delete cascade,
  reserved_at timestamptz not null default now(),
  month_key text not null
);

create index if not exists eternal_bond_reservations_month_idx
  on public.eternal_bond_reservations (month_key);

alter table public.eternal_bond_reservations enable row level security;
revoke all on public.eternal_bond_reservations from anon, authenticated;

-- Reserves one monthly slot for a payment. Idempotent per payment, and refuses
-- (returns false) when the month is fully booked. Never deletes anything.
create or replace function public.reserve_eternal_bond_slot(p_payment_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_slug text;
  v_limit integer := 10;
  v_month text := to_char(now(), 'YYYY-MM');
  v_used integer := 0;
begin
  select pl.slug into v_slug
  from public.payments pay
  join public.plans pl on pl.id = pay.plan_id
  where pay.id = p_payment_id;

  if v_slug is null or v_slug <> 'eternal-bond' then
    return jsonb_build_object('ok', true, 'reserved', false, 'reason', 'not_eternal_bond');
  end if;

  if exists (select 1 from public.eternal_bond_reservations where payment_id = p_payment_id) then
    return jsonb_build_object('ok', true, 'reserved', true, 'already', true);
  end if;

  select coalesce(nullif(value, '')::integer, 10) into v_limit
  from public.app_settings where key = 'eternal_bond_monthly_limit';
  v_limit := coalesce(v_limit, 10);

  perform pg_advisory_xact_lock(hashtextextended('eternal-bond:' || v_month, 0));

  select count(*) into v_used
  from public.eternal_bond_reservations
  where month_key = v_month;

  if v_used >= v_limit then
    return jsonb_build_object('ok', false, 'reserved', false, 'error', 'fully_booked', 'limit', v_limit, 'used', v_used);
  end if;

  insert into public.eternal_bond_reservations (payment_id, month_key)
  values (p_payment_id, v_month)
  on conflict (payment_id) do nothing;

  return jsonb_build_object('ok', true, 'reserved', true, 'limit', v_limit, 'used', v_used + 1);
end;
$$;

revoke all on function public.reserve_eternal_bond_slot(uuid) from public, anon, authenticated;

-- Public status for the payment page: how many slots this month.
create or replace function public.eternal_bond_status()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_limit integer := 10;
  v_month text := to_char(now(), 'YYYY-MM');
  v_used integer := 0;
begin
  select coalesce(nullif(value, '')::integer, 10) into v_limit
  from public.app_settings where key = 'eternal_bond_monthly_limit';
  v_limit := coalesce(v_limit, 10);

  select count(*) into v_used
  from public.eternal_bond_reservations where month_key = v_month;

  return jsonb_build_object(
    'limit', v_limit,
    'used', v_used,
    'remaining', greatest(v_limit - v_used, 0),
    'fully_booked', v_used >= v_limit,
    'month', v_month
  );
end;
$$;

revoke all on function public.eternal_bond_status() from public;
grant execute on function public.eternal_bond_status() to anon, authenticated;

-- ----------------------------------------------------------------------------
-- 5. The one gate: read the wall flag for the signed-in account
-- ----------------------------------------------------------------------------
create or replace function public.member_access_status()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.profiles;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  select * into v_row from public.profiles where user_id = v_uid limit 1;
  if v_row.id is null then
    return jsonb_build_object('allowed', false, 'status', 'no_profile');
  end if;

  -- A lapsed plan becomes 'expired' the first time it is looked at. Only this
  -- row, only when it is still 'active', and never a 'free' account.
  if v_row.account_status = 'active'
     and v_row.plan_expires_at is not null
     and v_row.plan_expires_at <= now() then
    update public.profiles
    set account_status = 'expired'
    where id = v_row.id and account_status = 'active';
    v_row.account_status := 'expired';
  end if;

  return jsonb_build_object(
    'allowed', v_row.account_status in ('free', 'active'),
    'status', v_row.account_status,
    'plan_started_at', v_row.plan_started_at,
    'plan_expires_at', v_row.plan_expires_at,
    'grandfathered', v_row.access_grandfathered
  );
end;
$$;

revoke all on function public.member_access_status() from public, anon;
grant execute on function public.member_access_status() to authenticated;

-- Raises before any member feature runs when the account is walled. Used by the
-- secure functions below, so a walled member cannot bypass the screen.
create or replace function public.assert_member_access()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_state jsonb;
begin
  v_state := public.member_access_status();
  if not coalesce((v_state ->> 'allowed')::boolean, false) then
    raise exception 'payment_required' using errcode = 'P0001';
  end if;
end;
$$;

revoke all on function public.assert_member_access() from public, anon, authenticated;
-- Only the definer-owned wrappers call this; the client never needs it.

-- ----------------------------------------------------------------------------
-- 6. Stamped at registration, never retroactively
-- ----------------------------------------------------------------------------
create or replace function public.stamp_new_account_status()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_mode text;
  v_email text;
  v_paid record;
begin
  -- An account created after a confirmed payment (quiz → pay → profile) is
  -- already paid for, so it must not be walled when the knob is on.
  select u.email into v_email from auth.users u where u.id = new.user_id;

  select pay.id as payment_id, pay.plan_name, pay.paid_at,
         pl.duration_days, pl.sort_order, coalesce(pl.free_boosts, 0) as free_boosts
  into v_paid
  from public.payments pay
  join public.plans pl on pl.id = pay.plan_id
  where pay.status = 'paid'
    and pay.paid_at is not null
    and (
      (new.lead_id is not null and pay.lead_id = new.lead_id)
      or (
        v_email is not null
        and exists (
          select 1 from public.leads l
          where l.id = pay.lead_id and lower(l.email) = lower(v_email)
        )
      )
    )
  order by pay.paid_at desc
  limit 1;

  if v_paid.payment_id is not null then
    new.account_status := 'active';
    new.plan_started_at := v_paid.paid_at;
    new.plan_expires_at := case
      when v_paid.duration_days is null then null
      else v_paid.paid_at + make_interval(days => v_paid.duration_days)
    end;
    new.plan_rank := coalesce(v_paid.sort_order, 0);

    if v_paid.free_boosts > 0 then
      insert into public.boost_credits (
        user_id, minutes, source, expires_at, plan_period_start, plan_payment_id
      )
      select new.user_id, 60 * v_paid.free_boosts, 'plan',
             new.plan_expires_at, v_paid.paid_at, v_paid.payment_id
      where not exists (
        select 1 from public.boost_credits c
        where c.user_id = new.user_id and c.plan_payment_id = v_paid.payment_id
      );
    end if;

    return new;
  end if;

  -- Grandfathered accounts never reach a trigger again, but keep the guard.
  if coalesce(new.access_grandfathered, false) then
    new.account_status := 'free';
    return new;
  end if;

  select value into v_mode from public.app_settings where key = 'new_user_access_mode';

  if coalesce(v_mode, 'free_access') = 'payment_required' then
    new.account_status := 'awaiting_payment';
  else
    new.account_status := 'free';
  end if;

  return new;
end;
$$;

drop trigger if exists profiles_stamp_access on public.profiles;
create trigger profiles_stamp_access
  before insert on public.profiles
  for each row execute function public.stamp_new_account_status();

-- ----------------------------------------------------------------------------
-- 7. The server side of the wall: both discovery RPCs and every spending or
--    contact path refuse a walled account, so the client screen cannot be
--    bypassed by calling the API directly.
--    The existing bodies are kept untouched: each one is renamed to *_impl and a
--    thin gated wrapper keeps the exact same signature for the client.
-- ----------------------------------------------------------------------------
do $$
begin
  if to_regprocedure('public.member_mate_detail_impl(uuid)') is null then
    alter function public.member_mate_detail(uuid) rename to member_mate_detail_impl;
  end if;
  if to_regprocedure('public.mate_feed_ranked_impl(text, integer, boolean)') is null then
    alter function public.mate_feed_ranked(text, integer, boolean) rename to mate_feed_ranked_impl;
  end if;
  if to_regprocedure('public.search_mates_impl(integer, integer, text[], text[], text, text, integer, boolean)') is null then
    alter function public.search_mates(integer, integer, text[], text[], text, text, integer, boolean)
      rename to search_mates_impl;
  end if;
  if to_regprocedure('public.use_connection_impl(uuid, text)') is null then
    alter function public.use_connection(uuid, text) rename to use_connection_impl;
  end if;
  if to_regprocedure('public.get_contact_impl(uuid)') is null then
    alter function public.get_contact(uuid) rename to get_contact_impl;
  end if;
  if to_regprocedure('public.mate_match_impl(integer, text, text, integer, integer)') is null then
    alter function public.mate_match(integer, text, text, integer, integer) rename to mate_match_impl;
  end if;
end $$;

-- The renamed bodies are internal now: only the gated wrappers may call them.
revoke all on function public.member_mate_detail_impl(uuid) from public, anon, authenticated;
revoke all on function public.mate_feed_ranked_impl(text, integer, boolean) from public, anon, authenticated;
revoke all on function public.search_mates_impl(integer, integer, text[], text[], text, text, integer, boolean) from public, anon, authenticated;
revoke all on function public.use_connection_impl(uuid, text) from public, anon, authenticated;
revoke all on function public.get_contact_impl(uuid) from public, anon, authenticated;
revoke all on function public.mate_match_impl(integer, text, text, integer, integer) from public, anon, authenticated;

create or replace function public.member_mate_detail(p_profile_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.assert_member_access();
  return public.member_mate_detail_impl(p_profile_id);
end;
$$;

revoke all on function public.member_mate_detail(uuid) from public, anon;
grant execute on function public.member_mate_detail(uuid) to authenticated;

-- Discovery: the same paywall flags, plus the plan tier in the order the feed
-- already promises (Boosted first, then plan tier, then the existing order).
create or replace function public.mate_feed_ranked(
  p_state text, p_limit integer, p_verified_only boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cards jsonb;
begin
  perform public.assert_member_access();
  v_cards := public.mate_feed_ranked_impl(p_state, p_limit, p_verified_only);

  return coalesce((
    select jsonb_agg(entry.card order by entry.boosted desc, entry.plan_rank desc, entry.position)
    from (
      select
        c.card,
        coalesce((c.card ->> 'boosted')::boolean, false) as boosted,
        coalesce(p.plan_rank, 0) as plan_rank,
        c.position
      from jsonb_array_elements(coalesce(v_cards, '[]'::jsonb))
        with ordinality as c(card, position)
      left join public.profiles p on p.id = (c.card ->> 'id')::uuid
    ) entry
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.mate_feed_ranked(text, integer, boolean) from public, anon;
grant execute on function public.mate_feed_ranked(text, integer, boolean) to authenticated;

create or replace function public.search_mates(
  p_min_age integer, p_max_age integer, p_states text[], p_genotypes text[],
  p_religion text, p_keywords text, p_limit integer, p_verified_only boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.assert_member_access();
  return public.search_mates_impl(
    p_min_age, p_max_age, p_states, p_genotypes,
    p_religion, p_keywords, p_limit, p_verified_only
  );
end;
$$;

revoke all on function public.search_mates(integer, integer, text[], text[], text, text, integer, boolean) from public, anon;
grant execute on function public.search_mates(integer, integer, text[], text[], text, text, integer, boolean) to authenticated;

create or replace function public.use_connection(p_profile_id uuid, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.assert_member_access();
  return public.use_connection_impl(p_profile_id, p_note);
end;
$$;

revoke all on function public.use_connection(uuid, text) from public, anon;
grant execute on function public.use_connection(uuid, text) to authenticated;

create or replace function public.get_contact(p_profile_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.assert_member_access();
  return public.get_contact_impl(p_profile_id);
end;
$$;

revoke all on function public.get_contact(uuid) from public, anon;
grant execute on function public.get_contact(uuid) to authenticated;

create or replace function public.mate_match(
  p_limit integer, p_state text, p_genotype text, p_min_age integer, p_max_age integer
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_matches jsonb;
begin
  perform public.assert_member_access();
  v_matches := public.mate_match_impl(p_limit, p_state, p_genotype, p_min_age, p_max_age);

  return coalesce((
    select jsonb_agg(entry.card order by entry.plan_rank desc, entry.position)
    from (
      select
        c.card,
        coalesce(p.plan_rank, 0) as plan_rank,
        c.position
      from jsonb_array_elements(coalesce(v_matches, '[]'::jsonb))
        with ordinality as c(card, position)
      left join public.profiles p on p.id = (c.card ->> 'id')::uuid
    ) entry
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.mate_match(integer, text, text, integer, integer) from public, anon;
grant execute on function public.mate_match(integer, text, text, integer, integer) to authenticated;

-- Admin check that does not require the authenticated role to read the admins
-- table (which it cannot). Used by the restrictive policy below.
create or replace function public.is_admin_user()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from public.admins a
    where a.is_active
      and lower(a.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;

grant execute on function public.is_admin_user() to anon, authenticated;

-- A walled account may still read its own profile row so /me can explain the
-- wall, but nothing else. Restrictive: it ANDs with the existing policies.
drop policy if exists "walled members only read their own profile" on public.profiles;
create policy "walled members only read their own profile"
  on public.profiles as restrictive
  for select
  to authenticated
  using (
    user_id = (select auth.uid())
    or public.member_access_status() ->> 'allowed' = 'true'
    or public.is_admin_user()
  );

-- ----------------------------------------------------------------------------
-- 8. The payment page preview: how many members are near them, a few of their
--    photos (blurred in the browser — no names, no ids) and any likes they got.
-- ----------------------------------------------------------------------------
create or replace function public.payment_page_preview()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_me public.profiles;
  v_key text;
  v_near integer := 0;
  v_likes integer := 0;
  v_photos jsonb := '[]'::jsonb;
begin
  select * into v_me from public.profiles where user_id = v_uid limit 1;
  v_key := public.mate_state_key(v_me.state_of_residence);

  select count(*) into v_near
  from public.profiles p
  where p.id <> v_me.id
    and p.gender <> v_me.gender
    and p.status in ('submitted', 'pending', 'approved')
    and p.consent_sharing is true
    and p.submitted_at is not null
    and coalesce(array_length(p.photo_paths, 1), 0) > 0
    and public.mate_state_key(p.state_of_residence) = v_key;

  select coalesce(jsonb_agg(entry.photo_path), '[]'::jsonb) into v_photos
  from (
    select p.photo_paths[1] as photo_path
    from public.profiles p
    where p.id <> v_me.id
      and p.gender <> v_me.gender
      and p.status in ('submitted', 'pending', 'approved')
      and p.consent_sharing is true
      and p.submitted_at is not null
      and coalesce(array_length(p.photo_paths, 1), 0) > 0
      and public.mate_state_key(p.state_of_residence) = v_key
    order by p.submitted_at desc
    limit 6
  ) entry;

  select count(*) into v_likes
  from public.interests i
  where i.receiver_profile_id = v_me.id
    and i.status in ('pending', 'admin_reviewing');

  return jsonb_build_object(
    'members_near', v_near,
    'state', v_me.state_of_residence,
    'photos', v_photos,
    'liked_you', v_likes,
    'headline', coalesce((select value from public.app_settings where key = 'payment_headline'), ''),
    'reason', coalesce((select value from public.app_settings where key = 'payment_reason'), '')
  );
end;
$$;

revoke all on function public.payment_page_preview() from public, anon;
grant execute on function public.payment_page_preview() to authenticated;

-- ----------------------------------------------------------------------------
-- 9. Admin: the knob in both states, the manual escape hatch, the registered
--    users board and the editable plan catalogue. Every one of these requires an
--    active admin (checked here, not only in the console).
-- ----------------------------------------------------------------------------
create or replace function public.assert_admin()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  if not exists (
    select 1 from public.admins a
    where a.is_active
      and lower(a.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  ) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
end;
$$;

revoke all on function public.assert_admin() from public, anon, authenticated;

create or replace function public.admin_access_settings()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_mode text;
  v_counts record;
  v_plans jsonb;
begin
  perform public.assert_admin();

  select value into v_mode from public.app_settings where key = 'new_user_access_mode';

  select
    count(*) filter (where status in ('submitted', 'pending', 'approved')) as visible,
    count(*) filter (where account_status = 'active') as paid,
    count(*) filter (where account_status = 'awaiting_payment') as unpaid,
    count(*) filter (where account_status = 'free') as free,
    count(*) filter (where account_status = 'expired') as expired,
    count(*) as total
  into v_counts
  from public.profiles;

  select coalesce(jsonb_agg(entry.plan order by entry.sort_order, entry.name), '[]'::jsonb)
  into v_plans
  from (
    select
      jsonb_build_object(
        'id', p.id,
        'slug', p.slug,
        'name', p.name,
        'price_ngn', p.price_ngn,
        'duration_days', p.duration_days,
        'match_limit', p.match_limit,
        'is_featured', p.is_featured,
        'is_active', p.is_active,
        'free_boosts', p.free_boosts
      ) as plan,
      p.sort_order,
      p.name
    from public.plans p
  ) entry;

  return jsonb_build_object(
    'mode', coalesce(v_mode, 'free_access'),
    'paid', v_counts.paid,
    'unpaid', v_counts.unpaid,
    'free', v_counts.free,
    'expired', v_counts.expired,
    'total', v_counts.total,
    'members_total', v_counts.visible,
    'eternal_bond', public.eternal_bond_status(),
    'plans', v_plans
  );
end;
$$;

revoke all on function public.admin_access_settings() from public, anon;
grant execute on function public.admin_access_settings() to authenticated;

create or replace function public.admin_set_new_user_access_mode(p_mode text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.assert_admin();

  if p_mode is null or p_mode not in ('free_access', 'payment_required') then
    return jsonb_build_object('ok', false, 'error', 'invalid_mode');
  end if;

  insert into public.app_settings (key, value, updated_at, updated_by)
  values (
    'new_user_access_mode', p_mode, now(),
    coalesce(auth.jwt() ->> 'email', 'admin')
  )
  on conflict (key) do update
  set value = excluded.value,
      updated_at = now(),
      updated_by = excluded.updated_by;

  return jsonb_build_object('ok', true, 'mode', p_mode);
end;
$$;

revoke all on function public.admin_set_new_user_access_mode(text) from public, anon;
grant execute on function public.admin_set_new_user_access_mode(text) to authenticated;

-- Manual escape hatch. Only ever moves 'awaiting_payment' to 'free'.
create or replace function public.admin_unlock_all_unpaid()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer := 0;
begin
  perform public.assert_admin();

  with unlocked as (
    update public.profiles
    set account_status = 'free'
    where account_status = 'awaiting_payment'
    returning id
  )
  select count(*) into v_count from unlocked;

  return jsonb_build_object('ok', true, 'unlocked', v_count);
end;
$$;

revoke all on function public.admin_unlock_all_unpaid() from public, anon;
grant execute on function public.admin_unlock_all_unpaid() to authenticated;

create or replace function public.admin_registered_users()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.assert_admin();

  return coalesce((
    select jsonb_agg(entry.row order by entry.created_at desc nulls last)
    from (
      select
        jsonb_build_object(
          'id', p.id,
          'name', p.full_name,
          'gender', p.gender,
          'state', p.state_of_residence,
          'joined_at', p.submitted_at,
          'account_status', p.account_status,
          'plan_name', m.plan_name,
          'whatsapp', p.whatsapp
        ) as row,
        p.submitted_at as created_at
      from public.profiles p
      left join public.member_membership m on m.user_id = p.user_id
      where p.status in ('submitted', 'pending', 'approved')
    ) entry
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.admin_registered_users() from public, anon;
grant execute on function public.admin_registered_users() to authenticated;

create or replace function public.admin_update_plan(
  p_plan_id uuid,
  p_price_ngn numeric,
  p_duration_days integer,
  p_match_limit integer,
  p_is_featured boolean,
  p_is_active boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.assert_admin();

  if p_plan_id is null then
    return jsonb_build_object('ok', false, 'error', 'missing_plan');
  end if;
  if p_price_ngn is null or p_price_ngn < 0 then
    return jsonb_build_object('ok', false, 'error', 'invalid_price');
  end if;

  update public.plans
  set price_ngn = p_price_ngn,
      duration_days = p_duration_days,
      match_limit = p_match_limit,
      is_featured = coalesce(p_is_featured, is_featured),
      is_active = coalesce(p_is_active, is_active),
      updated_at = now(),
      updated_by = coalesce(auth.jwt() ->> 'email', 'admin')
  where id = p_plan_id;

  -- Changes apply to NEW purchases only: no existing payment is read back, and
  -- no member's stamped plan dates are touched.
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.admin_update_plan(uuid, numeric, integer, integer, boolean, boolean) from public, anon;
grant execute on function public.admin_update_plan(uuid, numeric, integer, integer, boolean, boolean) to authenticated;

create or replace function public.admin_set_eternal_bond_limit(p_limit integer)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.assert_admin();

  if p_limit is null or p_limit < 0 or p_limit > 1000 then
    return jsonb_build_object('ok', false, 'error', 'invalid_limit');
  end if;

  insert into public.app_settings (key, value, updated_at, updated_by)
  values (
    'eternal_bond_monthly_limit', p_limit::text, now(),
    coalesce(auth.jwt() ->> 'email', 'admin')
  )
  on conflict (key) do update
  set value = excluded.value,
      updated_at = now(),
      updated_by = excluded.updated_by;

  return jsonb_build_object('ok', true, 'limit', p_limit);
end;
$$;

revoke all on function public.admin_set_eternal_bond_limit(integer) from public, anon;
grant execute on function public.admin_set_eternal_bond_limit(integer) to authenticated;

create or replace function public.admin_set_payment_copy(p_headline text, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.assert_admin();

  if p_headline is not null then
    insert into public.app_settings (key, value, updated_at, updated_by)
    values ('payment_headline', left(p_headline, 400), now(), coalesce(auth.jwt() ->> 'email', 'admin'))
    on conflict (key) do update set value = excluded.value, updated_at = now(), updated_by = excluded.updated_by;
  end if;

  if p_reason is not null then
    insert into public.app_settings (key, value, updated_at, updated_by)
    values ('payment_reason', left(p_reason, 400), now(), coalesce(auth.jwt() ->> 'email', 'admin'))
    on conflict (key) do update set value = excluded.value, updated_at = now(), updated_by = excluded.updated_by;
  end if;

  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.admin_set_payment_copy(text, text) from public, anon;
grant execute on function public.admin_set_payment_copy(text, text) to authenticated;

