-- ============================================================================
-- "Intention" — what a member is looking for
--
-- Additive only: one new table, one new nullable column on profiles, one app
-- setting, new functions, and rewritten *wrappers* around existing RPCs that
-- only add a tag to the card they already returned. No column, policy or row
-- that members depend on is dropped or rewritten.
--
--   * public.intentions                     — the admin-managed list (hides, never deletes)
--   * public.profiles.intention_id          — the member's choice (null = no tag)
--   * public.intention_options()            — the member picker (active rows only)
--   * public.set_my_intention(uuid)         — save the member's choice
--   * public.intention_filter_counts(text)  — Discover sheet live counts
--   * public.intention_feed(uuid, text)     — the Discover grid for one choice
--   * admin_intentions_overview()           — admin list + members per choice
--   * admin_save_intention(...)             — add / rename / emoji / order
--   * admin_set_intention_active(uuid,bool) — remove (hide) / put back
--   * admin_reorder_intentions(uuid[])      — reorder
--   * admin_set_intention_feature(bool)     — master on/off knob
--
-- The feature switch lives in app_settings as 'intention_feature' (default on).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. The list
-- ----------------------------------------------------------------------------
create table if not exists public.intentions (
  id uuid primary key default gen_random_uuid(),
  label text not null,
  emoji text not null default '💍',
  sort_order integer not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

insert into public.intentions (label, emoji, sort_order)
select seed.label, seed.emoji, seed.sort_order
from (values
  ('Ready for marriage', '💍', 10),
  ('Serious relationship', '❤️', 20),
  ('Taking it slow', '🌱', 30),
  ('Open to connect', '🤝', 40),
  ('Open to long-distance', '🌍', 50)
) as seed(label, emoji, sort_order)
where not exists (select 1 from public.intentions);

-- Rows are read only through the functions below.
alter table public.intentions enable row level security;
revoke all on table public.intentions from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 2. The member's choice (null = no tag, which is valid for old members)
-- ----------------------------------------------------------------------------
alter table public.profiles
  add column if not exists intention_id uuid references public.intentions(id) on delete restrict;

create index if not exists profiles_intention_idx on public.profiles(intention_id);

-- ----------------------------------------------------------------------------
-- 3. The master switch, on by default
-- ----------------------------------------------------------------------------
insert into public.app_settings (key, value)
values ('intention_feature', 'on')
on conflict (key) do nothing;

-- ----------------------------------------------------------------------------
-- 4. Helpers
-- ----------------------------------------------------------------------------
create or replace function public.intention_enabled()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select lower(btrim(value)) = 'on' from public.app_settings where key = 'intention_feature'),
    true
  );
$$;

revoke all on function public.intention_enabled() from public, anon;
grant execute on function public.intention_enabled() to authenticated;

create or replace function public.intention_tag(p_profile_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object('id', i.id, 'label', i.label, 'emoji', i.emoji)
  from public.profiles p
  join public.intentions i on i.id = p.intention_id
  where p.id = p_profile_id;
$$;

revoke all on function public.intention_tag(uuid) from public, anon;
grant execute on function public.intention_tag(uuid) to authenticated;

-- ----------------------------------------------------------------------------
-- 5. Member reads and writes
-- ----------------------------------------------------------------------------
create or replace function public.intention_options()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  if not public.intention_enabled() then
    return jsonb_build_object('enabled', false, 'options', '[]'::jsonb);
  end if;

  return jsonb_build_object(
    'enabled', true,
    -- The member's own tag, even if its choice is hidden in the list.
    'mine', public.intention_tag((select p.id from public.profiles p where p.user_id = auth.uid() limit 1)),
    'options', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', i.id,
          'label', i.label,
          'emoji', i.emoji,
          'sort_order', i.sort_order
        )
        order by i.sort_order, i.label
      )
      from public.intentions i
      where i.active
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.intention_options() from public, anon;
grant execute on function public.intention_options() to authenticated;

