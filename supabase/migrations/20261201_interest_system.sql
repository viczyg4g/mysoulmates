-- ============================================================================
-- Consent-based interests, private contacts and notifications
--
-- Every member decides how interested people may reach them. WhatsApp numbers
-- leave `public.profiles` as a readable field for other members and are only
-- handed out by `get_contact()` when the owner (or an accepted connection)
-- allows it.
--
-- Additive only: new columns have defaults, new tables are new, and the
-- discovery RPCs keep their exact signatures and payload shapes (they gain a
-- block filter and `member_mate_detail` trades `whatsapp` for
-- `contact_preference`).
--
-- Existing member limit: this migration does NOT introduce a new daily limit.
-- Interests reuse the plan allowance already enforced by `member_mate_detail`
-- (`member_unlocks` + `member_allowance`: 4 gift profiles for free members,
-- `plans.match_limit` for paid members).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Contact preference + notification settings on profiles
-- ----------------------------------------------------------------------------
alter table public.profiles
  add column if not exists contact_preference text not null default 'interest_first',
  add column if not exists contact_preference_set boolean not null default false,
  add column if not exists notify_sound boolean not null default true,
  add column if not exists notify_push boolean not null default true,
  add column if not exists is_admin boolean not null default false;

alter table public.profiles drop constraint if exists profiles_contact_preference_check;
alter table public.profiles add constraint profiles_contact_preference_check
  check (contact_preference in ('interest_first', 'admin_intro', 'direct_whatsapp'));

-- ----------------------------------------------------------------------------
-- 2. Private contacts
--    The owner and admins can read a row directly. Everyone else must go
--    through `get_contact()`, which applies the member's consent rules.
-- ----------------------------------------------------------------------------
create table if not exists public.private_contacts (
  profile_id uuid primary key references public.profiles (id) on delete cascade,
  user_id uuid references auth.users (id) on delete cascade,
  whatsapp_number text not null,
  updated_at timestamptz not null default now()
);

create unique index if not exists private_contacts_user_key
  on public.private_contacts (user_id)
  where user_id is not null;

alter table public.private_contacts enable row level security;

drop policy if exists "owners read own contact" on public.private_contacts;
create policy "owners read own contact"
  on public.private_contacts for select
  to authenticated
  using (user_id = auth.uid());

drop policy if exists "owners write own contact" on public.private_contacts;
create policy "owners write own contact"
  on public.private_contacts for insert
  to authenticated
  with check (user_id = auth.uid());

drop policy if exists "owners update own contact" on public.private_contacts;
create policy "owners update own contact"
  on public.private_contacts for update
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- Admin reads are added below, once public.is_admin() exists: a policy may
-- not call a helper that has not been created yet.

revoke all on public.private_contacts from anon;
grant select, insert, update on public.private_contacts to authenticated;

-- Copy every existing number once, including legacy profiles whose number
-- lives on the registration lead.
insert into public.private_contacts (profile_id, user_id, whatsapp_number)
select
  p.id,
  p.user_id,
  coalesce(nullif(trim(p.whatsapp), ''), nullif(trim(l.whatsapp), ''))
from public.profiles p
left join public.leads l on l.id = p.lead_id
where coalesce(nullif(trim(p.whatsapp), ''), nullif(trim(l.whatsapp), '')) is not null
on conflict (profile_id) do nothing;

-- ----------------------------------------------------------------------------
-- 3. Helpers (defined before the policies that call them)
-- ----------------------------------------------------------------------------
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.admins a
    where a.is_active
      and lower(a.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  )
  or exists (
    select 1 from public.profiles p
    where p.user_id = auth.uid() and p.is_admin
  );
$$;

drop policy if exists "admins read contacts" on public.private_contacts;
create policy "admins read contacts"
  on public.private_contacts for select
  to authenticated
  using (public.is_admin());

create or replace function public.my_profile_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select p.id from public.profiles p where p.user_id = auth.uid() limit 1;
$$;

