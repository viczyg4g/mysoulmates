-- ============================================================================
-- Migrated members: Connect goes straight to WhatsApp
--
-- Additive only. No member, connection, interest or Match Desk row is deleted.
--
--   * A profile with no login (`profiles.user_id is null`) has no inbox to
--     receive an introduction request, so a Connect now opens that member's
--     WhatsApp instead of creating a Match Desk request.
--   * If that member has no usable WhatsApp number, nothing is spent and
--     nothing is sent to the team; the app offers "Send interest" instead.
--   * Every WhatsApp connection is recorded in `member_connections` (already
--     unique per pair) so the link can be reopened at no extra cost.
--   * When a migrated member later gets an account, they are told who
--     connected with them.
--   * The "Through the MySoulmates team" preference is removed; existing rows
--     are moved to "Send me interest". Existing Match Desk requests are left
--     untouched for the admin to clear.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 0. Safety copy of the tables this migration writes to
-- ----------------------------------------------------------------------------
create schema if not exists backups;

do $$
begin
  if to_regclass('backups.profiles_20261211') is null then
    execute 'create table backups.profiles_20261211 as select * from public.profiles';
  end if;
  if to_regclass('backups.member_connections_20261211') is null then
    execute 'create table backups.member_connections_20261211 as select * from public.member_connections';
  end if;
end $$;

revoke all on backups.profiles_20261211 from anon, authenticated;
revoke all on backups.member_connections_20261211 from anon, authenticated;

-- ----------------------------------------------------------------------------
-- 1. Connections remember whether the other member was told
-- ----------------------------------------------------------------------------
alter table public.member_connections
  add column if not exists notified_at timestamptz;

comment on column public.member_connections.notified_at is
  'When the connected member was notified. Null for connections made with a migrated member who had no login yet.';

-- ----------------------------------------------------------------------------
-- 2. Contact preferences: only "interest first" and "direct WhatsApp" remain
-- ----------------------------------------------------------------------------
update public.profiles
set contact_preference = 'interest_first'
where contact_preference = 'admin_intro';

