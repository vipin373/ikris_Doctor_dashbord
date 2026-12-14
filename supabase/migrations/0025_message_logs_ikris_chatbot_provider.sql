-- WhatsApp can also go out through the Ikris chatbot (n8n -> WhatsApp Cloud API).
do $$
declare c text;
begin
  select conname into c from pg_constraint where conrelid = 'public.message_logs'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%provider%';
  if c is not null then execute format('alter table public.message_logs drop constraint %I', c); end if;
end $$;
alter table public.message_logs add constraint message_logs_provider_check check (provider in ('CUNNEKT', 'SMTP', 'IKRIS_CHATBOT'));
