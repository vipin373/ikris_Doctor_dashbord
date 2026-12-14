-- Email sequence: a reminder can be Email 1, 2 or 3 of a follow-up sequence.
alter table public.scheduled_reminders add column if not exists step smallint not null default 1 check (step between 1 and 3);
alter table public.scheduled_reminders add column if not exists step_label text;