alter table public.profiles drop constraint if exists profiles_contact_preference_check;
alter table public.profiles add constraint profiles_contact_preference_check
  check (contact_preference in ('interest_first', 'direct_whatsapp'));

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
  if v_pref not in ('interest_first', 'direct_whatsapp') then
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
-- 3. A number wa.me can dial: international digits only
--    0803… -> 234803…, 803… -> 234803…, already-234 stays untouched.
-- ----------------------------------------------------------------------------
create or replace function public.whatsapp_digits(p_profile_id uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  with raw as (
    select regexp_replace(coalesce(public.contact_number(p_profile_id), ''), '[^0-9]', '', 'g') as d
  )
  select case
    when d ~ '^234[0-9]{10}$' then d
    when d ~ '^2340[0-9]{10}$' then '234' || substr(d, 5)
    when d ~ '^0[789][0-9]{9}$' then '234' || substr(d, 2)
    when d ~ '^[789][0-9]{9}$' then '234' || d
    else null
  end
  from raw;
$$;

revoke all on function public.whatsapp_digits(uuid) from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 4. The one function that spends a connection
--    * migrated member (no login)  -> direct WhatsApp, never a team request
--    * member with a login         -> their saved preference
--    * "admin_intro" legacy value  -> treated as "interest first"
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
  v_number text;
  v_id uuid;
  v_status text;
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

  -- A migrated member has no inbox here, so Connect means WhatsApp.
  if v_target.user_id is null then
    v_mode := 'direct_whatsapp';
    v_number := public.whatsapp_digits(v_target.id);
  else
    v_mode := case
      when v_target.contact_preference = 'direct_whatsapp' then 'direct_whatsapp'
      else 'interest_first'
    end;
    v_number := public.whatsapp_digits(v_target.id);
  end if;

  -- Two taps, two tabs: serialise this member and re-read the balance.
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text, 0));

  select used, allowance into v_used, v_allowance from public.member_allowance;
  v_used := coalesce(v_used, 0);
  v_allowance := coalesce(v_allowance, 0);

  select * into v_connection
  from public.member_connections
  where user_id = v_uid and profile_id = v_target.id;

  -- No usable number: tell the app before anything is spent or sent.
  if v_mode = 'direct_whatsapp' and v_number is null then
    return jsonb_build_object(
      'ok', false,
      'error', 'no_whatsapp',
      'already', v_connection.id is not null,
      'connections_used', v_used,
      'connections_total', v_allowance,
      'connections_left', greatest(v_allowance - v_used, 0)
    );
  end if;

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

    insert into public.member_connections (user_id, profile_id, contact_preference, notified_at)
    values (v_uid, v_target.id, v_mode, case when v_target.user_id is not null then now() else null end);

    -- The spent balance is counted from member_unlocks.
    insert into public.member_unlocks (user_id, profile_id)
    values (v_uid, v_target.id)
    on conflict (user_id, profile_id) do nothing;

    v_used := v_used + 1;

    -- Members with an account get a live notification; a migrated member is
    -- told once they create a login (see the trigger in section 6).
    if v_target.user_id is not null then
      perform public.notify_user(
        v_target.user_id,
        'new_connection',
        'Someone connected with you 💬',
        split_part(coalesce(v_me.full_name, 'A member'), ' ', 1)
          || ' connected with you on MySoulmates. Tap to see their profile.',
        v_me.id,
        null,
        '/interests?tab=connected'
      );
    end if;
  end if;

  v_left := greatest(v_allowance - v_used, 0);

  if v_mode = 'direct_whatsapp' then
    return jsonb_build_object(
      'ok', true,
      'action', 'whatsapp',
      'contact', coalesce(v_number, public.contact_number(v_target.id)),
      'migrated', v_target.user_id is null,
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
      'action', 'interest',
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

  v_status := 'pending';
  v_first := split_part(coalesce(v_me.full_name, 'A member'), ' ', 1);
  v_first_target := split_part(coalesce(v_target.full_name, 'member'), ' ', 1);

  insert into public.interests (
    sender_profile_id, receiver_profile_id, sender_id, receiver_id, type, note, status
  ) values (
    v_me.id, v_target.id, v_uid, v_target.user_id, 'interest', v_note, v_status
  )
  returning id into v_id;

  perform public.notify_user(
    v_target.user_id,
    'new_interest',
    'Someone is interested in you 💌',
    v_first || ' is interested in you. Tap to view their profile.',
    v_me.id,
    v_id,
    '/interests'
  );

  return jsonb_build_object(
    'ok', true,
    'action', 'interest',
    'status', v_status,
    'type', 'interest',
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

-- Old callers keep their signature.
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

-- ----------------------------------------------------------------------------
-- 5. "Send interest instead" when a migrated member has no WhatsApp number
--    Records a normal interest for the pair. It spends nothing and creates no
--    Match Desk request.
-- ----------------------------------------------------------------------------
create or replace function public.send_migrated_interest(p_profile_id uuid, p_note text default null)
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

  if public.members_blocked(v_me.id, v_target.id) then
    return jsonb_build_object('ok', false, 'error', 'blocked');
  end if;

  if coalesce(array_length(v_me.photo_paths, 1), 0) = 0
     or coalesce(trim(v_me.bio), '') = '' then
    return jsonb_build_object('ok', false, 'error', 'profile_incomplete');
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

  insert into public.interests (
    sender_profile_id, receiver_profile_id, sender_id, receiver_id, type, note, status
  ) values (
    v_me.id, v_target.id, v_uid, v_target.user_id, 'interest', v_note, 'pending'
  )
  returning id into v_id;

  v_first := split_part(coalesce(v_me.full_name, 'A member'), ' ', 1);

  -- A migrated member has no account yet, so there is nobody to notify now.
  if v_target.user_id is not null then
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

  return jsonb_build_object('ok', true, 'status', 'pending', 'interest_id', v_id, 'type', 'interest');
end;
$$;

revoke all on function public.send_migrated_interest(uuid, text) from public, anon;
grant execute on function public.send_migrated_interest(uuid, text) to authenticated;

-- ----------------------------------------------------------------------------
-- 6. When a migrated member gets a login, tell them who connected
-- ----------------------------------------------------------------------------
create or replace function public.notify_migrated_on_claim()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_connection record;
  v_interest record;
  v_actor uuid;
  v_actor_name text;
begin
  if old.user_id is not null or new.user_id is null then
    return new;
  end if;

  for v_connection in
    select * from public.member_connections
    where profile_id = new.id and notified_at is null
    order by created_at asc
  loop
    select p.id, split_part(coalesce(p.full_name, 'A member'), ' ', 1)
    into v_actor, v_actor_name
    from public.profiles p
    where p.user_id = v_connection.user_id
    limit 1;

    perform public.notify_user(
      new.user_id,
      'new_connection',
      'Someone connected with you 💬',
      coalesce(v_actor_name, 'A member')
        || ' found your profile on MySoulmates and connected with you on WhatsApp. Tap to see their profile.',
      v_actor,
      null,
      '/interests?tab=connected'
    );

    update public.member_connections
    set notified_at = now()
    where id = v_connection.id;
  end loop;

  for v_interest in
    select * from public.interests
    where receiver_profile_id = new.id
      and receiver_id is null
      and status = 'pending'
    order by created_at asc
  loop
    update public.interests
    set receiver_id = new.user_id
    where id = v_interest.id;

    select p.id, split_part(coalesce(p.full_name, 'A member'), ' ', 1)
    into v_actor, v_actor_name
    from public.profiles p
    where p.id = v_interest.sender_profile_id
    limit 1;

    perform public.notify_user(
      new.user_id,
      'new_interest',
      'Someone is interested in you 💌',
      coalesce(v_actor_name, 'A member') || ' is interested in you. Tap to view their profile.',
      v_actor,
      v_interest.id,
      '/interests'
    );
  end loop;

  return new;
exception
  when others then
    -- A notification problem must never block the member's login.
    raise warning 'notify_migrated_on_claim failed for profile %: %', new.id, sqlerrm;
    return new;
end;
$$;

revoke all on function public.notify_migrated_on_claim() from public, anon, authenticated;

drop trigger if exists profiles_notify_migrated_on_claim on public.profiles;
create trigger profiles_notify_migrated_on_claim
  after update of user_id on public.profiles
  for each row execute function public.notify_migrated_on_claim();

-- ----------------------------------------------------------------------------
-- 7. Notification type for a WhatsApp connection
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
      'boost_ended',
      'new_connection'
    ));
