-- ============================================================================
-- Admin interest feed
--
-- The admin console needs one place that shows every interest a member has
-- shown in another member, who received it, whether it was accepted,
-- declined, expired or is still waiting, and the WhatsApp number of BOTH
-- people so the desk can step in when someone does not reply.
--
-- Read-only for the console: one SECURITY DEFINER function gated by
-- public.is_admin(). Nothing in the member flow changes.
--
-- Additive only: no tables, columns, policies or triggers are altered.
-- ============================================================================

create or replace function public.admin_interest_feed(
  p_status text default null,
  p_limit integer default 400
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_filter text := nullif(lower(trim(coalesce(p_status, ''))), '');
  v_limit integer := least(greatest(coalesce(p_limit, 400), 1), 1000);
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  if not public.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  -- Same housekeeping `my_interests()` already does for members.
  update public.interests
  set status = 'expired'
  where status = 'pending' and expires_at < now();

  return jsonb_build_object(
    'counts', jsonb_build_object(
      'awaiting', (select count(*) from public.interests where status in ('pending', 'admin_reviewing')),
      'accepted', (select count(*) from public.interests where status in ('accepted', 'admin_approved')),
      'declined', (select count(*) from public.interests where status = 'declined'),
      'expired', (select count(*) from public.interests where status = 'expired'),
      'all', (select count(*) from public.interests)
    ),
    'rows', coalesce((
      select jsonb_agg(item order by item->>'created_at' desc)
      from (
        select jsonb_build_object(
          'id', i.id,
          'type', i.type,
          'status', i.status,
          'note', i.note,
          'created_at', i.created_at,
          'responded_at', i.responded_at,
          'expires_at', i.expires_at,
          'sender_whatsapp', public.contact_number(i.sender_profile_id),
          'receiver_whatsapp', public.contact_number(i.receiver_profile_id),
          'sender', jsonb_build_object(
            'id', s.id,
            'full_name', s.full_name,
            'age', s.age,
            'gender', s.gender,
            'occupation', s.occupation,
            'state_of_residence', s.state_of_residence,
            'status', s.status,
            'contact_preference', s.contact_preference,
            'photo_path', s.photo_paths[1]
          ),
          'receiver', jsonb_build_object(
            'id', r.id,
            'full_name', r.full_name,
            'age', r.age,
            'gender', r.gender,
            'occupation', r.occupation,
            'state_of_residence', r.state_of_residence,
            'status', r.status,
            'contact_preference', r.contact_preference,
            'photo_path', r.photo_paths[1]
          )
        ) as item
        from public.interests i
        join public.profiles s on s.id = i.sender_profile_id
        join public.profiles r on r.id = i.receiver_profile_id
        where v_filter is null
          or (v_filter = 'awaiting' and i.status in ('pending', 'admin_reviewing'))
          or (v_filter = 'accepted' and i.status in ('accepted', 'admin_approved'))
          or (v_filter = 'declined' and i.status = 'declined')
          or (v_filter = 'expired' and i.status = 'expired')
          or (v_filter = 'intro' and i.type = 'intro_request')
          or i.status = v_filter
        order by i.created_at desc
        limit v_limit
      ) feed
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.admin_interest_feed(text, integer) from public, anon;
grant execute on function public.admin_interest_feed(text, integer) to authenticated;

comment on function public.admin_interest_feed(text, integer) is
  'Admin console: every member interest with both sides, status and both WhatsApp numbers.';
