-- ============================================================================
-- "Find my match": compatibility ranking over the visible pool
--
-- Members asked for a single action that returns the few people who best fit
-- them instead of scanning the feed. The score uses only data both profiles
-- carry — state of residence / origin, genotype, faith, denomination and age —
-- plus any filters the member set in the search panel as soft preferences.
--
-- Additive only: one helper + one function; nothing existing is changed.
-- The paywall is untouched: `unlocked` follows the same quota/gift rule the
-- feed and search use, and genotype is still returned only for unlocked cards.
-- ============================================================================

-- Genotype compatibility, the way Nigerian couples are actually advised:
-- one AA partner removes sickle-cell risk, while two carriers (AS/AS), any
-- SS pairing or two C carriers are riskier couples. Unknown values score 0 so
-- a missing field never decides a match.
create or replace function public.mate_genotype_score(p_mine text, p_theirs text)
returns integer
language sql
immutable
as $$
  select case
    when coalesce(trim(p_mine), '') = '' or coalesce(trim(p_theirs), '') = '' then 0
    when upper(trim(p_mine)) not in ('AA', 'AS', 'SS', 'AC', 'SC')
      or upper(trim(p_theirs)) not in ('AA', 'AS', 'SS', 'AC', 'SC') then 0
    when upper(trim(p_mine)) = 'AA' or upper(trim(p_theirs)) = 'AA' then 28
    when upper(trim(p_mine)) like '%S%' and upper(trim(p_theirs)) like '%S%' then -40
    when upper(trim(p_mine)) like '%C%' and upper(trim(p_theirs)) like '%C%' then -24
    else -20
  end;
$$;

revoke all on function public.mate_genotype_score(text, text) from public, anon;
grant execute on function public.mate_genotype_score(text, text) to authenticated;

-- ----------------------------------------------------------------------------
-- The ranked shortlist
--
-- Scoring (higher fits better):
--   lives in the caller's state ...................... +40
--   from the caller's state of residence ............. +12
--   genotype-safe pairing (either partner AA) ........ +28
--   same faith ....................................... +14
--   same denomination ................................  +6
--   age closeness (same age +14, fades to 0 at 14y) ... 0..14
--   matches a location filter ........................ +30
--   matches a genotype filter ........................ +18
--   inside the chosen age range ...................... +12 / outside  -10
-- Likely incompatibility is penalised rather than filtered, so the member
-- still sees people and the reasons explain the order.
-- ----------------------------------------------------------------------------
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
  v_active boolean := false;
  v_allowance integer := 4;
  v_used integer := 0;
  v_limit integer := least(greatest(coalesce(p_limit, 4), 1), 12);
  v_pref_state text := nullif(trim(coalesce(p_state, '')), '');
  v_pref_genotype text := nullif(upper(trim(coalesce(p_genotype, ''))), '');
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  select * into v_me from public.profiles where user_id = v_uid limit 1;
  if v_me.id is null then
    raise exception 'profile_required' using errcode = '22023';
  end if;

  select coalesce(active, false), allowance, used
  into v_active, v_allowance, v_used
  from public.member_allowance;

  v_active := coalesce(v_active, false);
  v_allowance := coalesce(v_allowance, 4);
  v_used := coalesce(v_used, 0);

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
        'unlocked', s.unlocked,
        'genotype', case when s.unlocked then s.genotype end
      )
      order by s.score desc, s.submitted_at desc, s.id desc
    )
    from (
      select
        r.*,
        exists (
          select 1 from public.member_unlocks u
          where u.user_id = v_uid and u.profile_id = r.id
        ) as opened,
        case
          when v_active then (
            exists (
              select 1 from public.member_unlocks u
              where u.user_id = v_uid and u.profile_id = r.id
            )
            or v_used < v_allowance
          )
          else (
            (
              select count(*)
              from public.profiles q
              where q.gender <> v_me.gender
                and q.status in ('submitted', 'pending', 'approved')
                and q.consent_sharing is true
                and q.submitted_at is not null
                and (q.submitted_at, q.id) > (r.submitted_at, r.id)
            ) < 4
          )
        end as unlocked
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
          ), '[]'::jsonb) as reasons
        from public.profiles c
        where c.id <> v_me.id
          and c.gender <> v_me.gender
          and c.status in ('submitted', 'pending', 'approved')
          and c.consent_sharing is true
          and c.submitted_at is not null
        order by score desc, c.submitted_at desc, c.id desc
        limit v_limit
      ) r
    ) s
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.mate_match(integer, text, text, integer, integer) from public, anon;
grant execute on function public.mate_match(integer, text, text, integer, integer) to authenticated;