end $$;

-- ----------------------------------------------------------------------------
-- 8. "Connected" keeps showing every WhatsApp connection, including the ones
--    made with a migrated member. Same payload shape as before.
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
          'interest_id', src.row_id,
          'status', src.status,
          'type', src.type,
          'created_at', src.created_at,
          'profile_id', p.id,
          'full_name', p.full_name,
          'age', p.age,
          'occupation', p.occupation,
          'state_of_residence', p.state_of_residence,
          'photo_path', p.photo_paths[1],
          'contact_preference', p.contact_preference
        ) as item
        from (
          select
            i.id as row_id,
            i.status,
            i.type,
            i.responded_at as created_at,
            case when i.sender_profile_id = v_me then i.receiver_profile_id else i.sender_profile_id end as other_id
          from public.interests i
          where i.status in ('accepted', 'admin_approved')
            and (i.sender_profile_id = v_me or i.receiver_profile_id = v_me)
          union all
          select
            c.id,
            'accepted',
            'interest',
            c.created_at,
            c.profile_id
          from public.member_connections c
          where c.user_id = v_uid
        ) src
        join public.profiles p on p.id = src.other_id
        order by p.id, src.created_at desc nulls last
      ) connected
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.my_interests() from public, anon;
grant execute on function public.my_interests() to authenticated;

-- ----------------------------------------------------------------------------
-- 9. A migrated member who creates a login keeps their existing profile
--    The claim flow writes `member_accounts`; this links the profile that came
--    with that membership (the one with no login yet), which is also what lets
--    the notification above reach them.
-- ----------------------------------------------------------------------------
create or replace function public.link_claimed_profile()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_profile uuid;
begin
  if new.lead_id is null or new.user_id is null then
    return new;
  end if;

  select p.id into v_profile
  from public.profiles p
  where p.lead_id = new.lead_id
    and p.user_id is null
  order by p.submitted_at desc nulls last
  limit 1;

  if v_profile is not null then
    update public.profiles
    set user_id = new.user_id
    where id = v_profile;
  end if;

  return new;
exception
  when others then
    -- Never block the login that was just created.
    raise warning 'link_claimed_profile failed for lead %: %', new.lead_id, sqlerrm;
    return new;
end;
$$;

revoke all on function public.link_claimed_profile() from public, anon, authenticated;

drop trigger if exists member_accounts_link_profile on public.member_accounts;
create trigger member_accounts_link_profile
  after insert on public.member_accounts
  for each row execute function public.link_claimed_profile();
