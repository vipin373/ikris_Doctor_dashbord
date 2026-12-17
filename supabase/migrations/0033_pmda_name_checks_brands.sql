-- pmda_name_checks also returns the brands already registered (FDA / EMA / PMDA English list) for the same molecule,
-- so a romanised Japanese name can be replaced by the matching international brand (e.g. ヘルネクシオス -> Hernexeos).

drop function if exists public.pmda_name_checks(jsonb);

create function public.pmda_name_checks(p_rows jsonb)
returns table (id text, brand_same boolean, brand_other boolean, inn_fix text, brands text[])
language sql
stable
security invoker
set search_path = public
as $$
  with r as materialized (
    select x.id, lower(btrim(coalesce(x.brand, ''))) as brand, public.molecule_key(x.ingredient) as mk
    from jsonb_to_recordset(p_rows) as x(id text, brand text, ingredient text)
  ),
  b as (
    select r.id, k.molecule_key as kmk
    from r
    join fda_drugs k
      on r.brand <> ''
     and lower(k.brand_name) like r.brand || '%'
     and (lower(k.brand_name) = r.brand or lower(k.brand_name) like r.brand || ' %')
     and k.application_number not like 'PMDA-JP-%'
  ),
  f as (
    select r.id, min(k.molecule_key) as fix, count(distinct k.molecule_key) as n
    from r
    join fda_drugs k
      on r.mk is not null and position('+' in r.mk) = 0
     and translate(k.molecule_key, 'vl', 'br') = translate(r.mk, 'vl', 'br')
     and k.molecule_key <> r.mk
     and k.application_number not like 'PMDA-JP-%'
    group by r.id
  ),
  s as (
    select r.id, (array_agg(distinct split_part(btrim(k.brand_name), ' ', 1)))[1:15] as brands
    from r
    join fda_drugs k on k.molecule_key = r.mk and k.application_number not like 'PMDA-JP-%' and k.brand_name is not null
    group by r.id
  )
  select r.id,
    exists (select 1 from b where b.id = r.id and b.kmk = r.mk),
    exists (select 1 from b where b.id = r.id and b.kmk is distinct from r.mk),
    (select f.fix from f where f.id = r.id and f.n = 1),
    coalesce((select s.brands from s where s.id = r.id), '{}')
  from r
$$;

revoke all on function public.pmda_name_checks(jsonb) from public, anon;
grant execute on function public.pmda_name_checks(jsonb) to authenticated;
