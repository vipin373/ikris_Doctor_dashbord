-- Checks for AI translations of PMDA's Japanese approval list.
-- brand_same:  the proposed international brand exists (any regulator, not a translated record) with the same molecule
-- brand_other: the proposed brand exists with a DIFFERENT molecule (the translation guessed a wrong brand)
-- inn_fix:     the official spelling when the translated INN differs from a known molecule only by
--              katakana-ambiguous letters (b/v, r/l), e.g. "obepolexton" -> "oveporexton"

create or replace function public.pmda_name_checks(p_rows jsonb)
returns table (id text, brand_same boolean, brand_other boolean, inn_fix text)
language sql
stable
security invoker
set search_path = public
as $$
  with r as (
    select x.id, lower(btrim(x.brand)) as brand, public.molecule_key(x.ingredient) as mk
    from jsonb_to_recordset(p_rows) as x(id text, brand text, ingredient text)
  ),
  known as (
    select lower(d.brand_name) as bn, d.molecule_key as mk, d.active_ingredient
    from fda_drugs d
    where d.application_number not like 'PMDA-JP-%' and d.molecule_key is not null and d.brand_name is not null
  )
  select r.id,
    exists (select 1 from known k where r.brand <> '' and (k.bn = r.brand or k.bn like r.brand || ' %') and k.mk = r.mk),
    exists (select 1 from known k where r.brand <> '' and (k.bn = r.brand or k.bn like r.brand || ' %') and k.mk <> r.mk),
    (select min(k.mk) from known k
      where r.mk is not null and position('+' in r.mk) = 0 and k.mk <> r.mk
        and translate(k.mk, 'vl', 'br') = translate(r.mk, 'vl', 'br')
      having count(distinct k.mk) = 1)
  from r
$$;

revoke all on function public.pmda_name_checks(jsonb) from public, anon;
grant execute on function public.pmda_name_checks(jsonb) to authenticated;
