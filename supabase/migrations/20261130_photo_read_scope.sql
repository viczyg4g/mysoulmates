-- Corrects the photo read rule from 20261129.
--
-- Most profiles predate self-service accounts (no `user_id`) and store photos
-- under paths that are not `<user_id>/...`. Matching the path's first folder to
-- a user therefore hid the majority of member photos. The rule below matches
-- the file against the profile that references it instead, which works for both
-- new and legacy rows, and still limits reads to the members a caller may
-- actually meet in discovery.

create index if not exists profiles_photo_paths_gin
  on public.profiles using gin (photo_paths);

create or replace function public.member_can_read_photo(p_name text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.profiles p
    join public.profiles me on me.user_id = auth.uid()
    where p.photo_paths @> array[p_name]
      -- Legacy profiles have no login, so they can never be "me".
      and (p.user_id is null or p.user_id <> auth.uid())
      and p.gender is distinct from me.gender
      and p.status in ('submitted', 'pending', 'approved')
      and p.consent_sharing is true
      and p.submitted_at is not null
  );
$$;

revoke all on function public.member_can_read_photo(text) from public, anon;
grant execute on function public.member_can_read_photo(text) to authenticated;
