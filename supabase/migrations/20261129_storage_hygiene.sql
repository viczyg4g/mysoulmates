-- Storage hygiene and photo privacy for member photos.
--
-- Additive only: adds one policy, one read helper and tightens bucket limits.
-- Nothing members can already do stops working. Uploads are decoded, resized
-- and re-encoded in the browser first, so an object never approaches the cap.

-- 1. A member may delete files inside their own folder, so replacing a photo
--    or deleting the account leaves the bucket clean instead of accumulating
--    orphans that are still billed for.
drop policy if exists "members delete own photos" on storage.objects;
create policy "members delete own photos"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'profile-photos'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- 2. Photo reads follow the same rule as the discovery feed instead of "any
--    signed-in member may read any photo". `security definer` is required
--    because members cannot select other members' rows in `public.profiles`.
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
    where p.user_id::text = (storage.foldername(p_name))[1]
      and p.user_id is not null
      and p.user_id <> auth.uid()
      and p.gender <> me.gender
      and p.status in ('submitted', 'pending', 'approved')
      and p.consent_sharing is true
      and p.submitted_at is not null
  );
$$;

revoke all on function public.member_can_read_photo(text) from public, anon;
grant execute on function public.member_can_read_photo(text) to authenticated;

drop policy if exists "members read matched photos" on storage.objects;
create policy "members read matched photos"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'profile-photos'
    and (
      (storage.foldername(name))[1] = auth.uid()::text
      or public.member_can_read_photo(name)
    )
  );

-- 3. Keep the bucket private and bounded. Photos are only ever served through
--    short-lived signed URLs, so a private bucket is what the app already
--    expects; the size and type caps stop a crafted request from storing
--    arbitrary large files.
update storage.buckets
   set public = false,
       file_size_limit = 12 * 1024 * 1024,
       allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp']
 where id = 'profile-photos';
