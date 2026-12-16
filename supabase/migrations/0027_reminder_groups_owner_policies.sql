-- Saved reminder groups: everyone signed in can see and use them; only the creator (or an admin) can change or delete one.
drop policy if exists reminder_groups_all on public.reminder_groups;
create policy reminder_groups_read on public.reminder_groups for select to authenticated using (true);
create policy reminder_groups_insert on public.reminder_groups for insert to authenticated with check (created_by = auth.uid());
create policy reminder_groups_update on public.reminder_groups for update to authenticated
  using (created_by = auth.uid() or app_private.is_admin()) with check (created_by = auth.uid() or app_private.is_admin());
create policy reminder_groups_delete on public.reminder_groups for delete to authenticated
  using (created_by = auth.uid() or app_private.is_admin());
