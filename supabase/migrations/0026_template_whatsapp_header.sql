-- WhatsApp templates imported from the Ikris chatbot can have an image / video / document header.
alter table public.message_templates add column if not exists whatsapp_header_format text check (whatsapp_header_format is null or whatsapp_header_format in ('IMAGE','VIDEO','DOCUMENT','TEXT'));
alter table public.message_templates add column if not exists whatsapp_header_media_url text;
