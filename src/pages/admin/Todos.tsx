import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button, Callout, Card, CardHead, Empty, Ltr, RowActions } from '../../components/ui'
import { TextAreaField, TextField } from '../../components/Fields'
import { CompactCard, useSingleOpen } from '../../components/CompactCard'
import { supabase } from '../../lib/supabase'
import { useStore } from '../../store/AppStore'
import { TODAY } from '../../data/model'
import { formatDM, parseISO } from '../../lib/dates'

type Todo = { id: string; title: string; details: string; dueOn: string | null; done: boolean; link: string | null }
type Row = { id: string; title: string; details: string | null; due_on: string | null; done: boolean; link?: string | null }
const fromRow = (r: Row): Todo => ({ id: r.id, title: r.title, details: r.details ?? '', dueOn: r.due_on, done: r.done, link: r.link ?? null })
const missing = (e: { code?: string; message?: string } | null) => !!e && (['42P01', 'PGRST205'].includes(e.code ?? '') || /schema cache|does not exist/i.test(e.message ?? ''))
const blank = { id: null as string | null, title: '', details: '', dueOn: '' }

/** The owner's and managers' list of things to take care of: add, edit, tick off, delete. */
export default function Todos() {
  const { notify } = useStore()
  const [items, setItems] = useState<Todo[]>([])
  const [loading, setLoading] = useState(true)
  const [setup, setSetup] = useState(false)
  const [editing, setEditing] = useState<typeof blank | null>(null)
  const [err, setErr] = useState('')
  const [removing, setRemoving] = useState<string | null>(null)
  const { openId, toggle: toggleOpen } = useSingleOpen()

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('admin_todos').select('*').order('due_on', { ascending: true, nullsFirst: false }).order('created_at', { ascending: true })
    if (error) { if (missing(error)) setSetup(true); else notify('לא הצלחנו לטעון את המשימות'); setLoading(false); return }
    let list = (data as Row[]).map(fromRow)
    // Reconcile follow-up tasks with the lead's current date: a meeting moved
    // to a future date (e.g. יורם, 11.1) must move its task with it, not stay
    // overdue at the top with the old date. Link opens the specific card.
    try {
      const { data: leads } = await supabase.from('leads').select('id,name,phone,status,kind,follow_up_on,follow_up_at')
      if (leads) {
        type LeadRow = { id: string; name: string; phone: string | null; status: string; kind: string | null; follow_up_on: string | null; follow_up_at: string | null }
        const norm = (x: string) => x.trim().replace(/\s+/g, ' ').toLowerCase()
        const digits = (x: string | null | undefined) => (x ?? '').replace(/\D/g, '').replace(/^972/, '0')
        const byTitle = new Map<string, LeadRow>()
        for (const l of leads as LeadRow[]) {
          byTitle.set(norm(`מעקב לקוח חדש: ${l.name}`), l)
          byTitle.set(norm(`מעקב פיתוח עסקי: ${l.name}`), l)
        }
        list = await Promise.all(list.map(async (t) => {
          if (t.done) return t
          const lead = (leads as LeadRow[]).find((l) => t.link?.includes(`lead=${l.id}`)) ?? byTitle.get(norm(t.title)) ?? (leads as LeadRow[]).find((l) => digits(l.phone).length >= 9 && digits(t.details).includes(digits(l.phone)))
          if (!lead) return t
          const tab = lead.kind === 'partner' ? '/admin/bizdev' : '/admin/leads'
          const link = `${tab}?lead=${lead.id}`
          const dueOn = (lead.follow_up_at || lead.follow_up_on || '').slice(0, 10) || null
          const closed = ['joined', 'not_relevant', 'closed', 'irrelevant', 'lost', 'archived', 'done'].includes(lead.status) || !dueOn
          if (closed) {
            await supabase.from('admin_todos').update({ done: true, link, updated_at: new Date().toISOString() }).eq('id', t.id)
            return { ...t, done: true, link }
          }
          if (t.dueOn !== dueOn || t.link !== link) {
            await supabase.from('admin_todos').update({ due_on: dueOn, link, updated_at: new Date().toISOString() }).eq('id', t.id)
            return { ...t, dueOn, link }
          }
          return t
        }))
      }
    } catch { /* reconciliation must never break the list */ }
    setItems(list); setLoading(false)
  }, [notify])
  useEffect(() => { void load() }, [load])

  const save = async () => {
    if (!editing) return
    if (!editing.title.trim()) { setErr('כתבי מה צריך לטפל'); return }
    const row = { title: editing.title.trim(), details: editing.details.trim() || null, due_on: editing.dueOn || null, updated_at: new Date().toISOString() }
    const { error } = editing.id ? await supabase.from('admin_todos').update(row).eq('id', editing.id) : await supabase.from('admin_todos').insert(row)
    if (error) { console.error('todo save failed', error); notify('לא הצלחנו לשמור. נסי שוב.'); return }
    setEditing(null); setErr(''); void load()
  }
  const toggle = async (t: Todo) => {
    setItems((cur) => cur.map((x) => (x.id === t.id ? { ...x, done: !x.done } : x)))
    const { error } = await supabase.from('admin_todos').update({ done: !t.done, updated_at: new Date().toISOString() }).eq('id', t.id)
    if (error) { notify('לא הצלחנו לעדכן'); void load() }
  }
  const remove = async (id: string) => {
    setRemoving(null)
    const { error } = await supabase.from('admin_todos').delete().eq('id', id)
    if (error) { notify('לא הצלחנו למחוק'); return }
    setItems((cur) => cur.filter((x) => x.id !== id))
  }

  if (setup) {
    return (
      <Callout tone="warning" title="צריך להקים את רשימת המשימות">
        מריצים פעם אחת ב-SQL Editor של Supabase את הקובץ <Ltr>supabase/upgrade_0022_admin_todos.sql</Ltr>, ואז מרעננים.
      </Callout>
    )
  }

  // Overdue first (oldest first), then today, then future in order, no date last.
  const rank = (t: Todo) => (!t.dueOn ? 3 : t.dueOn < TODAY ? 0 : t.dueOn === TODAY ? 1 : 2)
  const byDate = (a: Todo, b: Todo) => rank(a) - rank(b) || (a.dueOn ?? '9999-12-31').localeCompare(b.dueOn ?? '9999-12-31')
  const open = items.filter((t) => !t.done).sort(byDate)
  const done = items.filter((t) => t.done).sort(byDate)
  const traffic = (t: Todo) => (!t.dueOn ? 'none' : t.dueOn < TODAY ? 'overdue' : t.dueOn === TODAY ? 'today' : 'future')
  const dueLabel = (t: Todo) => (!t.dueOn ? 'בלי תאריך' : t.dueOn < TODAY && !t.done ? `באיחור · ${formatDM(parseISO(t.dueOn))}` : t.dueOn === TODAY ? 'היום' : formatDM(parseISO(t.dueOn)))
  const phoneOf = (t: Todo) => t.details.match(/0\d[\d-]{7,}\d/)?.[0] ?? null
  const row = (t: Todo) => {
    const expanded = openId === t.id
    return (
      <CompactCard key={t.id} badge={<><span className={`biz-traffic-dot ${traffic(t)}`} /> {dueLabel(t)}</>}
        badgeClass={traffic(t) === 'overdue' && !t.done ? 'red' : traffic(t) === 'today' ? 'orange' : traffic(t) === 'future' ? 'green' : 'neutral'}
        name={<span className="row" style={{ gap: 8 }}><input type="checkbox" className="todo-check" checked={t.done} onChange={() => void toggle(t)} aria-label={`סימון ״${t.title}״ כבוצע`} /><span className={t.done ? 'todo-title-done' : undefined}>{t.link && !t.done ? <Link to={t.link} style={{ color: 'inherit' }}>{t.title}</Link> : t.title}</span></span>}
        phone={phoneOf(t)} expanded={expanded} onToggle={() => toggleOpen(t.id)}
        toneClass={`todo-compact${t.done ? ' done' : ''}`}
        actions={t.link && !t.done ? <Link className="btn secondary sm" to={t.link}>פתיחה</Link> : undefined}>
        <div className="entity-detail">
          {t.details && <p className="card-meta" style={{ whiteSpace: 'pre-wrap', lineHeight: 1.5 }}>{t.details}</p>}
          <div className="lead-card-row">
            {t.link && !t.done && <Link className="btn secondary sm" to={t.link}>פתיחה</Link>}
            <span style={{ marginInlineStart: 'auto' }}>
              {removing === t.id
                ? <span className="lead-confirm"><Button size="sm" variant="danger" onClick={() => void remove(t.id)}>מחיקה</Button><Button size="sm" variant="quiet" onClick={() => setRemoving(null)}>ביטול</Button></span>
                : <RowActions what={`המשימה ${t.title}`} onEdit={() => { setErr(''); setEditing({ id: t.id, title: t.title, details: t.details, dueOn: t.dueOn ?? '' }) }} onDelete={() => setRemoving(t.id)} />}
            </span>
          </div>
        </div>
      </CompactCard>
    )
  }
  return (
    <>
      <Card flush>
        {!openId && <CardHead title="משימות לטיפול">
          <span className="card-meta">{open.length} פתוחות</span>
          {!editing && <Button size="sm" icon="plus" onClick={() => { setErr(''); setEditing(blank) }}>משימה חדשה</Button>}
        </CardHead>}
        {!openId && editing && (
          <div className="inset stack" style={{ gap: 10, margin: '0 18px 14px' }}>
            <TextField label="מה צריך לטפל?" value={editing.title} onChange={(e) => setEditing({ ...editing, title: e.target.value })} error={err} />
            <TextAreaField label="פרטים (לא חובה)" value={editing.details} onChange={(v) => setEditing({ ...editing, details: v })} rows={3} />
            <TextField label="עד מתי (לא חובה)" type="date" value={editing.dueOn} onChange={(e) => setEditing({ ...editing, dueOn: e.target.value })} />
            <div className="row" style={{ gap: 8 }}>
              <Button size="sm" onClick={() => void save()}>שמירה</Button>
              <Button size="sm" variant="quiet" onClick={() => { setEditing(null); setErr('') }}>ביטול</Button>
            </div>
          </div>
        )}
        {loading ? <p className="muted" role="status" style={{ padding: 18 }}>טוענת…</p>
          : openId ? <div className="entity-list">{items.filter((t) => t.id === openId).map(row)}</div>
          : open.length === 0 ? <div style={{ padding: 18 }}><Empty text="אין משימות פתוחות. אפשר להוסיף את הראשונה." /></div>
          : <div className="entity-list">{open.map(row)}</div>}
      </Card>
      {!openId && done.length > 0 && (
        <Card flush>
          <CardHead title="הושלמו"><span className="card-meta">{done.length}</span></CardHead>
          <div className="entity-list">{done.map(row)}</div>
        </Card>
      )}
    </>
  )
}