create or replace function public.members_blocked(p_a uuid, p_b uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  return exists (
    select 1 from public.blocks b
    where (b.blocker_id = p_a and b.blocked_id = p_b)
       or (b.blocker_id = p_b and b.blocked_id = p_a)
  );
end;
$$;

/** True when the two profiles have an accepted interest or approved intro. */
create or replace function public.members_connected(p_a uuid, p_b uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  return exists (
    select 1 from public.interests i
    where i.status in ('accepted', 'admin_approved')
      and (
        (i.sender_profile_id = p_a and i.receiver_profile_id = p_b)
        or (i.sender_profile_id = p_b and i.receiver_profile_id = p_a)
      )
  );
end;
$$;

/** The number on file for a profile, or null. */
create or replace function public.contact_number(p_profile_id uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select pc.whatsapp_number from public.private_contacts pc where pc.profile_id = p_profile_id),
    (select nullif(trim(p.whatsapp), '') from public.profiles p where p.id = p_profile_id),
    (select nullif(trim(l.whatsapp), '') from public.profiles p join public.leads l on l.id = p.lead_id where p.id = p_profile_id)
  );
$$;

/**
 * The existing membership rule, in one place: a paid member may open a profile
 * it already opened or while the plan allowance lasts; a free member may open
 * one of the newest `allowance` (4) profiles. Interests reuse this exactly.
 */
create or replace function public.member_can_open(p_uid uuid, p_profile_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_me public.profiles;
  v_active boolean := false;
  v_allowance integer := 4;
  v_used integer := 0;
  v_rank integer := 0;
begin
  if p_uid is null then return false; end if;

  select * into v_me from public.profiles where user_id = p_uid limit 1;
  if v_me.id is null then return false; end if;

  select coalesce(active, false), allowance, used
  into v_active, v_allowance, v_used
  from public.member_allowance;

  v_active := coalesce(v_active, false);
  v_allowance := coalesce(v_allowance, 4);
  v_used := coalesce(v_used, 0);

  if v_active then
    return exists (
      select 1 from public.member_unlocks u
      where u.user_id = p_uid and u.profile_id = p_profile_id
    ) or v_used < v_allowance;
  end if;

  select count(*) into v_rank
  from public.profiles p
  join public.profiles target on target.id = p_profile_id
  where p.gender <> v_me.gender
    and p.status in ('submitted', 'pending', 'approved')
    and p.consent_sharing is true
    and p.submitted_at is not null
    and (p.submitted_at, p.id) > (target.submitted_at, target.id);

  return v_rank < v_allowance;
end;
$$;

-- ----------------------------------------------------------------------------
-- 4. Interests
-- ----------------------------------------------------------------------------
create table if not exists public.interests (
  id uuid primary key default gen_random_uuid(),
  sender_profile_id uuid not null references public.profiles (id) on delete cascade,
  receiver_profile_id uuid not null references public.profiles (id) on delete cascade,
  sender_id uuid references auth.users (id) on delete set null,
  receiver_id uuid references auth.users (id) on delete set null,
  type text not null default 'interest' check (type in ('interest', 'intro_request')),
  note text check (note is null or char_length(note) <= 300),
  status text not null default 'pending'
    check (status in ('pending', 'accepted', 'declined', 'expired', 'admin_reviewing', 'admin_approved', 'admin_rejected')),
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  expires_at timestamptz not null default (now() + interval '14 days')
);

-- One live request per pair.
create unique index if not exists interests_one_live_per_pair
  on public.interests (sender_profile_id, receiver_profile_id)
  where status in ('pending', 'admin_reviewing');

create index if not exists interests_receiver_idx
  on public.interests (receiver_profile_id, created_at desc);
create index if not exists interests_sender_idx
  on public.interests (sender_profile_id, created_at desc);
create index if not exists interests_receiver_user_idx
  on public.interests (receiver_id, status, created_at desc);

alter table public.interests enable row level security;

drop policy if exists "members read their interests" on public.interests;
create policy "members read their interests"
  on public.interests for select
  to authenticated
  using (sender_id = auth.uid() or receiver_id = auth.uid() or public.is_admin());

revoke all on public.interests from anon;
grant select on public.interests to authenticated;

-- ----------------------------------------------------------------------------
-- 5. Notifications
-- ----------------------------------------------------------------------------
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  type text not null check (type in (
    'new_interest',
    'interest_accepted',
    'intro_request_received',
    'intro_approved',
    'admin_new_intro_request'
  )),
  actor_profile_id uuid references public.profiles (id) on delete set null,
  interest_id uuid references public.interests (id) on delete cascade,
  title text not null,
  body text not null,
  url text,
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists notifications_user_idx
  on public.notifications (user_id, created_at desc);

alter table public.notifications enable row level security;

drop policy if exists "members read own notifications" on public.notifications;
create policy "members read own notifications"
  on public.notifications for select
  to authenticated
  using (user_id = auth.uid());

drop policy if exists "members update own notifications" on public.notifications;
create policy "members update own notifications"
  on public.notifications for update
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

revoke all on public.notifications from anon;
grant select, update on public.notifications to authenticated;

-- Realtime: the bell subscribes to inserts for the signed-in member.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'notifications'
  ) then
    alter publication supabase_realtime add table public.notifications;
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 6. Blocks and reports
-- ----------------------------------------------------------------------------
create table if not exists public.blocks (
  blocker_id uuid not null references public.profiles (id) on delete cascade,
  blocked_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id)
);

