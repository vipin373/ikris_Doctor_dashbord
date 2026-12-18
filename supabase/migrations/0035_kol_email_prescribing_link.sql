-- KOL drug brief (Email): a working link to the full prescribing information, after "What is …".
-- {{read_link}} = FDA: DailyMed label; EMA: EPAR product information; PMDA: PMDA page.
-- Applied together with the code release that points read_link at the prescribing information.

update public.message_templates
set body = replace(body,
  '<p style="margin:0 0 8px">{{mechanism}}</p>',
  '<p style="margin:0 0 8px">{{mechanism}}</p>' || E'\n' ||
  '<p style="margin:0 0 8px"><a href="{{read_link}}" style="color:#0b63c5;text-decoration:underline">' ||
  case regulator when 'EMA' then 'Read the product information (EMA)'
                 when 'PMDA' then 'See the PMDA approval record (Japan)'
                 else 'Read the full prescribing information' end || '</a></p>'),
    updated_at = now()
where name = 'KOL drug brief – Email'
  and body like '%{{mechanism}}</p>%'
  and body not like '%{{read_link}}%';
