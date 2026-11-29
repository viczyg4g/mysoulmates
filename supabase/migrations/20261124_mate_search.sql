-- ============================================================================
-- Mate search
--
-- Members can search the discovery pool by age, location, genotype, faith and
-- free text instead of only browsing newest-first. Additive only: `profiles`,
-- `mate_cards` and `member_mate_detail` are untouched.
--
-- Rules preserved:
--   * the caller only ever sees the opposite gender;
--   * the same visibility predicate as `mate_cards` / `member_mate_detail`
--     (status, consent, submitted_at);
--   * the paywall is unchanged — a card is `unlocked` only when its global
--     rank (newest first) is inside the caller's allowance, exactly the rank
--     `member_mate_detail` uses. Genotype is a paid field, so it is returned
--     only for unlocked cards even when the search filtered on it.
-- ============================================================================

-- Location values were collected through different forms over the years, so the
-- same place is stored as 'Abuja', 'FCT', 'Fct Abuja' or 'Abuja Fct'. Search
-- compares this normalised key instead of the raw text, and folds the city of
-- Ibadan (typed by members, stored in the state column) into Oyo.
create or replace function public.mate_state_key(p_value text)
returns text
language sql
immutable
as $$
  select case
    when key in ('abuja', 'fct', 'fctabuja', 'abujafct') then 'fctabuja'
    when key in ('ibadan', 'oyo') then 'oyo'
    else key
  end
  from (
    select regexp_replace(lower(coalesce(trim(p_value), '')), '[^a-z]', '', 'g') as key
  ) as normalised;
$$;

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
  v_allowance integer;
  v_keywords text[];
  v_limit integer := least(greatest(coalesce(p_limit, 60), 1), 120);
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  select * into v_me from public.profiles where user_id = v_uid limit 1;
  if v_me.id is null then
    raise exception 'profile_required' using errcode = '22023';
  end if;

  select case
    when exists (select 1 from public.member_membership where active)
      then coalesce((select match_limit from public.member_membership where active), 2147483647)
    else 4
  end
  into v_allowance;

  if coalesce(trim(p_keywords), '') <> '' then
    select array_agg(lower(token))
    into v_keywords
    from unnest(regexp_split_to_array(trim(p_keywords), '\s+')) as token
    where length(trim(token)) > 1;
  end if;

  return coalesce((
    select jsonb_agg(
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
        'unlocked', r.rank < v_allowance,
        'genotype', case when r.rank < v_allowance then r.genotype end
      )
      order by r.submitted_at desc, r.id desc
    )
    from (
      select
        p.*,
        (
          select count(*)
          from public.profiles q
          where q.gender <> v_me.gender
            and q.status in ('submitted', 'pending', 'approved')
            and q.consent_sharing is true
            and q.submitted_at is not null
            and (q.submitted_at, q.id) > (p.submitted_at, p.id)
        ) as rank
      from public.profiles p
      where p.id <> v_me.id
        and p.gender <> v_me.gender
        and p.status in ('submitted', 'pending', 'approved')
        and p.consent_sharing is true
        and p.submitted_at is not null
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
      order by p.submitted_at desc, p.id desc
      limit v_limit
    ) as r
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.search_mates(integer, integer, text[], text[], text, text, integer) from public, anon;
grant execute on function public.search_mates(integer, integer, text[], text[], text, text, integer) to authenticated;
