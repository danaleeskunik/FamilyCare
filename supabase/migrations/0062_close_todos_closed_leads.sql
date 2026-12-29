-- 0062: a red / not-relevant / closed lead has no follow-up task (Alon 29.12,
-- Edna Aphek stayed overdue in משימות לטיפול while red in לידים).
-- Match by card link, normalized title, or phone in the task details.
update public.admin_todos t
set done = true, updated_at = now()
from public.leads l
where not t.done
  and l.status in ('joined', 'not_relevant', 'closed', 'irrelevant', 'lost', 'archived', 'done')
  and (
    t.link like '%lead=' || l.id || '%'
    or lower(trim(t.title)) in (
      lower('מעקב לקוח חדש: ' || trim(l.name)),
      lower('מעקב פיתוח עסקי: ' || trim(l.name)))
    or (l.phone is not null and length(regexp_replace(l.phone, '\D', '', 'g')) >= 9
        and regexp_replace(coalesce(t.details, ''), '\D', '', 'g')
            like '%' || regexp_replace(l.phone, '\D', '', 'g') || '%')
  );