create or replace function public.set_my_intention(p_intention_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_me public.profiles;
  v_row public.intentions;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  if not public.intention_enabled() then
    raise exception 'intention_disabled' using errcode = '22023';
  end if;

  select * into v_me from public.profiles where user_id = v_uid limit 1;
  if v_me.id is null then
    raise exception 'profile_required' using errcode = '22023';
  end if;

  if p_intention_id is null then
    raise exception 'intention_required' using errcode = '22023';
  end if;

  select * into v_row from public.intentions where id = p_intention_id;
  if v_row.id is null then
    raise exception 'intention_not_found' using errcode = '22023';
  end if;

  -- A hidden choice is not offered anywhere; only a no-op keeps it.
  if not v_row.active and v_me.intention_id is distinct from v_row.id then
    raise exception 'intention_unavailable' using errcode = '22023';
  end if;

  update public.profiles
     set intention_id = v_row.id
   where user_id = v_uid;

  return jsonb_build_object(
    'ok', true,
    'intention', jsonb_build_object('id', v_row.id, 'label', v_row.label, 'emoji', v_row.emoji)
  );
end;
$$;

revoke all on function public.set_my_intention(uuid) from public, anon;
grant execute on function public.set_my_intention(uuid) to authenticated;

create or replace function public.intention_filter_counts(p_state text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_me public.profiles;
  v_state text := nullif(btrim(coalesce(p_state, '')), '');
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  if not public.intention_enabled() then
    return '[]'::jsonb;
  end if;

  -- "Other locations (all)" is the feed's own sentinel, not a state name.
  if v_state = '__all__' then
    v_state := null;
  end if;

  select * into v_me from public.profiles where user_id = v_uid limit 1;
  if v_me.id is null then
    raise exception 'profile_required' using errcode = '22023';
  end if;

  return coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'id', i.id,
        'label', i.label,
        'emoji', i.emoji,
        'count', (
          select count(*)
          from public.profiles p
          where p.intention_id = i.id
            and p.id <> v_me.id
            and p.gender <> v_me.gender
            and p.status in ('submitted', 'pending', 'approved')
            and p.consent_sharing is true
            and p.submitted_at is not null
            and not public.members_blocked(v_me.id, p.id)
            and (
              v_state is null
              or public.mate_state_key(p.state_of_residence) = public.mate_state_key(v_state)
            )
        )
      )
      order by i.sort_order, i.label
    )
    from public.intentions i
    where i.active
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.intention_filter_counts(text) from public, anon;
grant execute on function public.intention_filter_counts(text) to authenticated;

create or replace function public.intention_feed(
  p_intention_id uuid,
  p_state text default null,
  p_limit integer default 200
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_me public.profiles;
  v_used integer := 0;
  v_allowance integer := 0;
  v_state text := nullif(btrim(coalesce(p_state, '')), '');
  v_limit integer := least(greatest(coalesce(p_limit, 200), 1), 400);
  v_online_enabled boolean := false;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  if not public.intention_enabled() then
    return '[]'::jsonb;
  end if;

  if v_state = '__all__' then
    v_state := null;
  end if;

  select * into v_me from public.profiles where user_id = v_uid limit 1;
  if v_me.id is null then
    raise exception 'profile_required' using errcode = '22023';
  end if;

  select used, allowance into v_used, v_allowance from public.member_allowance;
  v_used := coalesce(v_used, 0);
  v_allowance := coalesce(v_allowance, 0);

  select (value = 'true') into v_online_enabled
    from public.app_settings where key = 'show_online_status_to_members';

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
        'gift', false,
        'opened', s.is_opened,
        'boosted', s.is_boosted,
        'verified', s.verified,
        'unlocked', (s.is_opened or v_used < v_allowance),
        'online', (
          coalesce(v_online_enabled, false)
          and s.last_seen_at is not null
          and s.last_seen_at > now() - interval '2 minutes'
        ),
        'intention', jsonb_build_object('id', i.id, 'label', i.label, 'emoji', i.emoji)
      )
      order by s.is_boosted desc, s.verified desc, s.submitted_at desc, s.id desc
    )
    from (
      select
        p.*,
        public.member_has_badge(p.user_id) as verified,
        exists (
          select 1 from public.member_unlocks u
          where u.user_id = v_uid and u.profile_id = p.id
        ) or exists (
          select 1 from public.member_connections c
          where c.user_id = v_uid and c.profile_id = p.id
        ) as is_opened,
        exists (
          select 1 from public.boosts b
          where b.user_id = p.user_id
            and b.status = 'active'
            and b.starts_at <= now()
            and b.ends_at > now()
        ) as is_boosted
      from public.profiles p
      join public.intentions i on i.id = p.intention_id and i.active
      where p.intention_id = p_intention_id
        and p.id <> v_me.id
        and p.gender <> v_me.gender
        and p.status in ('submitted', 'pending', 'approved')
        and p.consent_sharing is true
        and p.submitted_at is not null
        and not public.members_blocked(v_me.id, p.id)
        and (
          v_state is null
          or public.mate_state_key(p.state_of_residence) = public.mate_state_key(v_state)
        )
      order by p.submitted_at desc
      limit v_limit
    ) s
    join public.intentions i on i.id = s.intention_id
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.intention_feed(uuid, text, integer) from public, anon;
grant execute on function public.intention_feed(uuid, text, integer) to authenticated;

