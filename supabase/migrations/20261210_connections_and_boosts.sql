-- ============================================================================
-- Connections, rewritten plan features and Boost
--
-- Additive only. No user data is deleted. Affected tables are copied into
-- `backups` first so a bad deploy can be compared/restored by hand.
--
-- What changes, in one place:
--   * Opening a profile no longer spends anything. `member_unlocks` becomes a
--     history of *spent* connections (kept for grandfathering old members) and
--     `member_connections` records the pair a member actually committed to.
--   * Free members hold a balance of 3 free connections, granted once.
--   * The plan feature text and the "MOST POPULAR" badge are data on `plans`.
--   * Boost: packages, credits, boosts, purchases and their admin RPCs.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 0. Safety copies of the tables this migration writes to
-- ----------------------------------------------------------------------------
create schema if not exists backups;

do $$
begin
  if to_regclass('backups.plans_20261210') is null then
    execute 'create table backups.plans_20261210 as select * from public.plans';
  end if;
  if to_regclass('backups.payments_20261210') is null then
    execute 'create table backups.payments_20261210 as select * from public.payments';
  end if;
  if to_regclass('backups.member_unlocks_20261210') is null then
    execute 'create table backups.member_unlocks_20261210 as select * from public.member_unlocks';
  end if;
  if to_regclass('backups.notifications_20261210') is null then
    execute 'create table backups.notifications_20261210 as select * from public.notifications';
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 1. Connection records and the free grant
-- ----------------------------------------------------------------------------
create table if not exists public.member_connections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  /** The preference that was live when the connection was made. */
  contact_preference text,
  created_at timestamptz not null default now(),
  unique (user_id, profile_id)
);

create index if not exists member_connections_user_time_idx
  on public.member_connections (user_id, created_at desc);
create index if not exists member_connections_profile_idx
  on public.member_connections (profile_id);

alter table public.member_connections enable row level security;

drop policy if exists "members read own connections" on public.member_connections;
create policy "members read own connections"
  on public.member_connections for select
  to authenticated
  using (user_id = (select auth.uid()));

revoke all on public.member_connections from anon;
grant select on public.member_connections to authenticated;

-- The free balance is stored, never derived from a number typed into the UI.
-- One row per source, so signup cannot grant twice.
create table if not exists public.connection_grants (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  amount integer not null check (amount >= 0),
  source text not null check (source in ('free_signup', 'free_existing', 'admin')),
  granted_at timestamptz not null default now(),
  expires_at timestamptz,
  unique (user_id, source)
);

alter table public.connection_grants enable row level security;

drop policy if exists "members read own grants" on public.connection_grants;
create policy "members read own grants"
  on public.connection_grants for select
  to authenticated
  using (user_id = (select auth.uid()));

revoke all on public.connection_grants from anon;
grant select on public.connection_grants to authenticated;

-- Every new account starts with 3 free connections, once.
create or replace function public.grant_free_connections()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.user_id is not null then
    insert into public.connection_grants (user_id, amount, source)
    values (new.user_id, 3, 'free_signup')
    on conflict (user_id, source) do nothing;
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_grant_free_connections on public.profiles;
create trigger profiles_grant_free_connections
  after insert on public.profiles
  for each row execute function public.grant_free_connections();

-- Existing members: one balance row each, so nobody is left without one.
-- Free members get the 3; a member with a live paid plan starts at 0, so when
-- that plan expires they are locked (as asked) instead of silently receiving a
-- fresh free gift on top of what the plan already gave them.
insert into public.connection_grants (user_id, amount, source, granted_at)
select p.user_id, 3, 'free_existing', now()
from public.profiles p
where p.user_id is not null
on conflict (user_id, source) do nothing;

update public.connection_grants g
set amount = 0
where g.source = 'free_existing'
  and (
    exists (
      select 1
      from public.profiles p
      join public.payments pay on pay.lead_id = p.lead_id
      join public.plans pl on pl.id = pay.plan_id
      where p.user_id = g.user_id
        and pay.status = 'paid'
        and pay.paid_at is not null
        and (
          pl.duration_days is null
          or pay.paid_at + make_interval(days => pl.duration_days) > now()
        )
    )
    or exists (
      select 1
      from public.profiles p
      join auth.users u on u.id = p.user_id
      join public.leads l on lower(l.email) = lower(u.email)
      join public.payments pay on pay.lead_id = l.id
      join public.plans pl on pl.id = pay.plan_id
      where p.user_id = g.user_id
        and pay.status = 'paid'
        and pay.paid_at is not null
        and (
          pl.duration_days is null
          or pay.paid_at + make_interval(days => pl.duration_days) > now()
        )
    )
    or exists (
      select 1
      from public.profiles p
      join public.manual_memberships mm on mm.profile_id = p.id
      where p.user_id = g.user_id
        and mm.revoked_at is null
        and (mm.expires_at is null or mm.expires_at > now())
    )
  );

-- ----------------------------------------------------------------------------
-- 2. The allowance: plan connections, else the stored free balance
--    Same columns as before, so every existing reader keeps working.
-- ----------------------------------------------------------------------------
create or replace view public.member_allowance
with (security_invoker = false) as
select
  p.user_id,
  m.plan_name,
  coalesce(m.active, false) as active,
  case
    when coalesce(m.active, false) then coalesce(m.match_limit, 2147483647)
    else coalesce(g.amount, 3)
  end as allowance,
  case
    when coalesce(m.active, false) then m.paid_at
    else coalesce(g.granted_at, p.submitted_at)
  end as period_start,
  coalesce((
    select count(*)
    from public.member_unlocks u
    where u.user_id = p.user_id
      and (
        case
          when coalesce(m.active, false) then m.paid_at
          else coalesce(g.granted_at, p.submitted_at)
        end is null
        or u.unlocked_at >= case
          when coalesce(m.active, false) then m.paid_at
          else coalesce(g.granted_at, p.submitted_at)
        end
      )
  ), 0)::integer as used,
  m.expires_at
from public.profiles p
left join public.member_membership m on m.user_id = p.user_id
left join lateral (
  select cg.amount, cg.granted_at
  from public.connection_grants cg
  where cg.user_id = p.user_id
    and cg.source in ('free_signup', 'free_existing')
  order by cg.granted_at asc
  limit 1
) g on true
where p.user_id = auth.uid();

revoke all on public.member_allowance from anon;
grant select on public.member_allowance to authenticated;

