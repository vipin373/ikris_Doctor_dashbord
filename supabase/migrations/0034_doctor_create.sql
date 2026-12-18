-- "Add doctor" from the dashboard, for Admin, NPP and Rare Disease users.
-- A user adds doctors only to a department they can access (Admin: both). Never a duplicate: a doctor with the
-- same email, phone or name + hospital in that department is returned instead (created = false).
-- Doctors added here have origin 'manual'; the Google Sheets sync never deletes doctors, and if the same doctor
-- is later added to a sheet, the sync matches it by the same key and updates this record.

alter table public.doctors drop constraint if exists doctors_origin_check;
alter table public.doctors add constraint doctors_origin_check check (origin in ('sheet', 'upload', 'manual'));

create or replace function public.doctor_create(p jsonb)
returns table (doctor_id uuid, created boolean, existing_name text)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_dept text := p->>'department';
  v_id uuid;
  v_name text;
begin
  if app_private.current_app_role() is null then
    raise exception 'Sign in to add doctors' using errcode = '42501';
  end if;
  if v_dept not in ('NPP', 'RARE_DISEASES') then
    raise exception 'Unknown department %', v_dept using errcode = '22023';
  end if;
  if not app_private.can_access_department(v_dept) then
    raise exception 'You cannot add doctors to %', v_dept using errcode = '42501';
  end if;
  if coalesce(btrim(p->>'doctor_name'), '') = '' or coalesce(p->>'dedupe_key', '') = '' then
    raise exception 'Doctor name is required' using errcode = '22023';
  end if;

  select d.id, d.doctor_name into v_id, v_name
  from doctors d
  where d.department = v_dept
    and (d.dedupe_key = p->>'dedupe_key'
         or (nullif(p->>'email_norm', '') is not null and d.email_norm = p->>'email_norm')
         or (nullif(p->>'phone_norm', '') is not null and d.phone_norm = p->>'phone_norm'))
  order by (d.dedupe_key = p->>'dedupe_key') desc
  limit 1;
  if v_id is not null then
    doctor_id := v_id; created := false; existing_name := v_name;
    return next;
    return;
  end if;

  insert into doctors (
    department, sub_department, dedupe_key, doctor_name, qualification, specialty, category, institute,
    institute_address, city, state, country, contact_number, whatsapp_number, email,
    date_of_birth, date_of_anniversary, bdm, nsm, email_norm, phone_norm, name_norm, city_norm,
    data_issues, extra, manual_fields, origin
  ) values (
    v_dept, nullif(btrim(p->>'sub_department'), ''), p->>'dedupe_key', btrim(p->>'doctor_name'),
    nullif(btrim(p->>'qualification'), ''), nullif(btrim(p->>'specialty'), ''), nullif(p->>'category', ''),
    nullif(btrim(p->>'institute'), ''), nullif(btrim(p->>'institute_address'), ''), nullif(btrim(p->>'city'), ''),
    nullif(btrim(p->>'state'), ''), nullif(btrim(p->>'country'), ''), nullif(btrim(p->>'contact_number'), ''),
    nullif(btrim(p->>'whatsapp_number'), ''), nullif(btrim(p->>'email'), ''),
    nullif(p->>'date_of_birth', '')::date, nullif(p->>'date_of_anniversary', '')::date,
    nullif(btrim(p->>'bdm'), ''), nullif(btrim(p->>'nsm'), ''),
    nullif(p->>'email_norm', ''), nullif(p->>'phone_norm', ''), nullif(p->>'name_norm', ''),
    nullif(lower(btrim(p->>'city')), ''),
    coalesce(p->'data_issues', '[]'::jsonb),
    jsonb_strip_nulls(jsonb_build_object('added_via', 'Dashboard', 'added_by', p->>'added_by', 'notes', nullif(btrim(p->>'notes'), ''))),
    case when nullif(p->>'date_of_birth', '') is not null then '{"date_of_birth": true}'::jsonb else '{}'::jsonb end
      || case when nullif(p->>'date_of_anniversary', '') is not null then '{"date_of_anniversary": true}'::jsonb else '{}'::jsonb end,
    'manual'
  ) returning id into v_id;

  doctor_id := v_id; created := true; existing_name := null;
  return next;
end;
$$;

revoke all on function public.doctor_create(jsonb) from public, anon;
grant execute on function public.doctor_create(jsonb) to authenticated;
