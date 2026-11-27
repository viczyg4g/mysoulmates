-- ============================================================================
-- Restore direct WhatsApp contact for OLD members
--
-- Old members joined before the consent feature (20261201_interest_system).
-- They had already agreed to be reached on WhatsApp, but the new column
-- defaulted everyone to 'interest_first' and a few legacy numbers never made
-- it into `private_contacts`.
--
-- Cutoff: 2026-11-25 12:31:11.883414+00 — the first row written by the
-- `private_contacts` backfill in 20261201_interest_system.sql, i.e. the moment
-- the contact_preference column went live. Anything created before it is old.
-- (`profiles` has no created_at, so the account's auth.users.created_at is used
-- for members with logins and `submitted_at` for legacy imported profiles.
-- There is no `is_migrated` column in this project.)
--
-- NEW members (created at/after the cutoff) are not touched. Old members who
-- saved a preference themselves (contact_preference_set = true) are respected.
--
-- Additive only: backups first, INSERT ... ON CONFLICT DO NOTHING for numbers,
-- and one UPDATE of the two preference columns. Nothing else changes.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Safety backup (first statements on purpose)
-- ----------------------------------------------------------------------------
create table if not exists public.profiles_backup_20261126
  as table public.profiles;

create table if not exists public.private_contacts_backup_20261126
  as table public.private_contacts;

comment on table public.profiles_backup_20261126 is
  'Snapshot of public.profiles taken 2026-11-26 before restoring old-member WhatsApp contact.';

comment on table public.private_contacts_backup_20261126 is
  'Snapshot of public.private_contacts taken 2026-11-26 before restoring old-member WhatsApp contact.';

-- Backups hold private numbers: keep them out of PostgREST entirely.
alter table public.profiles_backup_20261126 enable row level security;
alter table public.private_contacts_backup_20261126 enable row level security;
revoke all on public.profiles_backup_20261126 from anon, authenticated;
revoke all on public.private_contacts_backup_20261126 from anon, authenticated;

-- ----------------------------------------------------------------------------
-- 2. Restore numbers that still exist on the profile or its registration lead
--    Stored in the app's format: 234 + 10 digits. Existing rows win.
-- ----------------------------------------------------------------------------
with candidates as (
  select
    p.id as profile_id,
    p.user_id,
    case
      when digits ~ '^234[0-9]{10}$' then digits
      when digits ~ '^0[789][0-9]{9}$' then '234' || substr(digits, 2)
      when digits ~ '^[789][0-9]{9}$' then '234' || digits
      else null
    end as whatsapp_number
  from public.profiles p
  left join public.leads l on l.id = p.lead_id
  cross join lateral (
    select regexp_replace(
      coalesce(nullif(trim(p.whatsapp), ''), nullif(trim(l.whatsapp), '')),
      '[^0-9]',
      '',
      'g'
    ) as digits
  ) d
  where coalesce(nullif(trim(p.whatsapp), ''), nullif(trim(l.whatsapp), '')) is not null
)
insert into public.private_contacts (profile_id, user_id, whatsapp_number, updated_at)
select profile_id, user_id, whatsapp_number, now()
from candidates
where whatsapp_number is not null
on conflict (profile_id) do nothing;

-- ----------------------------------------------------------------------------
-- 3. Numbers recovered from the original legacy PDF/OCR archive
--    (.audit/pdf/records.jsonl). Only digits that form a complete Nigerian
--    number are restored; OCR-truncated values are left for manual follow-up.
-- ----------------------------------------------------------------------------
insert into public.private_contacts (profile_id, user_id, whatsapp_number, updated_at)
select v.profile_id, p.user_id, v.whatsapp_number, now()
from (
  values
    ('5f23f76a-448a-4ce3-b2f5-c8721d7975a2'::uuid, '2348130874453'), -- Evelyn Onaji
    ('49a5e667-6446-4b15-9b1a-877c221759d9'::uuid, '2347047345001'), -- Motunrayo Ogunlana
    ('a1a3bfe8-be71-42bc-ac13-22b97cccb720'::uuid, '2349034223579')  -- Timothy Okafor
) as v(profile_id, whatsapp_number)
join public.profiles p on p.id = v.profile_id
on conflict (profile_id) do nothing;

-- ----------------------------------------------------------------------------
-- 4. Old members: direct WhatsApp again, and no one-time preference pop-up
--    - created before the consent feature (auth signup, or submitted_at for
--      imported profiles without a login)
--    - never saved a preference themselves since the update
-- ----------------------------------------------------------------------------
update public.profiles p
set contact_preference = 'direct_whatsapp',
    contact_preference_set = true
where coalesce(p.contact_preference_set, false) = false
  and coalesce(
        (select u.created_at from auth.users u where u.id = p.user_id),
        p.submitted_at
      ) < timestamptz '2026-11-25 12:31:11.883414+00';