-- ----------------------------------------------------------------------------
-- 3. Can this member read a profile in full right now?
--    Connections left  -> every profile.
--    No connections     -> only the people they connected with, plus anything
--                          they opened under the old rule (grandfathered).
-- ----------------------------------------------------------------------------
create or replace function public.member_can_open(p_uid uuid, p_profile_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_used integer := 0;
  v_allowance integer := 0;
begin
  if p_uid is null then return false; end if;

  if not exists (select 1 from public.profiles where user_id = p_uid) then
    return false;
  end if;

  if exists (
    select 1 from public.member_connections c
    where c.user_id = p_uid and c.profile_id = p_profile_id
  ) then
    return true;
  end if;

  if exists (
    select 1 from public.member_unlocks u
    where u.user_id = p_uid and u.profile_id = p_profile_id
  ) then
    return true;
  end if;

  select used, allowance into v_used, v_allowance from public.member_allowance;
  return coalesce(v_used, 0) < coalesce(v_allowance, 0);
end;
$$;

revoke all on function public.member_can_open(uuid, uuid) from public, anon;
grant execute on function public.member_can_open(uuid, uuid) to authenticated;

-- ----------------------------------------------------------------------------
-- 4. The one function that can spend a connection
-- ----------------------------------------------------------------------------
create or replace function public.use_connection(p_profile_id uuid, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_me public.profiles;
  v_target public.profiles;
  v_note text := nullif(trim(coalesce(p_note, '')), '');
  v_used integer := 0;
  v_allowance integer := 0;
  v_connection public.member_connections;
  v_last public.interests;
  v_mode text;
  v_id uuid;
  v_status text;
  v_type text;
  v_first text;
  v_first_target text;
  v_left integer;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  select * into v_me from public.profiles where user_id = v_uid limit 1;
  if v_me.id is null then
    return jsonb_build_object('ok', false, 'error', 'profile_required');
  end if;

  if v_note is not null and char_length(v_note) > 300 then
    return jsonb_build_object('ok', false, 'error', 'note_too_long');
  end if;

  select * into v_target from public.profiles where id = p_profile_id;
  if v_target.id is null
     or v_target.id = v_me.id
     or v_target.gender = v_me.gender
     or v_target.status not in ('submitted', 'pending', 'approved')
     or v_target.consent_sharing is not true
     or v_target.submitted_at is null then
    return jsonb_build_object('ok', false, 'error', 'profile_not_found');
  end if;

  if public.members_blocked(v_me.id, v_target.id) then
    return jsonb_build_object('ok', false, 'error', 'blocked');
  end if;

  -- Legacy profiles have no login to notify, so the team carries those.
  v_mode := case
    when v_target.user_id is null then 'admin_intro'
    else v_target.contact_preference
  end;

  -- Two taps, two tabs: serialise this member and re-read the balance.
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text, 0));

  select used, allowance into v_used, v_allowance from public.member_allowance;
  v_used := coalesce(v_used, 0);
  v_allowance := coalesce(v_allowance, 0);

  select * into v_connection
  from public.member_connections
  where user_id = v_uid and profile_id = v_target.id;

  if v_connection.id is null then
    -- Only a complete profile may reach out (unchanged anti-spam rule).
    if v_mode <> 'direct_whatsapp'
       and (
         coalesce(array_length(v_me.photo_paths, 1), 0) = 0
         or coalesce(trim(v_me.bio), '') = ''
       ) then
      return jsonb_build_object('ok', false, 'error', 'profile_incomplete');
    end if;

    if v_used >= v_allowance then
      return jsonb_build_object(
        'ok', false,
        'error', 'limit_reached',
        'connections_used', v_used,
        'connections_total', v_allowance,
        'connections_left', 0
      );
    end if;

    insert into public.member_connections (user_id, profile_id, contact_preference)
    values (v_uid, v_target.id, v_mode);

    -- The spent balance is counted from member_unlocks, so a plan's used/total
    -- numbers keep their old meaning for existing paid members.
    insert into public.member_unlocks (user_id, profile_id)
    values (v_uid, v_target.id)
    on conflict (user_id, profile_id) do nothing;

    v_used := v_used + 1;
  end if;

  v_left := greatest(v_allowance - v_used, 0);

  if v_mode = 'direct_whatsapp' then
    return jsonb_build_object(
      'ok', true,
      'action', 'whatsapp',
      'contact', public.contact_number(v_target.id),
      'already', v_connection.id is not null,
      'connections_used', v_used,
      'connections_total', v_allowance,
      'connections_left', v_left
    );
  end if;

  select * into v_last
  from public.interests i
  where i.sender_profile_id = v_me.id
    and i.receiver_profile_id = v_target.id
  order by i.created_at desc
  limit 1;

  if v_last.id is not null and v_last.status in ('pending', 'admin_reviewing') then
    return jsonb_build_object(
      'ok', true,
      'action', case when v_last.type = 'intro_request' then 'intro' else 'interest' end,
      'status', v_last.status,
      'type', v_last.type,
      'interest_id', v_last.id,
      'already', true,
      'connections_used', v_used,
      'connections_total', v_allowance,
      'connections_left', v_left
    );
  end if;

  if v_last.id is not null
     and v_last.status in ('declined', 'expired')
     and v_last.responded_at is not null
     and v_last.responded_at > now() - interval '30 days' then
    return jsonb_build_object('ok', false, 'error', 'cooldown', 'connections_left', v_left);
  end if;

  v_type := case when v_mode = 'admin_intro' then 'intro_request' else 'interest' end;
  v_status := case when v_type = 'intro_request' then 'admin_reviewing' else 'pending' end;
  v_first := split_part(coalesce(v_me.full_name, 'A member'), ' ', 1);
  v_first_target := split_part(coalesce(v_target.full_name, 'member'), ' ', 1);

  insert into public.interests (
    sender_profile_id, receiver_profile_id, sender_id, receiver_id, type, note, status
  ) values (
    v_me.id, v_target.id, v_uid, v_target.user_id, v_type, v_note, v_status
  )
  returning id into v_id;

  if v_type = 'intro_request' then
    perform public.notify_admins(
      'New introduction request: ' || v_first || ' → ' || v_first_target,
      v_first || ' asked the team for an introduction. Review it in Introductions.',
      v_me.id,
      v_id,
      '/admin/introductions'
    );
  else
    perform public.notify_user(
      v_target.user_id,
      'new_interest',
      'Someone is interested in you 💌',
      v_first || ' is interested in you. Tap to view their profile.',
      v_me.id,
      v_id,
      '/interests'
    );
  end if;

  return jsonb_build_object(
    'ok', true,
    'action', case when v_type = 'intro_request' then 'intro' else 'interest' end,
    'status', v_status,
    'type', v_type,
    'interest_id', v_id,
    'already', false,
    'connections_used', v_used,
    'connections_total', v_allowance,
    'connections_left', v_left
  );
end;
$$;

revoke all on function public.use_connection(uuid, text) from public, anon;
grant execute on function public.use_connection(uuid, text) to authenticated;