alter table public.blocks enable row level security;

drop policy if exists "members read own blocks" on public.blocks;
create policy "members read own blocks"
  on public.blocks for select
  to authenticated
  using (blocker_id = public.my_profile_id() or blocked_id = public.my_profile_id());

revoke all on public.blocks from anon;
grant select on public.blocks to authenticated;

create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid references auth.users (id) on delete set null,
  reporter_profile_id uuid references public.profiles (id) on delete set null,
  reported_profile_id uuid not null references public.profiles (id) on delete cascade,
  reason text not null,
  details text,
  status text not null default 'open' check (status in ('open', 'reviewing', 'dismissed', 'actioned')),
  created_at timestamptz not null default now()
);

create index if not exists reports_status_idx on public.reports (status, created_at desc);

alter table public.reports enable row level security;

drop policy if exists "members read own reports" on public.reports;
create policy "members read own reports"
  on public.reports for select
  to authenticated
  using (reporter_id = auth.uid() or public.is_admin());

revoke all on public.reports from anon;
grant select on public.reports to authenticated;

-- ----------------------------------------------------------------------------
-- 7. Push subscriptions
-- ----------------------------------------------------------------------------
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now()
);

create index if not exists push_subscriptions_user_idx on public.push_subscriptions (user_id);

alter table public.push_subscriptions enable row level security;

drop policy if exists "members read own push subscriptions" on public.push_subscriptions;
create policy "members read own push subscriptions"
  on public.push_subscriptions for select
  to authenticated
  using (user_id = auth.uid());

drop policy if exists "members add own push subscriptions" on public.push_subscriptions;
create policy "members add own push subscriptions"
  on public.push_subscriptions for insert
  to authenticated
  with check (user_id = auth.uid());

drop policy if exists "members update own push subscriptions" on public.push_subscriptions;
create policy "members update own push subscriptions"
  on public.push_subscriptions for update
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists "members delete own push subscriptions" on public.push_subscriptions;
create policy "members delete own push subscriptions"
  on public.push_subscriptions for delete
  to authenticated
  using (user_id = auth.uid());

revoke all on public.push_subscriptions from anon;
grant select, insert, update, delete on public.push_subscriptions to authenticated;

