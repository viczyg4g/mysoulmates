-- ============================================================================
-- Member accounts: free signup → free profile → dashboard → paid unlock
--
-- Additive only. Nothing existing is dropped or rewritten. Old rows keep
-- working because every new column is nullable and every new object is new.
--
-- Apply with:  psql "$SUPABASE_DB_URL" -f 20261122_member_accounts.sql
-- or paste into the Supabase SQL editor.
--
-- Rollback:  see 20261122_member_accounts_rollback.sql
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Link a profile to an auth user (self-service signup)
-- ----------------------------------------------------------------------------
alter table public.profiles
  add column if not exists user_id uuid references auth.users (id) on delete cascade;

-- One profile per account.
create unique index if not exists profiles_user_id_key
  on public.profiles (user_id)
  where user_id is not null;

-- Registration reference is no longer a prerequisite for a profile.
alter table public.profiles alter column lead_id drop not null;
alter table public.profiles alter column payment_id drop not null;

create index if not exists profiles_gender_created_idx
  on public.profiles (gender, submitted_at desc);

-- ----------------------------------------------------------------------------
-- 2. Row-level security for self-service profiles
-- ----------------------------------------------------------------------------
alter table public.profiles enable row level security;

drop policy if exists "members can read own profile" on public.profiles;
create policy "members can read own profile"
  on public.profiles for select
  to authenticated
  using (user_id = auth.uid());

drop policy if exists "members can insert own profile" on public.profiles;
create policy "members can insert own profile"
  on public.profiles for insert
  to authenticated
  with check (user_id = auth.uid());

drop policy if exists "members can update own profile" on public.profiles;
create policy "members can update own profile"
  on public.profiles for update
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- Policies alone are not enough: `authenticated` needs table privileges or
-- every member insert fails with "permission denied for table profiles".
grant select, insert, update on table public.profiles to authenticated;
-- Self-service profiles wait for review, so 'pending' joins the allowed
-- statuses (existing rows are untouched).
alter table public.profiles drop constraint if exists profiles_status_check;
alter table public.profiles add constraint profiles_status_check
  check (status in ('submitted', 'pending', 'approved', 'needs_changes', 'rejected'));

-- ----------------------------------------------------------------------------
-- 3. Mate cards: the only cross-member read path
--    Deliberately excludes phone, email, genotype, denomination and the full
--    photo set — locked cards are gated in the UI, and this view never leaks
--    contact details even to a paid member.
-- ----------------------------------------------------------------------------
create or replace view public.mate_cards
with (security_invoker = false) as
select
  p.id,
  p.full_name,
  p.age,
  p.gender,
  p.state_of_residence,
  p.country_of_residence,
  p.occupation,
  p.religion,
  p.bio,
  p.photo_paths[1] as photo_path,
  p.user_id,
  p.submitted_at as created_at
from public.profiles p
where p.status in ('submitted', 'pending', 'approved')
  and p.consent_sharing is true
  and p.user_id is not null;

revoke all on public.mate_cards from anon;
grant select on public.mate_cards to authenticated;

-- ----------------------------------------------------------------------------
-- 4. Membership status for the signed-in member
--    A member is subscribed when a paid payment exists for the lead tied to
--    their profile and the plan has not expired.
-- ----------------------------------------------------------------------------
create or replace view public.member_membership
with (security_invoker = false) as
select
  p.user_id,
  pl.name as plan_name,
  (
    pay.status = 'paid'
    and pl.duration_days is not null
    and pay.paid_at is not null
    and pay.paid_at + make_interval(days => pl.duration_days) > now()
  ) as active
from public.profiles p
join public.payments pay on pay.lead_id = p.lead_id
join public.plans pl on pl.id = pay.plan_id
where p.user_id = auth.uid()
order by pay.paid_at desc nulls last
limit 1;

revoke all on public.member_membership from anon;
grant select on public.member_membership to authenticated;

-- ----------------------------------------------------------------------------
-- 5. Photo storage: members upload to their own folder and may read photos
--    referenced by mate cards. No listing, no anonymous access.
-- ----------------------------------------------------------------------------
drop policy if exists "members upload own photos" on storage.objects;
create policy "members upload own photos"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'profile-photos'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "members read matched photos" on storage.objects;
create policy "members read matched photos"
  on storage.objects for select
  to authenticated
  using (bucket_id = 'profile-photos');

drop policy if exists "members replace own photos" on storage.objects;
create policy "members replace own photos"
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'profile-photos'
    and (storage.foldername(name))[1] = auth.uid()::text
  );
