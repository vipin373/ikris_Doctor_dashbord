-- KOL drug brief (Email) templates use the Ikris drug update email (same as Drug Intelligence → Email):
-- "Dear Dr. …", intro line, Drug Name / Manufacturer / Active Ingredient / approvals (FDA, EMA, PMDA),
-- Indication, Limitations of Use, Dosage Form, Marketing Status, closing, source links.
-- Apply together with the code release that knows {{drug_update_email}} (older code would block the variable).

update public.message_templates
set body = '{{drug_update_email}}',
    subject = '{{drug_with_ingredient}}: New {{regulator}} Approval',
    updated_at = now()
where name = 'KOL drug brief – Email'
  and channel = 'EMAIL'
  and body <> '{{drug_update_email}}';
