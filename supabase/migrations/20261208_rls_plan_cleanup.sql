-- ============================================================================
-- Remaining RLS initialization plans (Supabase performance advisor)
--
-- Same policies, same meaning: `auth.uid()` is evaluated once per statement
-- instead of once per row. Additive replacement of policy bodies only.
-- ============================================================================

drop policy if exists "members read their interests" on public.interests;
create policy "members read their interests"
  on public.interests for select
  to authenticated
  using (
    sender_id = (select auth.uid())
    or receiver_id = (select auth.uid())
    or public.is_admin()
  );

drop policy if exists "members read own reports" on public.reports;
create policy "members read own reports"
  on public.reports for select
  to authenticated
  using (reporter_id = (select auth.uid()) or public.is_admin());

drop policy if exists "members read own push subscriptions" on public.push_subscriptions;
create policy "members read own push subscriptions"
  on public.push_subscriptions for select
  to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "members add own push subscriptions" on public.push_subscriptions;
create policy "members add own push subscriptions"
  on public.push_subscriptions for insert
  to authenticated
  with check (user_id = (select auth.uid()));

drop policy if exists "members update own push subscriptions" on public.push_subscriptions;
create policy "members update own push subscriptions"
  on public.push_subscriptions for update
  to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists "members delete own push subscriptions" on public.push_subscriptions;
create policy "members delete own push subscriptions"
  on public.push_subscriptions for delete
  to authenticated
  using (user_id = (select auth.uid()));
