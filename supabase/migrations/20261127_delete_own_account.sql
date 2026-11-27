-- ============================================================================
-- Let a member delete their own account
--
-- Some members ask for their data to be gone. Deleting only the login would
-- leave the profile, photo and matches behind, so this one call removes the
-- member's profile row and then the auth user. Every table that references
-- either row already cascades (member_accounts, member_unlocks, messaging),
-- and the whole call is one transaction, so a failure leaves nothing half
-- deleted.
--
-- security definer because only the service role may touch `auth.users`; the
-- function acts on auth.uid() alone, so a signed-in member can only ever
-- delete their own account, never somebody else's.
--
-- Additive only: one function, nothing existing is changed. Coming back is a
-- fresh registration — deleting the user frees the email address.
-- ============================================================================

create or replace function public.delete_my_account()
returns jsonb
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_profiles integer := 0;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  delete from public.profiles where user_id = v_uid;
  get diagnostics v_profiles = row_count;

  delete from auth.users where id = v_uid;

  return jsonb_build_object('ok', true, 'profiles_deleted', v_profiles);
end;
$$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
