-- Japan: records from PMDA's Japanese approval list (application_number 'PMDA-JP-…', translated by AI)
-- are replaced by the official English record when PMDA's English list is uploaded later.
-- Given English rows, return the Japanese-list record with the same approval date and molecule,
-- so the English row updates that record instead of creating a duplicate.

create or replace function public.pmda_jp_matches(p_rows jsonb)
returns table (application_number text, jp_application_number text)
language sql
stable
security invoker
set search_path = public
as $$
  select distinct on (r.application_number) r.application_number, d.application_number
  from jsonb_to_recordset(p_rows) as r(application_number text, approval_date date, active_ingredient text)
  join fda_drugs d
    on d.regulator = 'PMDA'
   and d.application_number like 'PMDA-JP-%'
   and d.approval_date = r.approval_date
   and d.molecule_key = public.molecule_key(r.active_ingredient)
  order by r.application_number, d.application_number
$$;

revoke all on function public.pmda_jp_matches(jsonb) from public, anon;
grant execute on function public.pmda_jp_matches(jsonb) to authenticated;