-- ----------------------------------------------------------------------------
-- 8. Notification writers (server-side only)
-- ----------------------------------------------------------------------------
create or replace function public.notify_user(
  p_user uuid,
  p_type text,
  p_title text,
  p_body text,
  p_actor uuid default null,
  p_interest uuid default null,
  p_url text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_user is null then return; end if;
  insert into public.notifications (user_id, type, title, body, actor_profile_id, interest_id, url)
  values (p_user, p_type, p_title, p_body, p_actor, p_interest, p_url);
end;
$$;

create or replace function public.notify_admins(
  p_title text,
  p_body text,
  p_actor uuid default null,
  p_interest uuid default null,
  p_url text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.notifications (user_id, type, title, body, actor_profile_id, interest_id, url)
  select distinct recipients.user_id, 'admin_new_intro_request', p_title, p_body, p_actor, p_interest, p_url
  from (
    select u.id as user_id
    from auth.users u
    join public.admins a on lower(a.email) = lower(u.email)
    where a.is_active
    union
    select p.user_id from public.profiles p where p.is_admin and p.user_id is not null
  ) recipients
  where recipients.user_id is not null;
end;
$$;

revoke all on function public.notify_user(uuid, text, text, text, uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.notify_admins(text, text, uuid, uuid, text) from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 9. Contact preference
-- ----------------------------------------------------------------------------
create or replace function public.set_contact_preference(p_preference text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_pref text := lower(trim(coalesce(p_preference, '')));
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if v_pref not in ('interest_first', 'admin_intro', 'direct_whatsapp') then
    raise exception 'invalid_preference' using errcode = '22023';
  end if;

  update public.profiles
  set contact_preference = v_pref,
      contact_preference_set = true
  where user_id = v_uid;

  if not found then
    raise exception 'profile_required' using errcode = '22023';
  end if;

  return jsonb_build_object('ok', true, 'contact_preference', v_pref, 'contact_preference_set', true);
end;
$$;

revoke all on function public.set_contact_preference(text) from public, anon;
grant execute on function public.set_contact_preference(text) to authenticated;

-- ----------------------------------------------------------------------------
-- 10. The only way to read a member's number
-- ----------------------------------------------------------------------------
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

  if v_target.contact_preference = 'direct_whatsapp'
     or public.members_connected(v_me, v_target.id) then
    return public.contact_number(v_target.id);
  end if;

  return null;
end;
$$;

revoke all on function public.get_contact(uuid) from public, anon;
grant execute on function public.get_contact(uuid) to authenticated;

-- ----------------------------------------------------------------------------
-- 11. Sending an interest / intro request
-- ----------------------------------------------------------------------------
create or replace function public.send_interest(p_profile_id uuid, p_note text default null)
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
  v_last public.interests;
  v_id uuid;
  v_status text;
  v_type text;
  v_first text;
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

  -- Only complete profiles send: a photo and an About me.
  if coalesce(array_length(v_me.photo_paths, 1), 0) = 0
     or coalesce(trim(v_me.bio), '') = '' then
    return jsonb_build_object('ok', false, 'error', 'profile_incomplete');
  end if;

  if public.members_blocked(v_me.id, v_target.id) then
    return jsonb_build_object('ok', false, 'error', 'blocked');
  end if;

  if v_target.contact_preference = 'direct_whatsapp' then
    return jsonb_build_object('ok', false, 'error', 'direct_contact', 'contact_preference', 'direct_whatsapp');
  end if;

  -- The existing allowance, never a new one.
  if not public.member_can_open(v_uid, v_target.id) then
    return jsonb_build_object('ok', false, 'error', 'limit_reached');
  end if;

  select * into v_last
  from public.interests i
  where i.sender_profile_id = v_me.id
    and i.receiver_profile_id = v_target.id
  order by i.created_at desc
  limit 1;

  if v_last.id is not null and v_last.status in ('pending', 'admin_reviewing') then
    return jsonb_build_object('ok', true, 'status', v_last.status, 'interest_id', v_last.id, 'already', true);
  end if;

  if v_last.id is not null
     and v_last.status in ('declined', 'expired')
     and v_last.responded_at is not null
     and v_last.responded_at > now() - interval '30 days' then
    return jsonb_build_object('ok', false, 'error', 'cooldown');
  end if;

  v_type := case when v_target.contact_preference = 'admin_intro' then 'intro_request' else 'interest' end;
  v_status := case when v_type = 'intro_request' then 'admin_reviewing' else 'pending' end;
  v_first := split_part(coalesce(v_me.full_name, 'A member'), ' ', 1);

  insert into public.interests (
    sender_profile_id, receiver_profile_id, sender_id, receiver_id, type, note, status
  ) values (
    v_me.id, v_target.id, v_uid, v_target.user_id, v_type, v_note, v_status
  )
  returning id into v_id;

  if v_type = 'intro_request' then
    perform public.notify_admins(
      'New introduction request: ' || v_first || ' → ' || split_part(coalesce(v_target.full_name, 'member'), ' ', 1),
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

  return jsonb_build_object('ok', true, 'status', v_status, 'interest_id', v_id, 'type', v_type);
end;
$$;

revoke all on function public.send_interest(uuid, text) from public, anon;
grant execute on function public.send_interest(uuid, text) to authenticated;

-- ----------------------------------------------------------------------------
-- 12. Responding (receiver) and the connection notification
-- ----------------------------------------------------------------------------
create or replace function public.respond_interest(p_interest_id uuid, p_accept boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_me public.profiles;
  v_item public.interests;
  v_sender_first text;
  v_receiver_first text;
  v_other uuid;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  select * into v_me from public.profiles where user_id = v_uid limit 1;
  if v_me.id is null then
    return jsonb_build_object('ok', false, 'error', 'profile_required');
  end if;

  select * into v_item from public.interests where id = p_interest_id;
  if v_item.id is null or v_item.receiver_id is distinct from v_uid then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;

  if v_item.status not in ('pending') then
    return jsonb_build_object('ok', false, 'error', 'already_answered', 'status', v_item.status);
  end if;

  if v_item.expires_at < now() then
    update public.interests set status = 'expired', responded_at = now() where id = v_item.id;
    return jsonb_build_object('ok', false, 'error', 'expired');
  end if;

  if coalesce(p_accept, false) then
    update public.interests
    set status = 'accepted', responded_at = now()
    where id = v_item.id;

    select split_part(coalesce(full_name, 'A member'), ' ', 1)
    into v_receiver_first
    from public.profiles where id = v_item.receiver_profile_id;

    perform public.notify_user(
      v_item.sender_id,
      'interest_accepted',
      'It''s a match! 🎉',
      v_receiver_first || ' is interested too. You can now connect on WhatsApp.',
      v_item.receiver_profile_id,
      v_item.id,
      '/interests?tab=connected'
    );

    return jsonb_build_object('ok', true, 'status', 'accepted');
  end if;

  -- A decline is silent: the sender keeps seeing "Interest sent" until expiry.
  update public.interests
  set status = 'declined', responded_at = now()
  where id = v_item.id;

  return jsonb_build_object('ok', true, 'status', 'declined');
end;
$$;

revoke all on function public.respond_interest(uuid, boolean) from public, anon;
grant execute on function public.respond_interest(uuid, boolean) to authenticated;

-- ----------------------------------------------------------------------------
-- 13. The Interests panel payload
-- ----------------------------------------------------------------------------
create or replace function public.my_interests()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_me uuid;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  v_me := public.my_profile_id();
  if v_me is null then
    return jsonb_build_object('received', '[]'::jsonb, 'sent', '[]'::jsonb, 'connected', '[]'::jsonb);
  end if;

  -- Housekeeping: anything past its 14 days is expired.
  update public.interests
  set status = 'expired'
  where status = 'pending' and expires_at < now();

  return jsonb_build_object(
    'received', coalesce((
      select jsonb_agg(item order by item->>'created_at' desc)
      from (
        select jsonb_build_object(
          'interest_id', i.id,
          'status', i.status,
          'type', i.type,
          'note', i.note,
          'created_at', i.created_at,
          'profile_id', p.id,
          'full_name', p.full_name,
          'age', p.age,
          'occupation', p.occupation,
          'state_of_residence', p.state_of_residence,
          'photo_path', p.photo_paths[1],
          'contact_preference', p.contact_preference
        ) as item
        from public.interests i
        join public.profiles p on p.id = i.sender_profile_id
        where i.receiver_profile_id = v_me
          and i.status in ('pending', 'accepted', 'expired', 'admin_approved')
        order by i.created_at desc
        limit 100
      ) received
    ), '[]'::jsonb),
    'sent', coalesce((
      select jsonb_agg(item order by item->>'created_at' desc)
      from (
        select jsonb_build_object(
          'interest_id', i.id,
          'status', i.status,
          'type', i.type,
          'note', i.note,
          'created_at', i.created_at,
          'profile_id', p.id,
          'full_name', p.full_name,
          'age', p.age,
          'occupation', p.occupation,
          'state_of_residence', p.state_of_residence,
          'photo_path', p.photo_paths[1],
          'contact_preference', p.contact_preference
        ) as item
        from public.interests i
        join public.profiles p on p.id = i.receiver_profile_id
        where i.sender_profile_id = v_me
          and i.status in ('pending', 'accepted', 'expired', 'admin_reviewing', 'admin_approved', 'admin_rejected')
        order by i.created_at desc
        limit 100
      ) sent
    ), '[]'::jsonb),
    'connected', coalesce((
      select jsonb_agg(item order by item->>'created_at' desc)
      from (
        select distinct on (p.id) jsonb_build_object(
          'interest_id', i.id,
          'status', i.status,
          'type', i.type,
          'created_at', i.responded_at,
          'profile_id', p.id,
          'full_name', p.full_name,
          'age', p.age,
          'occupation', p.occupation,
          'state_of_residence', p.state_of_residence,
          'photo_path', p.photo_paths[1],
          'contact_preference', p.contact_preference
        ) as item
        from public.interests i
        join public.profiles p
          on p.id = case when i.sender_profile_id = v_me then i.receiver_profile_id else i.sender_profile_id end
        where i.status in ('accepted', 'admin_approved')
          and (i.sender_profile_id = v_me or i.receiver_profile_id = v_me)
        order by p.id, i.responded_at desc nulls last
      ) connected
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.my_interests() from public, anon;
grant execute on function public.my_interests() to authenticated;

-- ----------------------------------------------------------------------------
-- 14. What the profile card needs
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
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  select * into v_me from public.profiles where user_id = v_uid limit 1;
  select * into v_target from public.profiles where id = p_profile_id;
  if v_me.id is null or v_target.id is null then
    return jsonb_build_object('ok', false);
  end if;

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
    'connected', public.members_connected(v_me.id, v_target.id),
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
    'limit_reached', not public.member_can_open(v_uid, v_target.id)
  );
end;
$$;

revoke all on function public.profile_interest_state(uuid) from public, anon;
grant execute on function public.profile_interest_state(uuid) to authenticated;

-- ----------------------------------------------------------------------------
-- 15. Blocking and reporting
-- ----------------------------------------------------------------------------
create or replace function public.block_profile(p_profile_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := public.my_profile_id();
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if v_me is null then
    return jsonb_build_object('ok', false, 'error', 'profile_required');
  end if;
  if p_profile_id = v_me or not exists (select 1 from public.profiles where id = p_profile_id) then
    return jsonb_build_object('ok', false, 'error', 'profile_not_found');
  end if;

  insert into public.blocks (blocker_id, blocked_id)
  values (v_me, p_profile_id)
  on conflict (blocker_id, blocked_id) do nothing;

  -- A block also withdraws anything still waiting between the two members.
  update public.interests
  set status = 'declined', responded_at = now()
  where status in ('pending', 'admin_reviewing')
    and ((sender_profile_id = v_me and receiver_profile_id = p_profile_id)
      or (sender_profile_id = p_profile_id and receiver_profile_id = v_me));

  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.unblock_profile(p_profile_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := public.my_profile_id();
begin
  if v_me is null then
    return jsonb_build_object('ok', false, 'error', 'profile_required');
  end if;
  delete from public.blocks where blocker_id = v_me and blocked_id = p_profile_id;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.report_profile(
  p_profile_id uuid,
  p_reason text,
  p_details text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_me uuid := public.my_profile_id();
  v_reason text := nullif(trim(coalesce(p_reason, '')), '');
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if v_me is null then
    return jsonb_build_object('ok', false, 'error', 'profile_required');
  end if;
  if v_reason is null or char_length(v_reason) > 120 then
    return jsonb_build_object('ok', false, 'error', 'reason_required');
  end if;
  if not exists (select 1 from public.profiles where id = p_profile_id) then
    return jsonb_build_object('ok', false, 'error', 'profile_not_found');
  end if;

  insert into public.reports (reporter_id, reporter_profile_id, reported_profile_id, reason, details)
  values (v_uid, v_me, p_profile_id, v_reason, nullif(trim(coalesce(p_details, '')), ''));

  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.block_profile(uuid) from public, anon;
revoke all on function public.unblock_profile(uuid) from public, anon;
revoke all on function public.report_profile(uuid, text, text) from public, anon;
grant execute on function public.block_profile(uuid) to authenticated;
grant execute on function public.unblock_profile(uuid) to authenticated;
grant execute on function public.report_profile(uuid, text, text) to authenticated;

-- ----------------------------------------------------------------------------
-- 16. Contact writes go to the private table too
-- ----------------------------------------------------------------------------
create or replace function public.sync_my_contact()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.whatsapp is not null and new.user_id is not null then
    insert into public.private_contacts (profile_id, user_id, whatsapp_number, updated_at)
    values (new.id, new.user_id, new.whatsapp, now())
    on conflict (profile_id) do update
      set whatsapp_number = excluded.whatsapp_number,
          user_id = excluded.user_id,
          updated_at = now();
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_sync_contact on public.profiles;
create trigger profiles_sync_contact
  after insert or update of whatsapp on public.profiles
  for each row execute function public.sync_my_contact();

-- ----------------------------------------------------------------------------
-- 17. Discovery: hide blocked members both ways and stop returning numbers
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
  v_active boolean := false;
  v_allowance integer := 4;
  v_used integer := 0;
  v_open boolean := false;
  v_rank integer := 0;
  v_already boolean := false;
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

  select coalesce(active, false), allowance, used
  into v_active, v_allowance, v_used
  from public.member_allowance;

  v_active := coalesce(v_active, false);
  v_allowance := coalesce(v_allowance, 4);
  v_used := coalesce(v_used, 0);

  v_already := exists (
    select 1 from public.member_unlocks u
    where u.user_id = v_uid and u.profile_id = v_target.id
  );

  if v_active then
    perform pg_advisory_xact_lock(hashtextextended(v_uid::text, 0));
    select used into v_used from public.member_allowance;
    v_used := coalesce(v_used, 0);

    if v_already then
      v_open := true;
    elsif v_used < v_allowance then
      insert into public.member_unlocks (user_id, profile_id)
      values (v_uid, v_target.id)
      on conflict (user_id, profile_id) do nothing;
      v_open := true;
    end if;
  else
    select count(*)
    into v_rank
    from public.profiles p
    where p.gender <> v_me.gender
      and p.status in ('submitted', 'pending', 'approved')
      and p.consent_sharing is true
      and p.submitted_at is not null
      and (p.submitted_at, p.id) > (v_target.submitted_at, v_target.id);
    v_open := v_rank < v_allowance;
  end if;

  select used into v_used from public.member_allowance;
  v_used := coalesce(v_used, 0);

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
      'unlocks_used', v_used,
      'unlocks_allowance', v_allowance,
      'subscription_active', v_active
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
    'subscription_active', v_active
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
  v_active boolean := false;
  v_allowance integer := 4;
  v_used integer := 0;
  v_limit integer := least(greatest(coalesce(p_limit, 200), 1), 400);
  v_state text := nullif(trim(coalesce(p_state, '')), '');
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
        'gift', f.gift,
        'opened', f.opened,
        'unlocked', case when v_active then (f.opened or v_used < v_allowance) else f.gift end
      )
      order by f.gift desc, f.submitted_at desc, f.id desc
    )
    from (
      select
        s.*,
        (not v_active and s.rn <= 4) as gift,
        exists (
          select 1 from public.member_unlocks u
          where u.user_id = v_uid and u.profile_id = s.id
        ) as opened
      from (
        select v.*
        from (
          select
            p.*,
            row_number() over (order by p.submitted_at desc, p.id desc) as rn
          from public.profiles p
          where p.id <> v_me.id
            and p.gender <> v_me.gender
            and p.status in ('submitted', 'pending', 'approved')
            and p.consent_sharing is true
            and p.submitted_at is not null
            and not public.members_blocked(v_me.id, p.id)
        ) v
        where case
          when v_active then (
            v_state is null
            or public.mate_state_key(v.state_of_residence) = public.mate_state_key(v_state)
          )
          else (
            v.rn <= 4
            or v_state is null
            or public.mate_state_key(v.state_of_residence) = public.mate_state_key(v_state)
          )
        end
        order by
          case when not v_active then v.rn <= 4 else false end desc,
          v.submitted_at desc,
          v.id desc
        limit v_limit
      ) s
    ) f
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
  v_active boolean := false;
  v_allowance integer := 4;
  v_used integer := 0;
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

  select coalesce(active, false), allowance, used
  into v_active, v_allowance, v_used
  from public.member_allowance;

  v_active := coalesce(v_active, false);
  v_allowance := coalesce(v_allowance, 4);
  v_used := coalesce(v_used, 0);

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
        'opened', r.opened,
        'unlocked', r.unlocked,
        'genotype', case when r.unlocked then r.genotype end
      )
      order by r.submitted_at desc, r.id desc
    )
    from (
      select
        ranked.*,
        (
          exists (
            select 1 from public.member_unlocks u
            where u.user_id = v_uid and u.profile_id = ranked.id
          )
        ) as opened,
        case
          when v_active then (
            exists (
              select 1 from public.member_unlocks u
              where u.user_id = v_uid and u.profile_id = ranked.id
            )
            or v_used < v_allowance
          )
          else ranked.rank < 4
        end as unlocked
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
        order by p.submitted_at desc, p.id desc
        limit v_limit
      ) as ranked
    ) as r
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.search_mates(integer, integer, text[], text[], text, text, integer) from public, anon;
grant execute on function public.search_mates(integer, integer, text[], text[], text, text, integer) to authenticated;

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
          and not public.members_blocked(v_me.id, c.id)
        order by score desc, c.submitted_at desc, c.id desc
        limit v_limit
      ) r
    ) s
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.mate_match(integer, text, text, integer, integer) from public, anon;
grant execute on function public.mate_match(integer, text, text, integer, integer) to authenticated;