-- Old callers keep their signature, but can no longer bypass the balance.
create or replace function public.send_interest(p_profile_id uuid, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  return public.use_connection(p_profile_id, p_note);
end;
$$;

revoke all on function public.send_interest(uuid, text) from public, anon;
grant execute on function public.send_interest(uuid, text) to authenticated;

-- A number is only handed out after a connection (or an accepted interest).
create or replace function public.get_contact(p_profile_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_me uuid;
  v_target public.profiles;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  v_me := public.my_profile_id();
  if v_me is null then return null; end if;

  select * into v_target from public.profiles where id = p_profile_id;
  if v_target.id is null then return null; end if;

  if v_target.id = v_me then return public.contact_number(v_me); end if;
  if public.members_blocked(v_me, v_target.id) then return null; end if;

  if public.members_connected(v_me, v_target.id)
     or exists (
       select 1 from public.member_connections c
       where c.user_id = v_uid and c.profile_id = v_target.id
     ) then
    return public.contact_number(v_target.id);
  end if;

  return null;
end;
$$;

revoke all on function public.get_contact(uuid) from public, anon;
grant execute on function public.get_contact(uuid) to authenticated;

-- ----------------------------------------------------------------------------
-- 5. Discovery: opening is free, boosted profiles lead, connections decide
-- ----------------------------------------------------------------------------
create or replace function public.member_mate_detail(p_profile_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_me public.profiles;
  v_target record;
  v_used integer := 0;
  v_allowance integer := 0;
  v_open boolean := false;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  select * into v_me from public.profiles where user_id = v_uid limit 1;
  if v_me.id is null then
    raise exception 'profile_required' using errcode = '22023';
  end if;

  select p.*
  into v_target
  from public.profiles p
  where p.id = p_profile_id
    and p.id <> v_me.id
    and p.status in ('submitted', 'pending', 'approved')
    and p.consent_sharing is true
    and p.gender <> v_me.gender
    and p.submitted_at is not null
    and not public.members_blocked(v_me.id, p.id)
  limit 1;

  if v_target.id is null then
    raise exception 'profile_not_found' using errcode = 'P0002';
  end if;

  select used, allowance into v_used, v_allowance from public.member_allowance;
  v_used := coalesce(v_used, 0);
  v_allowance := coalesce(v_allowance, 0);

  -- Reading never spends anything.
  v_open := public.member_can_open(v_uid, v_target.id);

  if not v_open then
    return jsonb_build_object(
      'locked', true,
      'id', v_target.id,
      'full_name', v_target.full_name,
      'age', v_target.age,
      'occupation', v_target.occupation,
      'state_of_residence', v_target.state_of_residence,
      'country_of_residence', v_target.country_of_residence,
      'photo_paths', to_jsonb(v_target.photo_paths),
      'contact_preference', v_target.contact_preference,
      'has_account', v_target.user_id is not null,
      'unlocks_used', v_used,
      'unlocks_allowance', v_allowance,
      'subscription_active', exists (select 1 from public.member_membership where active)
    );
  end if;

  return jsonb_build_object(
    'locked', false,
    'id', v_target.id,
    'full_name', v_target.full_name,
    'age', v_target.age,
    'gender', v_target.gender,
    'occupation', v_target.occupation,
    'state_of_origin', v_target.state_of_origin,
    'state_of_residence', v_target.state_of_residence,
    'country_of_residence', v_target.country_of_residence,
    'religion', v_target.religion,
    'denomination', v_target.denomination,
    'education', v_target.education,
    'genotype', v_target.genotype,
    'bio', v_target.bio,
    'photo_paths', to_jsonb(v_target.photo_paths),
    'contact_preference', v_target.contact_preference,
    'has_account', v_target.user_id is not null,
    'created_at', v_target.submitted_at,
    'unlocks_used', v_used,
    'unlocks_allowance', v_allowance,
    'subscription_active', exists (select 1 from public.member_membership where active)
  );
end;
$$;

revoke all on function public.member_mate_detail(uuid) from public, anon;
grant execute on function public.member_mate_detail(uuid) to authenticated;

create or replace function public.mate_feed(p_state text default null, p_limit integer default 200)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_me public.profiles;
  v_used integer := 0;
  v_allowance integer := 0;
  v_limit integer := least(greatest(coalesce(p_limit, 200), 1), 400);
  v_state text := nullif(trim(coalesce(p_state, '')), '');
  v_bucket text := (floor(extract(epoch from clock_timestamp()) / 300))::bigint::text;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  select * into v_me from public.profiles where user_id = v_uid limit 1;
  if v_me.id is null then
    raise exception 'profile_required' using errcode = '22023';
  end if;

  select used, allowance into v_used, v_allowance from public.member_allowance;
  v_used := coalesce(v_used, 0);
  v_allowance := coalesce(v_allowance, 0);

  return coalesce((
    select jsonb_agg(
      entry.card
      order by entry.boosted desc, entry.boost_rank, entry.submitted_at desc, entry.profile_id desc
    )
    from (
      select
        jsonb_build_object(
          'id', f.id,
          'full_name', f.full_name,
          'age', f.age,
          'gender', f.gender,
          'state_of_residence', f.state_of_residence,
          'country_of_residence', f.country_of_residence,
          'occupation', f.occupation,
          'religion', f.religion,
          'photo_path', f.photo_paths[1],
          'created_at', f.submitted_at,
          'gift', false,
          'opened', f.opened,
          'boosted', f.boosted,
          'unlocked', (f.opened or f.connected or v_used < v_allowance)
        ) as card,
        f.boosted,
        f.boost_rank,
        f.submitted_at,
        f.id as profile_id
      from (
        select
          s.*,
          exists (
            select 1 from public.member_unlocks u
            where u.user_id = v_uid and u.profile_id = s.id
          ) or exists (
            select 1 from public.member_connections c
            where c.user_id = v_uid and c.profile_id = s.id
          ) as opened,
          exists (
            select 1 from public.member_connections c
            where c.user_id = v_uid and c.profile_id = s.id
          ) as connected,
          (
            coalesce(array_length(s.photo_paths, 1), 0) > 0
            and coalesce(trim(s.bio), '') <> ''
            and exists (
              select 1 from public.boosts b
              where b.user_id = s.user_id
                and b.status = 'active'
                and b.starts_at <= now()
                and b.ends_at > now()
            )
          ) as boosted,
          case
            when exists (
              select 1 from public.boosts b
              where b.user_id = s.user_id
                and b.status = 'active'
                and b.starts_at <= now()
                and b.ends_at > now()
            ) then abs(hashtextextended(s.id::text || v_bucket, 0))
            else 0
          end as boost_rank
        from (
          select p.*
          from public.profiles p
          where p.id <> v_me.id
            and p.gender <> v_me.gender
            and p.status in ('submitted', 'pending', 'approved')
            and p.consent_sharing is true
            and p.submitted_at is not null
            and not public.members_blocked(v_me.id, p.id)
            and (
              v_state is null
              or public.mate_state_key(p.state_of_residence) = public.mate_state_key(v_state)
            )
          order by
            exists (
              select 1 from public.boosts b
              where b.user_id = p.user_id
                and b.status = 'active'
                and b.starts_at <= now()
                and b.ends_at > now()
            ) desc,
            p.submitted_at desc,
            p.id desc
          limit v_limit
        ) s
      ) f
    ) entry
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.mate_feed(text, integer) from public, anon;
grant execute on function public.mate_feed(text, integer) to authenticated;

create or replace function public.search_mates(
  p_min_age integer default null,
  p_max_age integer default null,
  p_states text[] default null,
  p_genotypes text[] default null,
  p_religion text default null,
  p_keywords text default null,
  p_limit integer default 60
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_me public.profiles;
  v_used integer := 0;
  v_allowance integer := 0;
  v_keywords text[];
  v_limit integer := least(greatest(coalesce(p_limit, 60), 1), 120);
  v_bucket text := (floor(extract(epoch from clock_timestamp()) / 300))::bigint::text;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  select * into v_me from public.profiles where user_id = v_uid limit 1;
  if v_me.id is null then
    raise exception 'profile_required' using errcode = '22023';
  end if;

  select used, allowance into v_used, v_allowance from public.member_allowance;
  v_used := coalesce(v_used, 0);
  v_allowance := coalesce(v_allowance, 0);

  if coalesce(trim(p_keywords), '') <> '' then
    select array_agg(lower(token))
    into v_keywords
    from unnest(regexp_split_to_array(trim(p_keywords), '\s+')) as token
    where length(trim(token)) > 1;
  end if;

  return coalesce((
    select jsonb_agg(
      entry.card
      order by entry.boosted desc, entry.boost_rank, entry.submitted_at desc, entry.profile_id desc
    )
    from (
      select
        jsonb_build_object(
          'id', r.id,
          'full_name', r.full_name,
          'age', r.age,
          'gender', r.gender,
          'state_of_residence', r.state_of_residence,
          'country_of_residence', r.country_of_residence,
          'occupation', r.occupation,
          'religion', r.religion,
          'photo_path', r.photo_paths[1],
          'created_at', r.submitted_at,
          'opened', r.opened,
          'boosted', r.boosted,
          'unlocked', (r.opened or v_used < v_allowance),
          'genotype', case when (r.opened or v_used < v_allowance) then r.genotype end
        ) as card,
        r.boosted,
        r.boost_rank,
        r.submitted_at,
        r.id as profile_id
      from (
        select
          ranked.*,
          exists (
            select 1 from public.member_unlocks u
            where u.user_id = v_uid and u.profile_id = ranked.id
          ) or exists (
            select 1 from public.member_connections c
            where c.user_id = v_uid and c.profile_id = ranked.id
          ) as opened,
          (
            coalesce(array_length(ranked.photo_paths, 1), 0) > 0
            and coalesce(trim(ranked.bio), '') <> ''
            and exists (
              select 1 from public.boosts b
              where b.user_id = ranked.user_id
                and b.status = 'active'
                and b.starts_at <= now()
                and b.ends_at > now()
            )
          ) as boosted,
          case
            when exists (
              select 1 from public.boosts b
              where b.user_id = ranked.user_id
                and b.status = 'active'
                and b.starts_at <= now()
                and b.ends_at > now()
            ) then abs(hashtextextended(ranked.id::text || v_bucket, 0))
            else 0
          end as boost_rank
        from (
          select p.*
          from public.profiles p
          where p.id <> v_me.id
            and p.gender <> v_me.gender
            and p.status in ('submitted', 'pending', 'approved')
            and p.consent_sharing is true
            and p.submitted_at is not null
            and not public.members_blocked(v_me.id, p.id)
            and (p_min_age is null or p.age >= p_min_age)
            and (p_max_age is null or p.age <= p_max_age)
            and (
              p_states is null or cardinality(p_states) = 0
              or exists (
                select 1
                from unnest(p_states) as wanted(value)
                where public.mate_state_key(p.state_of_residence) = public.mate_state_key(wanted.value)
              )
            )
            and (
              p_genotypes is null or cardinality(p_genotypes) = 0
              or p.genotype = any (p_genotypes)
            )
            and (
              coalesce(trim(p_religion), '') = ''
              or lower(coalesce(p.religion, '')) = lower(trim(p_religion))
            )
            and (
              v_keywords is null
              or not exists (
                select 1
                from unnest(v_keywords) as kw(term)
                where not (
                  lower(p.full_name) like '%' || kw.term || '%'
                  or lower(coalesce(p.occupation, '')) like '%' || kw.term || '%'
                  or lower(coalesce(p.bio, '')) like '%' || kw.term || '%'
                  or lower(coalesce(p.education, '')) like '%' || kw.term || '%'
                  or lower(coalesce(p.state_of_origin, '')) like '%' || kw.term || '%'
                  or lower(coalesce(p.denomination, '')) like '%' || kw.term || '%'
                )
              )
            )
          order by
            exists (
              select 1 from public.boosts b
              where b.user_id = p.user_id
                and b.status = 'active'
                and b.starts_at <= now()
                and b.ends_at > now()
            ) desc,
            p.submitted_at desc,
            p.id desc
          limit v_limit
        ) ranked
      ) r
    ) entry
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.search_mates(integer, integer, text[], text[], text, text, integer) from public, anon;
grant execute on function public.search_mates(integer, integer, text[], text[], text, text, integer) to authenticated;

-- Find my match: boosted members first, then the normal compatibility score.
create or replace function public.mate_match(
  p_limit integer default 4,
  p_state text default null,
  p_genotype text default null,
  p_min_age integer default null,
  p_max_age integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_me public.profiles;
  v_used integer := 0;
  v_allowance integer := 0;
  v_limit integer := least(greatest(coalesce(p_limit, 4), 1), 12);
  v_pref_state text := nullif(trim(coalesce(p_state, '')), '');
  v_pref_genotype text := nullif(upper(trim(coalesce(p_genotype, ''))), '');
  v_bucket text := (floor(extract(epoch from clock_timestamp()) / 300))::bigint::text;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  select * into v_me from public.profiles where user_id = v_uid limit 1;
  if v_me.id is null then
    raise exception 'profile_required' using errcode = '22023';
  end if;

  select used, allowance into v_used, v_allowance from public.member_allowance;
  v_used := coalesce(v_used, 0);
  v_allowance := coalesce(v_allowance, 0);

  return coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'id', s.id,
        'full_name', s.full_name,
        'age', s.age,
        'gender', s.gender,
        'state_of_residence', s.state_of_residence,
        'country_of_residence', s.country_of_residence,
        'occupation', s.occupation,
        'religion', s.religion,
        'photo_path', s.photo_paths[1],
        'created_at', s.submitted_at,
        'score', s.score,
        'reasons', s.reasons,
        'opened', s.opened,
        'boosted', s.boosted,
        'unlocked', (s.opened or v_used < v_allowance),
        'genotype', case when (s.opened or v_used < v_allowance) then s.genotype end
      )
      order by s.boosted desc, s.boost_rank, s.score desc, s.submitted_at desc, s.id desc
    )
    from (
      select
        r.*,
        exists (
          select 1 from public.member_unlocks u
          where u.user_id = v_uid and u.profile_id = r.id
        ) or exists (
          select 1 from public.member_connections c
          where c.user_id = v_uid and c.profile_id = r.id
        ) as opened
      from (
        select
          c.*,
          (
            case
              when public.mate_state_key(c.state_of_residence) = public.mate_state_key(v_me.state_of_residence)
                then 40 else 0
            end
            + case
                when public.mate_state_key(c.state_of_origin) = public.mate_state_key(v_me.state_of_residence)
                  then 12 else 0
              end
            + public.mate_genotype_score(v_me.genotype, c.genotype)
            + case
                when lower(coalesce(c.religion, '')) <> ''
                  and lower(coalesce(c.religion, '')) = lower(coalesce(v_me.religion, ''))
                  then 14 else 0
              end
            + case
                when lower(coalesce(c.denomination, '')) <> ''
                  and lower(coalesce(c.denomination, '')) = lower(coalesce(v_me.denomination, ''))
                  then 6 else 0
              end
            + greatest(0, 14 - least(abs(c.age - v_me.age), 14))
            + case
                when v_pref_state is not null
                  and public.mate_state_key(c.state_of_residence) = public.mate_state_key(v_pref_state)
                  then 30 else 0
              end
            + case
                when v_pref_genotype is not null
                  and upper(coalesce(c.genotype, '')) = v_pref_genotype
                  then 18 else 0
              end
            + case
                when p_min_age is null and p_max_age is null then 0
                when c.age >= coalesce(p_min_age, 18) and c.age <= coalesce(p_max_age, 120) then 12
                else -10
              end
          )::integer as score,
          coalesce((
            select jsonb_agg(entry.reason order by entry.ord)
            from (values
              (1, case
                    when public.mate_state_key(c.state_of_residence) = public.mate_state_key(v_me.state_of_residence)
                      then 'Lives in ' || c.state_of_residence
                  end),
              (2, case
                    when public.mate_state_key(c.state_of_origin) = public.mate_state_key(v_me.state_of_residence)
                      then 'Also from ' || c.state_of_origin
                  end),
              (3, case
                    when public.mate_genotype_score(v_me.genotype, c.genotype) = 28
                      then 'Genotype-safe pair'
                  end),
              (4, case
                    when lower(coalesce(c.religion, '')) <> ''
                      and lower(coalesce(c.religion, '')) = lower(coalesce(v_me.religion, ''))
                      then 'Shares your faith'
                  end),
              (5, case
                    when abs(c.age - v_me.age) <= 4 then 'Close in age'
                  end),
              (6, case
                    when v_pref_state is not null
                      and public.mate_state_key(c.state_of_residence) = public.mate_state_key(v_pref_state)
                      then 'In ' || c.state_of_residence
                  end)
            ) as entry(ord, reason)
            where entry.reason is not null
          ), '[]'::jsonb) as reasons,
          (
            coalesce(array_length(c.photo_paths, 1), 0) > 0
            and coalesce(trim(c.bio), '') <> ''
            and exists (
              select 1 from public.boosts b
              where b.user_id = c.user_id
                and b.status = 'active'
                and b.starts_at <= now()
                and b.ends_at > now()
            )
          ) as boosted,
          case
            when exists (
              select 1 from public.boosts b
              where b.user_id = c.user_id
                and b.status = 'active'
                and b.starts_at <= now()
                and b.ends_at > now()
            ) then abs(hashtextextended(c.id::text || v_bucket, 0))
            else 0
          end as boost_rank
        from public.profiles c
        where c.id <> v_me.id
          and c.gender <> v_me.gender
          and c.status in ('submitted', 'pending', 'approved')
          and c.consent_sharing is true
          and c.submitted_at is not null
          and not public.members_blocked(v_me.id, c.id)
        order by boosted desc, boost_rank, score desc, c.submitted_at desc, c.id desc
        limit v_limit
      ) r
    ) s
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.mate_match(integer, text, text, integer, integer) from public, anon;
grant execute on function public.mate_match(integer, text, text, integer, integer) to authenticated;

-- ----------------------------------------------------------------------------
-- 6. Interest state carries the balance for the confirmation dialog
-- ----------------------------------------------------------------------------
create or replace function public.profile_interest_state(p_profile_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_me public.profiles;
  v_target public.profiles;
  v_last public.interests;
  v_incoming public.interests;
  v_used integer := 0;
  v_allowance integer := 0;
  v_connected boolean := false;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  select * into v_me from public.profiles where user_id = v_uid limit 1;
  select * into v_target from public.profiles where id = p_profile_id;
  if v_me.id is null or v_target.id is null then
    return jsonb_build_object('ok', false);
  end if;

  select used, allowance into v_used, v_allowance from public.member_allowance;
  v_used := coalesce(v_used, 0);
  v_allowance := coalesce(v_allowance, 0);
  v_connected := public.members_connected(v_me.id, v_target.id);

  select * into v_last
  from public.interests i
  where i.sender_profile_id = v_me.id and i.receiver_profile_id = v_target.id
  order by i.created_at desc
  limit 1;

  select * into v_incoming
  from public.interests i
  where i.sender_profile_id = v_target.id
    and i.receiver_profile_id = v_me.id
    and i.status = 'pending'
  order by i.created_at desc
  limit 1;

  return jsonb_build_object(
    'ok', true,
    'incoming_interest_id', v_incoming.id,
    'incoming_type', v_incoming.type,
    'contact_preference', v_target.contact_preference,
    'preference_set', v_target.contact_preference_set,
    'has_account', v_target.user_id is not null,
    'connected', v_connected,
    'blocked', public.members_blocked(v_me.id, v_target.id),
    'i_blocked_them', exists (
      select 1 from public.blocks b where b.blocker_id = v_me.id and b.blocked_id = v_target.id
    ),
    'my_status', case
      when v_last.id is null then null
      when v_last.status = 'declined' then 'declined'
      when v_last.status = 'admin_rejected' then 'admin_reviewing'
      else v_last.status
    end,
    'my_interest_id', v_last.id,
    'my_type', v_last.type,
    'cooldown', (
      v_last.id is not null
      and v_last.status in ('declined', 'expired')
      and v_last.responded_at is not null
      and v_last.responded_at > now() - interval '30 days'
    ),
    'profile_complete', coalesce(array_length(v_me.photo_paths, 1), 0) > 0
      and coalesce(trim(v_me.bio), '') <> '',
    'connections_used', v_used,
    'connections_total', v_allowance,
    'connections_left', greatest(v_allowance - v_used, 0),
    'already_connected', exists (
      select 1 from public.member_connections c
      where c.user_id = v_uid and c.profile_id = v_target.id
    ),
    -- Matches `use_connection`: an old opened profile is still viewable, but
    -- connecting needs a fresh connection, so it is limited at zero.
    'limit_reached', (
      greatest(v_allowance - v_used, 0) = 0
      and not v_connected
      and not exists (
        select 1 from public.member_connections c
        where c.user_id = v_uid and c.profile_id = v_target.id
      )
    )
  );
end;
$$;

revoke all on function public.profile_interest_state(uuid) from public, anon;
grant execute on function public.profile_interest_state(uuid) to authenticated;

-- ----------------------------------------------------------------------------
-- 7. Plans: the free-boost field, the new feature lists, the badge move
-- ----------------------------------------------------------------------------
alter table public.plans
  add column if not exists free_boosts integer not null default 0;

alter table public.plans drop constraint if exists plans_free_boosts_check;
alter table public.plans add constraint plans_free_boosts_check
  check (free_boosts between 0 and 20);

update public.plans set free_boosts = 0;
update public.plans set free_boosts = 1
  where slug in ('passion-plus', 'eternal-bond')
     or name in ('Passion Plus', 'Eternal Bond');

-- Sharp plan
update public.plans
set features = jsonb_build_array(
      'Browse every profile freely',
      'Connect with any 3 people you choose',
      'A connection is only used when you tap Connect',
      'Confidential support desk'
    ),
    updated_at = now()
where slug = 'test-plan' or name = 'Sharp plan';

-- Starter Flame
update public.plans
set features = jsonb_build_array(
      'Browse every profile freely',
      'Connect with any 15 people you choose',
      'Smart compatibility filter: genotype, faith, age and location',
      'Connect by interest, WhatsApp or team introduction',
      'People you connect with stay unlocked'
    ),
    updated_at = now()
where slug = 'starter-flame' or name = 'Starter Flame';

-- Passion Plus
update public.plans
set features = jsonb_build_array(
      'Everything in Starter Flame',
      'Connect with any 30 people you choose',
      '1 free 1-hour Boost to be seen first',
      '60 days to find the right person',
      'Advanced match insights'
    ),
    badge = 'MOST POPULAR',
    is_featured = true,
    updated_at = now()
where slug = 'passion-plus' or name = 'Passion Plus';

-- Eternal Bond
update public.plans
set features = jsonb_build_array(
      'Unlimited connections',
      'Everything in Passion Plus, including your free Boost',
      'Personal introductions by the MySoulmates team',
      'VIP support and relationship coach tips',
      'Free relationship and marriage coach ebook'
    ),
    badge = null,
    is_featured = false,
    updated_at = now()
where slug = 'eternal-bond' or name = 'Eternal Bond';

-- Only one featured card at a time.
update public.plans
set is_featured = false
where is_featured
  and slug <> 'passion-plus'
  and name <> 'Passion Plus';

-- ----------------------------------------------------------------------------
-- 8. Boost tables
-- ----------------------------------------------------------------------------
create table if not exists public.boost_packages (
  id uuid primary key default gen_random_uuid(),
  label text not null,
  duration_minutes integer not null check (duration_minutes between 15 and 43200),
  price_naira integer not null check (price_naira between 0 and 10000000),
  is_active boolean not null default true,
  sort_order integer not null default 0,
  badge_text text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

insert into public.boost_packages (label, duration_minutes, price_naira, is_active, sort_order, badge_text)
select * from (
  values
    ('1 hour', 60, 300, true, 1, null::text),
    ('2 hours', 120, 500, true, 2, null::text),
    ('5 hours', 300, 1000, true, 3, 'Best value')
) as seed(label, duration_minutes, price_naira, is_active, sort_order, badge_text)
where not exists (select 1 from public.boost_packages);

alter table public.boost_packages enable row level security;

drop policy if exists "members read active boost packages" on public.boost_packages;
create policy "members read active boost packages"
  on public.boost_packages for select
  to authenticated
  using (is_active or public.is_admin());

revoke all on public.boost_packages from anon;
grant select on public.boost_packages to authenticated;

create table if not exists public.boosts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  package_id uuid references public.boost_packages (id) on delete set null,
  starts_at timestamptz not null default now(),
  ends_at timestamptz not null,
  source text not null check (source in ('paid', 'free_plan', 'admin')),
  amount_naira integer not null default 0,
  payment_ref uuid,
  status text not null default 'active' check (status in ('active', 'ended', 'cancelled')),
  created_at timestamptz not null default now(),
  ended_at timestamptz
);

create unique index if not exists boosts_payment_ref_key
  on public.boosts (payment_ref) where payment_ref is not null;

create index if not exists boosts_active_idx
  on public.boosts (status, ends_at desc);

create index if not exists boosts_user_idx
  on public.boosts (user_id, created_at desc);

alter table public.boosts enable row level security;

drop policy if exists "members read own boosts" on public.boosts;
create policy "members read own boosts"
  on public.boosts for select
  to authenticated
  using (user_id = (select auth.uid()) or public.is_admin());

revoke all on public.boosts from anon;
grant select on public.boosts to authenticated;

create table if not exists public.boost_credits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  minutes integer not null check (minutes between 15 and 43200),
  source text not null default 'plan' check (source in ('plan', 'admin', 'promo')),
  expires_at timestamptz,
  /** Which plan period granted it: one credit per period, never two. */
  plan_period_start timestamptz,
  /** The exact plan payment that bought the period. A renewal is a new id. */
  plan_payment_id uuid references public.payments (id) on delete set null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

create unique index if not exists boost_credits_plan_period_key
  on public.boost_credits (user_id, source, plan_period_start)
  where plan_period_start is not null;

create unique index if not exists boost_credits_plan_payment_key
  on public.boost_credits (user_id, plan_payment_id)
  where plan_payment_id is not null;

create index if not exists boost_credits_open_idx
  on public.boost_credits (user_id, used_at);

alter table public.boost_credits enable row level security;

drop policy if exists "members read own boost credits" on public.boost_credits;
create policy "members read own boost credits"
  on public.boost_credits for select
  to authenticated
  using (user_id = (select auth.uid()) or public.is_admin());

revoke all on public.boost_credits from anon;
grant select on public.boost_credits to authenticated;

create table if not exists public.boost_purchases (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  package_id uuid references public.boost_packages (id) on delete set null,
  package_label text not null,
  duration_minutes integer not null,
  amount_naira numeric(12, 2) not null,
  currency text not null default 'NGN',
  status text not null default 'pending'
    check (status in ('pending', 'paid', 'failed', 'refunded')),
  payment_ref uuid,
  bachs_checkout_id text,
  checkout_url text,
  note text,
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  boost_granted_at timestamptz
);

create index if not exists boost_purchases_created_idx
  on public.boost_purchases (created_at desc);
create index if not exists boost_purchases_status_idx
  on public.boost_purchases (status, created_at desc);
create unique index if not exists boost_purchases_checkout_key
  on public.boost_purchases (bachs_checkout_id) where bachs_checkout_id is not null;

alter table public.boost_purchases enable row level security;

drop policy if exists "members read own boost purchases" on public.boost_purchases;
create policy "members read own boost purchases"
  on public.boost_purchases for select
  to authenticated
  using (user_id = (select auth.uid()) or public.is_admin());

revoke all on public.boost_purchases from anon;
grant select on public.boost_purchases to authenticated;

-- ----------------------------------------------------------------------------
-- 9. Notifications: two new types
-- ----------------------------------------------------------------------------
do $$
declare
  c record;
begin
  for c in
    select conname
    from pg_constraint
    where conrelid = 'public.notifications'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) like '%new_interest%'
  loop
    execute format('alter table public.notifications drop constraint %I', c.conname);
  end loop;

  alter table public.notifications add constraint notifications_type_check
    check (type in (
      'new_interest',
      'interest_accepted',
      'intro_request_received',
      'intro_approved',
      'admin_new_intro_request',
      'boost_started',
      'boost_ended'
    ));
end $$;

-- ----------------------------------------------------------------------------
-- 10. Boost helpers
-- ----------------------------------------------------------------------------
create or replace function public.boost_duration_label(p_minutes integer)
returns text
language sql
immutable
as $$
  select case
    when p_minutes is null or p_minutes <= 0 then '0 minutes'
    when p_minutes % 60 = 0 and p_minutes >= 60 then
      (p_minutes / 60)::text || case when p_minutes = 60 then ' hour' else ' hours' end
    when p_minutes > 60 then
      (p_minutes / 60)::text || 'h ' || (p_minutes % 60)::text || 'm'
    else p_minutes::text || ' minutes'
  end;
$$;

create or replace function public.ensure_plan_boost_credit()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_plan record;
  v_payment_id uuid;
  v_period timestamptz;
begin
  if v_uid is null then return; end if;

  select
    m.plan_name,
    m.paid_at,
    m.expires_at,
    pl.id as plan_id,
    coalesce(pl.free_boosts, 0) as free_boosts
  into v_plan
  from public.member_membership m
  join public.plans pl on pl.name = m.plan_name
  where m.active
  limit 1;

  if v_plan.plan_id is null or v_plan.free_boosts <= 0 then return; end if;

  -- The credit belongs to the individual plan payment that opened this period,
  -- so a renewal (a new payment) earns a new credit and a reload never does.
  -- Admin-granted memberships have no payment; they are keyed on their period.
  -- The membership view finds the payment either through the profile's lead or
  -- through the verified email on the session; match both here so the credit
  -- is always tied to the payment that bought the period.
  select pay.id into v_payment_id
  from public.payments pay
  left join public.leads l on l.id = pay.lead_id
  where pay.status = 'paid'
    and pay.plan_id = v_plan.plan_id
    and pay.paid_at is not null
    and pay.paid_at = v_plan.paid_at
    and (
      pay.lead_id = (select p.lead_id from public.profiles p where p.user_id = v_uid limit 1)
      or lower(l.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
    )
  order by pay.created_at desc
  limit 1;

  v_period := coalesce(v_plan.paid_at, v_plan.expires_at, clock_timestamp());

  -- Two screens can ask at once (dashboard card + Boost page), and two tabs can
  -- race: the unique indexes decide, and the loser simply continues.
  begin
    insert into public.boost_credits (
      user_id, minutes, source, expires_at, plan_period_start, plan_payment_id
    )
    select v_uid, 60 * v_plan.free_boosts, 'plan', v_plan.expires_at, v_period, v_payment_id
    where not exists (
      select 1 from public.boost_credits c
      where c.user_id = v_uid
        and c.source = 'plan'
        and (
          (v_payment_id is not null and c.plan_payment_id = v_payment_id)
          or (v_payment_id is null and c.plan_period_start = v_period)
        )
    );
  exception when unique_violation then
    null;
  end;
end;
$$;

revoke all on function public.ensure_plan_boost_credit() from public, anon, authenticated;

create or replace function public.my_boost_status()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_now timestamptz := clock_timestamp();
  v_boost public.boosts;
  v_ended public.boosts;
  v_credits jsonb;
  v_cheapest numeric;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  perform public.ensure_plan_boost_credit();

  for v_ended in
    update public.boosts
    set status = 'ended', ended_at = v_now
    where user_id = v_uid and status = 'active' and ends_at <= v_now
    returning *
  loop
    perform public.notify_user(
      v_uid,
      'boost_ended',
      'Your Boost has ended',
      'Your Boost has ended. Boost again?',
      null,
      null,
      '/boost'
    );
  end loop;

  select * into v_boost
  from public.boosts
  where user_id = v_uid and status = 'active' and ends_at > v_now
  order by ends_at desc
  limit 1;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', c.id,
        'minutes', c.minutes,
        'expires_at', c.expires_at
      )
      order by c.minutes asc, c.created_at asc
    ),
    '[]'::jsonb
  )
  into v_credits
  from public.boost_credits c
  where c.user_id = v_uid
    and c.used_at is null
    and (c.expires_at is null or c.expires_at > v_now);

  select min(price_naira) into v_cheapest from public.boost_packages where is_active;

  return jsonb_build_object(
    'server_now', v_now,
    'active', v_boost.id is not null,
    'boost_id', v_boost.id,
    'starts_at', v_boost.starts_at,
    'ends_at', v_boost.ends_at,
    'source', v_boost.source,
    'duration_minutes', case
      when v_boost.id is null then null
      else greatest(1, round(extract(epoch from (v_boost.ends_at - v_boost.starts_at)) / 60)::integer)
    end,
    'credits', v_credits,
    'free_boost_minutes', (
      select c.minutes from public.boost_credits c
      where c.user_id = v_uid and c.used_at is null
        and (c.expires_at is null or c.expires_at > v_now)
      order by c.minutes asc limit 1
    ),
    'cheapest_price_naira', coalesce(v_cheapest, 300)
  );
end;
$$;

revoke all on function public.my_boost_status() from public, anon;
grant execute on function public.my_boost_status() to authenticated;

create or replace function public.use_free_boost()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_now timestamptz := clock_timestamp();
  v_me public.profiles;
  v_credit public.boost_credits;
  v_boost public.boosts;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  select * into v_me from public.profiles where user_id = v_uid limit 1;
  if v_me.id is null then
    return jsonb_build_object('ok', false, 'error', 'profile_required');
  end if;

  if coalesce(array_length(v_me.photo_paths, 1), 0) = 0
     or coalesce(trim(v_me.bio), '') = '' then
    return jsonb_build_object('ok', false, 'error', 'boost_needs_complete_profile');
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_uid::text, 0));

  select * into v_credit
  from public.boost_credits c
  where c.user_id = v_uid
    and c.used_at is null
    and (c.expires_at is null or c.expires_at > v_now)
  order by c.minutes asc, c.created_at asc
  limit 1;

  if v_credit.id is null then
    return jsonb_build_object('ok', false, 'error', 'no_credit');
  end if;

  select * into v_boost
  from public.boosts
  where user_id = v_uid and status = 'active' and ends_at > v_now
  order by ends_at desc
  limit 1;

  if v_boost.id is not null then
    update public.boosts
    set ends_at = ends_at + make_interval(mins => v_credit.minutes)
    where id = v_boost.id;
  else
    insert into public.boosts (user_id, package_id, starts_at, ends_at, source, amount_naira, payment_ref, status)
    values (
      v_uid, null, v_now,
      v_now + make_interval(mins => v_credit.minutes),
      'free_plan', 0, null, 'active'
    );
  end if;

  update public.boost_credits set used_at = v_now where id = v_credit.id;

  perform public.notify_user(
    v_uid,
    'boost_started',
    'Your Boost is live',
    'Your Boost is live for ' || public.boost_duration_label(v_credit.minutes),
    null,
    null,
    '/boost'
  );

  return public.my_boost_status() || jsonb_build_object('ok', true, 'used_credit', true);
end;
$$;

revoke all on function public.use_free_boost() from public, anon;
grant execute on function public.use_free_boost() to authenticated;

-- Called by the Bachs webhook (service role) once a boost purchase is paid.
create or replace function public.grant_boost_from_purchase(p_purchase_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_purchase public.boost_purchases;
  v_package public.boost_packages;
  v_boost public.boosts;
  v_now timestamptz := clock_timestamp();
  v_me public.profiles;
begin
  select * into v_purchase from public.boost_purchases where id = p_purchase_id;
  if v_purchase.id is null then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;

  if exists (select 1 from public.boosts where payment_ref = v_purchase.id) then
    update public.boost_purchases
    set status = 'paid', paid_at = coalesce(paid_at, v_now)
    where id = v_purchase.id;
    return jsonb_build_object('ok', true, 'already', true);
  end if;

  select * into v_package from public.boost_packages where id = v_purchase.package_id;
  if v_package.id is null then
    return jsonb_build_object('ok', false, 'error', 'package_missing');
  end if;

  select * into v_me from public.profiles where user_id = v_purchase.user_id limit 1;

  select * into v_boost
  from public.boosts
  where user_id = v_purchase.user_id and status = 'active' and ends_at > v_now
  order by ends_at desc
  limit 1;

  if v_boost.id is not null then
    update public.boosts
    set ends_at = ends_at + make_interval(mins => v_package.duration_minutes),
        amount_naira = amount_naira + round(v_purchase.amount_naira)::integer,
        payment_ref = v_purchase.id
    where id = v_boost.id;
  else
    insert into public.boosts (
      user_id, package_id, starts_at, ends_at, source, amount_naira, payment_ref, status
    ) values (
      v_purchase.user_id, v_package.id, v_now,
      v_now + make_interval(mins => v_package.duration_minutes),
      'paid', round(v_purchase.amount_naira)::integer, v_purchase.id, 'active'
    );
  end if;

  update public.boost_purchases
  set status = 'paid', paid_at = v_now, boost_granted_at = v_now
  where id = v_purchase.id;

  perform public.notify_user(
    v_purchase.user_id,
    'boost_started',
    'Your Boost is live',
    'Your Boost is live for ' || public.boost_duration_label(v_package.duration_minutes),
    null,
    null,
    '/boost'
  );

  return jsonb_build_object(
    'ok', true,
    'already', false,
    'member', coalesce(v_me.full_name, 'Member')
  );
end;
$$;

revoke all on function public.grant_boost_from_purchase(uuid) from public, anon, authenticated;
grant execute on function public.grant_boost_from_purchase(uuid) to service_role;

-- ----------------------------------------------------------------------------
-- 11. Admin RPCs (the admin console keeps using its Supabase session)
-- ----------------------------------------------------------------------------
create or replace function public.admin_boost_packages()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  return coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'id', p.id,
        'label', p.label,
        'duration_minutes', p.duration_minutes,
        'price_ngn', p.price_naira,
        'is_active', p.is_active,
        'sort_order', p.sort_order,
        'badge_text', p.badge_text
      )
      order by p.sort_order asc, p.duration_minutes asc
    )
    from public.boost_packages p
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.admin_boost_packages() from public, anon;
grant execute on function public.admin_boost_packages() to authenticated;

create or replace function public.admin_save_boost_package(
  p_id uuid default null,
  p_label text default null,
  p_duration_minutes integer default null,
  p_price_naira integer default null,
  p_is_active boolean default true,
  p_sort_order integer default 0,
  p_badge_text text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_label text := nullif(trim(coalesce(p_label, '')), '');
  v_id uuid;
begin
  if not public.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  if v_label is null or char_length(v_label) > 40 then
    return jsonb_build_object('ok', false, 'error', 'invalid_label');
  end if;
  if p_duration_minutes is null or p_duration_minutes < 15 or p_duration_minutes > 43200 then
    return jsonb_build_object('ok', false, 'error', 'invalid_duration');
  end if;
  if p_price_naira is null or p_price_naira < 0 or p_price_naira > 10000000 then
    return jsonb_build_object('ok', false, 'error', 'invalid_price');
  end if;

  if p_id is null then
    insert into public.boost_packages (
      label, duration_minutes, price_naira, is_active, sort_order, badge_text
    ) values (
      v_label, p_duration_minutes, p_price_naira, coalesce(p_is_active, true),
      coalesce(p_sort_order, 0), nullif(trim(coalesce(p_badge_text, '')), '')
    )
    returning id into v_id;
  else
    update public.boost_packages
    set label = v_label,
        duration_minutes = p_duration_minutes,
        price_naira = p_price_naira,
        is_active = coalesce(p_is_active, true),
        sort_order = coalesce(p_sort_order, 0),
        badge_text = nullif(trim(coalesce(p_badge_text, '')), ''),
        updated_at = now()
    where id = p_id
    returning id into v_id;

    if v_id is null then
      return jsonb_build_object('ok', false, 'error', 'not_found');
    end if;
  end if;

  return jsonb_build_object('ok', true, 'id', v_id);
end;
$$;

revoke all on function public.admin_save_boost_package(uuid, text, integer, integer, boolean, integer, text) from public, anon;
grant execute on function public.admin_save_boost_package(uuid, text, integer, integer, boolean, integer, text) to authenticated;

create or replace function public.admin_delete_boost_package(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  -- Soft delete: past purchases still point at the package.
  update public.boost_packages set is_active = false, updated_at = now() where id = p_id;
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.admin_delete_boost_package(uuid) from public, anon;
grant execute on function public.admin_delete_boost_package(uuid) to authenticated;

create or replace function public.admin_boost_payments(
  p_from timestamptz default null,
  p_to timestamptz default null,
  p_search text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_search text := lower(nullif(trim(coalesce(p_search, '')), ''));
  v_rows jsonb;
  v_paid_total numeric;
  v_refunded_total numeric;
begin
  if not public.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', p.id,
        'member', coalesce(pr.full_name, 'Member'),
        'package_label', p.package_label,
        'duration_minutes', p.duration_minutes,
        'amount_naira', p.amount_naira,
        'status', p.status,
        'payment_ref', p.payment_ref,
        'created_at', p.created_at,
        'paid_at', p.paid_at
      )
      order by p.created_at desc
    ),
    '[]'::jsonb
  )
  into v_rows
  from public.boost_purchases p
  left join public.profiles pr on pr.user_id = p.user_id
  where (p_from is null or p.created_at >= p_from)
    and (p_to is null or p.created_at < p_to)
    and (
      v_search is null
      or lower(coalesce(pr.full_name, '')) like '%' || v_search || '%'
      or lower(p.package_label) like '%' || v_search || '%'
      or lower(coalesce(p.payment_ref::text, '')) like '%' || v_search || '%'
    );

  select
    coalesce(sum(case when status = 'paid' then amount_naira else 0 end), 0),
    coalesce(sum(case when status = 'refunded' then amount_naira else 0 end), 0)
  into v_paid_total, v_refunded_total
  from public.boost_purchases
  where (p_from is null or created_at >= p_from)
    and (p_to is null or created_at < p_to);

  return jsonb_build_object(
    'ok', true,
    'rows', v_rows,
    'paid_total', v_paid_total,
    'refunded_total', v_refunded_total
  );
end;
$$;

revoke all on function public.admin_boost_payments(timestamptz, timestamptz, text) from public, anon;
grant execute on function public.admin_boost_payments(timestamptz, timestamptz, text) to authenticated;

create or replace function public.admin_active_boosts()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now timestamptz := clock_timestamp();
begin
  if not public.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  return coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'id', b.id,
        'member', coalesce(p.full_name, 'Member'),
        'state_of_residence', p.state_of_residence,
        'source', b.source,
        'starts_at', b.starts_at,
        'ends_at', b.ends_at,
        'minutes_left', greatest(0, round(extract(epoch from (b.ends_at - v_now)) / 60)::integer)
      )
      order by b.ends_at desc
    )
    from public.boosts b
    left join public.profiles p on p.user_id = b.user_id
    where b.status = 'active' and b.ends_at > v_now
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.admin_active_boosts() from public, anon;
grant execute on function public.admin_active_boosts() to authenticated;

