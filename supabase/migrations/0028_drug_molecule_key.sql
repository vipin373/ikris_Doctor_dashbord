-- Same molecule across FDA / EMA / PMDA, so a drug can show "Also approved by EMA · PMDA".
--
-- molecule_key normalises the active ingredient:
--   * drops text in (...) and [...]       "Pembrolizumab (genetical recombination)" -> pembrolizumab
--   * drops US biosimilar suffixes        "trastuzumab-dkst", "fam-trastuzumab deruxtecan-nxki"
--   * drops salt / hydrate words          "Imlunestrant tosilate", "Gemcitabine Hydrochloride"
--   * maps a few US names to the INN      leuprolide -> leuprorelin, ...
--   * combinations become a sorted list   "ledipasvir;sofosbuvir" = "Sofosbuvir/Ledipasvir"
-- Esters (propionate, furoate, valerate, ...) are kept on purpose: they are different medicines.

create or replace function public.molecule_key(p text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select nullif(string_agg(distinct k, '+' order by k), '')
  from (
    select trim(regexp_replace(
      regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(
      regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(
        regexp_replace(
          regexp_replace(
            regexp_replace(regexp_replace(part, '\mfam-', '', 'g'), '\m([a-z]+)-[a-z]{4}\M', '\1', 'g'),
            '[^a-z0-9]+', ' ', 'g'),
          '\m(citric acid|free base|hydrochloride|dihydrochloride|hydrobromide|hcl|mesylate|mesilate|dimesylate|dimesilate|'
          'tosylate|tosilate|besylate|besilate|maleate|dimaleate|fumarate|hemifumarate|citrate|sulfate|sulphate|bisulfate|'
          'hydrogen sulfate|phosphate|diphosphate|dihydrogen phosphate|acetate|tartrate|bitartrate|succinate|malate|lactate|'
          'gluconate|bromide|chloride|iodide|sodium|disodium|potassium|dipotassium|calcium|magnesium|meglumine|dimeglumine|tromethamine|'
          'trometamol|hydrate|monohydrate|dihydrate|trihydrate|tetrahydrate|sesquihydrate|hemihydrate|anhydrous|ethanolate|'
          'solvate|salt|base)\M', ' ', 'g'),
        '\mleuprolide\M', 'leuprorelin', 'g'),
        '\mlevoleucovorin\M', 'levofolinate', 'g'),
        '\mleucovorin\M', 'folinate', 'g'),
        '\mfolinic acid\M', 'folinate', 'g'),
        '\macetaminophen\M', 'paracetamol', 'g'),
        '\malbuterol\M', 'salbutamol', 'g'),
        '\mcyclosporine\M', 'ciclosporin', 'g'),
        '\mnorepinephrine\M', 'noradrenaline', 'g'),
        '\mepinephrine\M', 'adrenaline', 'g'),
        '\mrifampin\M', 'rifampicin', 'g'),
        '\mglyburide\M', 'glibenclamide', 'g'),
      '\s+', ' ', 'g')) as k
    from unnest(regexp_split_to_array(
      regexp_replace(regexp_replace(lower(coalesce(p, '')), '\[[^]]*\]', ' ', 'g'), '\([^)]*\)', ' ', 'g'),
      '\s*(;|/|\+|,|\sand\s|\swith\s)\s*')) as part
  ) s
  where k <> ''
$$;

alter table public.fda_drugs
  add column if not exists molecule_key text
  generated always as (public.molecule_key(coalesce(nullif(active_ingredient, ''), generic_name))) stored;

create index if not exists fda_drugs_molecule_key_idx on public.fda_drugs (molecule_key, regulator);

-- For each given drug: the other regulators that approved the same molecule (earliest record per regulator).
-- security invoker: the caller's own row-level security applies.
create or replace function public.drug_other_approvals(p_ids uuid[])
returns table (drug_id uuid, regulator text, id uuid, drug_name text, approval_date date)
language sql
stable
security invoker
set search_path = public
as $$
  select distinct on (d.id, o.regulator) d.id, o.regulator, o.id, o.drug_name, o.approval_date
  from fda_drugs d
  join fda_drugs o on o.molecule_key = d.molecule_key and o.regulator <> d.regulator
  where d.id = any(p_ids) and d.molecule_key is not null
  order by d.id, o.regulator, o.approval_date asc nulls last, o.drug_name
$$;

revoke all on function public.drug_other_approvals(uuid[]) from public, anon;
grant execute on function public.drug_other_approvals(uuid[]) to authenticated;
