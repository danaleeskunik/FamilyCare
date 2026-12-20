-- 0052: daily follow-up reminders for leads (לקוחות חדשים + פיתוח עסקי).
-- Creates a task in "משימות לטיפול" for every open lead whose follow_up_on is
-- today or past (once per lead+date), and emails a summary to the office via
-- Resend when the resend_api_key secret exists. Safe to run more than once.
-- The app also creates these tasks when an admin opens the tab, so reminders
-- work even before this migration runs; cron makes them arrive on their own.

create or replace function public.remind_lead_followups() returns void
language plpgsql security definer set search_path = public, vault, net as $$
declare
  r record;
  k text;
  rows_html text := '';
  n int := 0;
  kind_label text;
  link text;
begin
  for r in
    select * from public.leads
    where follow_up_on is not null and follow_up_on <= current_date
      and status not in ('not_relevant', 'joined')
    order by follow_up_on
  loop
    kind_label := case when r.kind = 'partner' then 'פיתוח עסקי' else 'לקוח חדש' end;
    link := case when r.kind = 'partner' then '/admin/bizdev' else '/admin/leads' end;
    if not exists (
      select 1 from public.admin_todos
      where title = 'מעקב ' || kind_label || ': ' || r.name and due_on = r.follow_up_on
    ) then
      insert into public.admin_todos (title, details, due_on, created_by, link)
      values ('מעקב ' || kind_label || ': ' || r.name,
              nullif(concat_ws(E'\n',
                case when r.phone is not null then 'טלפון: ' || r.phone end,
                case when r.follow_up_on < current_date then 'המעקב עבר (' || to_char(r.follow_up_on, 'DD/MM/YYYY') || ')' end), ''),
              r.follow_up_on, null, link);
      n := n + 1;
      rows_html := rows_html || format(
        '<tr><td><b>%s</b></td><td>%s</td><td dir="ltr" style="text-align:right">%s</td><td>%s</td></tr>',
        public._html(kind_label), public._html(r.name),
        public._html(coalesce(r.phone, '-')), to_char(r.follow_up_on, 'DD/MM/YYYY'));
    end if;
  end loop;

  if n = 0 then return; end if;
  begin
    select decrypted_secret into k from vault.decrypted_secrets where name = 'resend_api_key' limit 1;
    if k is not null then
      perform net.http_post(
        url := 'https://api.resend.com/emails',
        headers := jsonb_build_object('Authorization', 'Bearer ' || k, 'Content-Type', 'application/json'),
        body := jsonb_build_object(
          'from', 'Family Care <notifications@myfamilycareclub.com>',
          'to', jsonb_build_array('office@myfamilycareclub.com'),
          'subject', 'תזכורת מעקב: ' || n || ' לידים להיום',
          'html', '<div dir="rtl" style="font-family:Arial,sans-serif;font-size:16px"><p>מעקבים שמחכים היום או שעברו:</p><table cellpadding="6">' || rows_html || '</table><p>הם מסומנים באדום בראש הרשימה, וגם כמשימה ב"משימות לטיפול".</p></div>'
        )
      );
    end if;
  exception when others then null;  -- an email problem must never block reminders
  end;
end $$;
revoke all on function public.remind_lead_followups() from public, anon, authenticated;

-- Daily at 05:00 UTC (07:00 Israel winter / 08:00 summer), if pg_cron is available.
do $$
begin
  create extension if not exists pg_cron;
  perform cron.schedule('lead-followup-reminders', '0 5 * * *',
    'select public.remind_lead_followups()');
exception when others then
  raise notice 'pg_cron not enabled (%); the app creates follow-up tasks when an admin opens the tab.', sqlerrm;
end $$;