-- Free boosts a member holds but has not spent yet (plan perks, promo).
create or replace function public.admin_boost_credits()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now timestamptz := clock_timestamp();
begin
  if not public.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  return coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'id', c.id,
        'member', coalesce(p.full_name, 'Member'),
        'state_of_residence', p.state_of_residence,
        'minutes', c.minutes,
        'source', c.source,
        'expires_at', c.expires_at,
        'created_at', c.created_at
      )
      order by c.created_at desc
    )
    from public.boost_credits c
    left join public.profiles p on p.user_id = c.user_id
    where c.used_at is null
      and (c.expires_at is null or c.expires_at > v_now)
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.admin_boost_credits() from public, anon;
grant execute on function public.admin_boost_credits() to authenticated;

create or replace function public.admin_find_member(p_search text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_search text := nullif(trim(coalesce(p_search, '')), '');
begin
  if not public.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  if v_search is null then
    return '[]'::jsonb;
  end if;

  return coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'id', p.id,
        'full_name', p.full_name,
        'state_of_residence', p.state_of_residence,
        'free_boosts_available', p.free_boosts_available
      )
      order by p.full_name asc
    )
    from (
      select
        pr.id,
        pr.full_name,
        pr.state_of_residence,
        (
          select count(*)::integer
          from public.boost_credits c
          where c.user_id = pr.user_id
            and c.used_at is null
            and (c.expires_at is null or c.expires_at > clock_timestamp())
        ) as free_boosts_available
      from public.profiles pr
      where pr.user_id is not null
        and pr.full_name ilike '%' || v_search || '%'
      order by pr.full_name asc
      limit 10
    ) p
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.admin_find_member(text) from public, anon;
grant execute on function public.admin_find_member(text) to authenticated;

