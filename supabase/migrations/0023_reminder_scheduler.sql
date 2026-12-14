-- Reminder Scheduler: saved reminder groups (separate from the NPP doctor_groups table) and scheduled reminders.
-- Nothing here sends a message. A scheduled reminder is a dated to-do; messages still go
-- through the normal campaign preview -> approve -> send flow.

create table if not exists public.reminder_groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 120),
  color text not null default 'blue' check (color in ('blue','green','amber','red','purple','gold')),
  description text,
  filters jsonb not null default '{}'::jsonb,
  doctor_ids uuid[] not null default '{}',
  created_by uuid references auth.users(id) default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.scheduled_reminders (
  id uuid primary key default gen_random_uuid(),
  doctor_id uuid not null references public.doctors(id) on delete cascade,
  due_date date not null,
  interval_days int not null check (interval_days between 1 and 730),
  channels text[] not null check (channels <@ array['WHATSAPP','EMAIL']::text[] and cardinality(channels) > 0),
  include_read_listen boolean not null default true,
  re_remind_days int check (re_remind_days is null or re_remind_days between 1 and 365),
  status text not null default 'PENDING' check (status in ('PENDING','IN_CAMPAIGN','SENT','CANCELLED')),
  campaign_id uuid,
  group_id uuid references public.reminder_groups(id) on delete set null,
  note text,
  created_by uuid references auth.users(id) default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  done_at timestamptz
);
create index if not exists scheduled_reminders_due_idx on public.scheduled_reminders (status, due_date);
create index if not exists scheduled_reminders_doctor_idx on public.scheduled_reminders (doctor_id);
create unique index if not exists scheduled_reminders_unique_open
  on public.scheduled_reminders (doctor_id, due_date) where status in ('PENDING','IN_CAMPAIGN');

alter table public.reminder_groups enable row level security;
alter table public.scheduled_reminders enable row level security;

drop policy if exists reminder_groups_all on public.reminder_groups;
create policy reminder_groups_all on public.reminder_groups for all to authenticated
  using (true) with check (true);

drop policy if exists scheduled_reminders_all on public.scheduled_reminders;
create policy scheduled_reminders_all on public.scheduled_reminders for all to authenticated
  using (exists (select 1 from public.doctors d where d.id = doctor_id and app_private.can_access_department(d.department)))
  with check (exists (select 1 from public.doctors d where d.id = doctor_id and app_private.can_access_department(d.department)));

grant select, insert, update, delete on public.reminder_groups to authenticated;
grant select, insert, update, delete on public.scheduled_reminders to authenticated;
revoke all on public.reminder_groups from anon;
revoke all on public.scheduled_reminders from anon;
