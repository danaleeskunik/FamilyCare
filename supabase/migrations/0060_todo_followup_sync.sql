-- 0060: follow-up tasks follow the lead's current date (Alon 29.12: יורם had a
-- meeting on 11.1 but his task stayed overdue at the top with the old date,
-- and "פתיחה" only opened the leads tab, not his card).
-- 1. One-time sync of existing open follow-up tasks to the lead's date + card link.
-- 2. remind_lead_followups() now updates an existing task instead of only
--    inserting, and links to the specific card (?lead=<id>).

update public.admin_todos t
set due_on = coalesce(l.follow_up_at::date, l.follow_up_on),
    link = (case when l.kind = 'partner' then '/admin/bizdev' else '/admin/leads' end) || '?lead=' || l.id,
    updated_at = now()
from public.leads l
where not t.done
  and t.title in ('מעקב לקוח חדש: ' || l.name, 'מעקב פיתוח עסקי: ' || l.name)
  and l.status not in ('joined', 'not_relevant')
  and coalesce(l.follow_up_at::date, l.follow_up_on) is not null;

update public.admin_todos t
set done = true, updated_at = now()
from public.leads l
where not t.done
  and t.title in ('מעקב לקוח חדש: ' || l.name, 'מעקב פיתוח עסקי: ' || l.name)
  and (l.status in ('joined', 'not_relevant')
       or coalesce(l.follow_up_at::date, l.follow_up_on) is null);

create or replace function public.remind_lead_followups() returns void
language plpgsql security definer set search_path = public, vault, net as $$
declare
  r record;
  k text;
  rows_html text := '';
  n int := 0;
  kind_label text;
  link text;
  due date;
begin
  -- Sync/close existing tasks first, so a moved meeting moves its task.
  update public.admin_todos t
  set due_on = coalesce(l.follow_up_at::date, l.follow_up_on),
      link = (case when l.kind = 'partner' then '/admin/bizdev' else '/admin/leads' end) || '?lead=' || l.id,
      updated_at = now()
  from public.leads l
  where not t.done
    and t.title in ('מעקב לקוח חדש: ' || l.name, 'מעקב פיתוח עסקי: ' || l.name)
    and l.status not in ('joined', 'not_relevant')
    and coalesce(l.follow_up_at::date, l.follow_up_on) is not null;

  update public.admin_todos t
  set done = true, updated_at = now()
  from public.leads l
  where not t.done
    and t.title in ('מעקב לקוח חדש: ' || l.name, 'מעקב פיתוח עסקי: ' || l.name)
    and (l.status in ('joined', 'not_relevant')
         or coalesce(l.follow_up_at::date, l.follow_up_on) is null);

  for r in
    select * from public.leads
    where coalesce(follow_up_at::date, follow_up_on) is not null
      and coalesce(follow_up_at::date, follow_up_on) <= current_date
      and status not in ('not_relevant', 'joined')
    order by coalesce(follow_up_at::date, follow_up_on)
  loop
    kind_label := case when r.kind = 'partner' then 'פיתוח עסקי' else 'לקוח חדש' end;
    due := coalesce(r.follow_up_at::date, r.follow_up_on);
    link := (case when r.kind = 'partner' then '/admin/bizdev' else '/admin/leads' end) || '?lead=' || r.id;
    if not exists (
      select 1 from public.admin_todos
      where title = 'מעקב ' || kind_label || ': ' || r.name and not done
    ) then
      insert into public.admin_todos (title, details, due_on, created_by, link)
      values ('מעקב ' || kind_label || ': ' || r.name,
              nullif(concat_ws(E'\n',
                case when r.phone is not null then 'טלפון: ' || r.phone end,
                case when due < current_date then 'המעקב עבר (' || to_char(due, 'DD/MM/YYYY') || ')' end), ''),
              due, null, link);
      n := n + 1;
      rows_html := rows_html || format(
        '<tr><td><b>%s</b></td><td>%s</td><td dir="ltr" style="text-align:right">%s</td><td>%s</td></tr>',
        public._html(kind_label), public._html(r.name),
        public._html(coalesce(r.phone, '-')), to_char(due, 'DD/MM/YYYY'));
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
  exception when others then null;
  end;
end $$;
revoke all on function public.remind_lead_followups() from public, anon, authenticated;
