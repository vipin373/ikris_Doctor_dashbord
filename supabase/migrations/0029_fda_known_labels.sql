-- FDA sync: which applications are already stored, and with which label version.
-- The daily sync re-reads labels from the last 120 days (openFDA publishes labels late);
-- this lets it skip labels it already has without calling Drugs@FDA again.
-- Same access rule as fda_sync_write: an Admin session or the automation token.

create or replace function public.fda_known_labels(p_token text, p_apps text[])
returns table (application_number text, label_effective_date date)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not (app_private.is_admin() or app_private.valid_token('automation', p_token)) then
    raise exception 'Not allowed to sync FDA data' using errcode = '42501';
  end if;
  return query
    select d.application_number, d.label_effective_date
    from fda_drugs d
    where d.regulator = 'FDA' and d.application_number = any(p_apps);
end;
$$;

revoke all on function public.fda_known_labels(text, text[]) from public;
grant execute on function public.fda_known_labels(text, text[]) to anon, authenticated;