create or replace function public.admin_end_boost(p_boost_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_boost public.boosts;
  v_now timestamptz := clock_timestamp();
begin
  if not public.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select * into v_boost from public.boosts where id = p_boost_id;
  if v_boost.id is null then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;

  update public.boosts
  set status = 'ended', ends_at = v_now, ended_at = v_now
  where id = v_boost.id;

  perform public.notify_user(
    v_boost.user_id,
    'boost_ended',
    'Your Boost has ended',
    'Your Boost has ended. Boost again?',
    null,
    null,
    '/boost'
  );

  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.admin_end_boost(uuid) from public, anon;
grant execute on function public.admin_end_boost(uuid) to authenticated;

create or replace function public.admin_grant_boost(p_profile_id uuid, p_minutes integer)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me public.profiles;
  v_now timestamptz := clock_timestamp();
  v_boost public.boosts;
begin
  if not public.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  if p_minutes is null or p_minutes < 15 or p_minutes > 43200 then
    return jsonb_build_object('ok', false, 'error', 'invalid_duration');
  end if;

  select * into v_me from public.profiles where id = p_profile_id;
  if v_me.id is null or v_me.user_id is null then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;

  select * into v_boost
  from public.boosts
  where user_id = v_me.user_id and status = 'active' and ends_at > v_now
  order by ends_at desc
  limit 1;

  if v_boost.id is not null then
    update public.boosts
    set ends_at = ends_at + make_interval(mins => p_minutes)
    where id = v_boost.id;
  else
    insert into public.boosts (user_id, package_id, starts_at, ends_at, source, amount_naira, payment_ref, status)
    values (
      v_me.user_id, null, v_now,
      v_now + make_interval(mins => p_minutes),
      'admin', 0, null, 'active'
    );
  end if;

  perform public.notify_user(
    v_me.user_id,
    'boost_started',
    'Your Boost is live',
    'Your Boost is live for ' || public.boost_duration_label(p_minutes),
    null,
    null,
    '/boost'
  );

  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.admin_grant_boost(uuid, integer) from public, anon;
grant execute on function public.admin_grant_boost(uuid, integer) to authenticated;

-- The admin Plans form saves the plan through admin-api; this keeps the
-- free-boost count editable without another edge-function deploy.
create or replace function public.admin_set_plan_free_boosts(p_plan_id uuid, p_free_boosts integer)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  if p_free_boosts is null or p_free_boosts < 0 or p_free_boosts > 20 then
    return jsonb_build_object('ok', false, 'error', 'invalid_free_boosts');
  end if;

  update public.plans
  set free_boosts = p_free_boosts, updated_at = now()
  where id = p_plan_id;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;

  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.admin_set_plan_free_boosts(uuid, integer) from public, anon;
grant execute on function public.admin_set_plan_free_boosts(uuid, integer) to authenticated;

-- ----------------------------------------------------------------------------
-- 12. Let the free-boost column travel with the public plan read
-- ----------------------------------------------------------------------------
grant select (free_boosts) on public.plans to anon, authenticated;