-- ----------------------------------------------------------------------------
-- 6. The tag on cards and on the full profile
--
-- The existing RPCs keep their bodies: only the outer wrapper gains the tag, so
-- the ranking, the paywall flags and the visibility rules stay exactly as they
-- are today.
-- ----------------------------------------------------------------------------
create or replace function public.mate_feed_ranked(
  p_state text,
  p_limit integer,
  p_verified_only boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cards jsonb;
  v_tagged boolean := public.intention_enabled();
begin
  perform public.assert_member_access();
  v_cards := public.mate_feed_ranked_impl(p_state, p_limit, p_verified_only);

  return coalesce((
    select jsonb_agg(
      case
        when v_tagged and t.tag is not null then entry.card || jsonb_build_object('intention', t.tag)
        else entry.card
      end
      order by entry.boosted desc, entry.plan_rank desc, entry.position
    )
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
    left join lateral (
      select public.intention_tag((entry.card ->> 'id')::uuid) as tag
    ) t on true
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.mate_feed_ranked(text, integer, boolean) from public, anon;
grant execute on function public.mate_feed_ranked(text, integer, boolean) to authenticated;

create or replace function public.search_mates(
  p_min_age integer,
  p_max_age integer,
  p_states text[],
  p_genotypes text[],
  p_religion text,
  p_keywords text,
  p_limit integer,
  p_verified_only boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cards jsonb;
  v_tagged boolean := public.intention_enabled();
begin
  perform public.assert_member_access();
  v_cards := public.search_mates_impl(
    p_min_age, p_max_age, p_states, p_genotypes,
    p_religion, p_keywords, p_limit, p_verified_only
  );

  if not v_tagged then
    return coalesce(v_cards, '[]'::jsonb);
  end if;

  return coalesce((
    select jsonb_agg(
      case
        when t.tag is not null then c.card || jsonb_build_object('intention', t.tag)
        else c.card
      end
      order by c.position
    )
    from jsonb_array_elements(coalesce(v_cards, '[]'::jsonb))
      with ordinality as c(card, position)
    left join lateral (
      select public.intention_tag((c.card ->> 'id')::uuid) as tag
    ) t on true
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.search_mates(integer, integer, text[], text[], text, text, integer, boolean) from public, anon;
grant execute on function public.search_mates(integer, integer, text[], text[], text, text, integer, boolean) to authenticated;

-- The full profile: move the current body aside once, then wrap it.
do $$
begin
  if to_regprocedure('public.member_mate_detail(uuid)') is not null
     and to_regprocedure('public.member_mate_detail_core(uuid)') is null then
    alter function public.member_mate_detail(uuid) rename to member_mate_detail_core;
  end if;
end $$;

revoke all on function public.member_mate_detail_core(uuid) from public, anon, authenticated;

create or replace function public.member_mate_detail(p_profile_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_detail jsonb;
  v_tag jsonb;
begin
  v_detail := public.member_mate_detail_core(p_profile_id);

  if not public.intention_enabled() then
    return v_detail;
  end if;

  v_tag := public.intention_tag(p_profile_id);
  if v_tag is null then
    return v_detail;
  end if;

  return v_detail || jsonb_build_object('intention', v_tag);
end;
$$;

revoke all on function public.member_mate_detail(uuid) from public, anon;
grant execute on function public.member_mate_detail(uuid) to authenticated;

-- ----------------------------------------------------------------------------
-- 7. Admin console: the list, the order, the hiding and the knob
-- ----------------------------------------------------------------------------
create or replace function public.admin_intentions_overview()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_enabled boolean;
begin
  perform public.assert_admin();

  select coalesce(lower(btrim(value)) = 'on', true)
    into v_enabled
    from public.app_settings where key = 'intention_feature';

  return jsonb_build_object(
    'enabled', coalesce(v_enabled, true),
    'rows', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', i.id,
          'label', i.label,
          'emoji', i.emoji,
          'sort_order', i.sort_order,
          'active', i.active,
          'members', (select count(*) from public.profiles p where p.intention_id = i.id)
        )
        order by i.sort_order, i.label
      )
      from public.intentions i
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.admin_intentions_overview() from public, anon;
grant execute on function public.admin_intentions_overview() to authenticated;

create or replace function public.admin_save_intention(
  p_id uuid,
  p_label text,
  p_emoji text,
  p_sort_order integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_label text := btrim(coalesce(p_label, ''));
  v_emoji text := btrim(coalesce(p_emoji, ''));
  v_order integer := p_sort_order;
  v_row public.intentions;
begin
  perform public.assert_admin();

  if v_label = '' then
    raise exception 'intention_label_required' using errcode = '22023';
  end if;

  if v_emoji = '' then
    v_emoji := '💍';
  end if;

  if v_order is null then
    select coalesce(max(sort_order), 0) + 10 into v_order from public.intentions;
  end if;

  if p_id is null then
    insert into public.intentions (label, emoji, sort_order)
    values (v_label, v_emoji, v_order)
    returning * into v_row;
  else
    update public.intentions
       set label = v_label,
           emoji = v_emoji,
           sort_order = v_order,
           updated_at = now()
     where id = p_id
     returning * into v_row;
  end if;

  if v_row.id is null then
    raise exception 'intention_not_found' using errcode = '22023';
  end if;

  return jsonb_build_object(
    'ok', true,
    'row', jsonb_build_object(
      'id', v_row.id,
      'label', v_row.label,
      'emoji', v_row.emoji,
      'sort_order', v_row.sort_order,
      'active', v_row.active
    )
  );
end;
$$;

revoke all on function public.admin_save_intention(uuid, text, text, integer) from public, anon;
grant execute on function public.admin_save_intention(uuid, text, text, integer) to authenticated;

create or replace function public.admin_set_intention_active(p_id uuid, p_active boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.assert_admin();

  -- Hiding keeps the row and every member's choice; it only leaves the pickers
  -- and the Discover filter.
  update public.intentions
     set active = coalesce(p_active, true),
         updated_at = now()
   where id = p_id;

  if not found then
    raise exception 'intention_not_found' using errcode = '22023';
  end if;

  return jsonb_build_object('ok', true, 'active', coalesce(p_active, true));
end;
$$;

revoke all on function public.admin_set_intention_active(uuid, boolean) from public, anon;
grant execute on function public.admin_set_intention_active(uuid, boolean) to authenticated;

create or replace function public.admin_reorder_intentions(p_ids uuid[])
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_position integer := 0;
begin
  perform public.assert_admin();

  foreach v_id in array coalesce(p_ids, '{}'::uuid[]) loop
    v_position := v_position + 1;
    update public.intentions
       set sort_order = v_position * 10,
           updated_at = now()
     where id = v_id;
  end loop;

  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.admin_reorder_intentions(uuid[]) from public, anon;
grant execute on function public.admin_reorder_intentions(uuid[]) to authenticated;

create or replace function public.admin_set_intention_feature(p_enabled boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.assert_admin();

  insert into public.app_settings (key, value, updated_at, updated_by)
  values (
    'intention_feature',
    case when coalesce(p_enabled, true) then 'on' else 'off' end,
    now(),
    auth.uid()::text
  )
  on conflict (key) do update
    set value = excluded.value,
        updated_at = now(),
        updated_by = excluded.updated_by;

  return jsonb_build_object('ok', true, 'enabled', coalesce(p_enabled, true));
end;
$$;

revoke all on function public.admin_set_intention_feature(boolean) from public, anon;
grant execute on function public.admin_set_intention_feature(boolean) to authenticated;
