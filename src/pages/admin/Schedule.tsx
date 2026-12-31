import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { Button, Card, Icon } from '../../components/ui'
import { useStore } from '../../store/AppStore'
import { DAY_NAMES, addDays, formatDM, parseISO, startOfWeek, toISO } from '../../lib/dates'
import { TODAY } from '../../data/model'

type LeadRow = { id: string; name: string; kind: string | null; status: string; follow_up_on: string | null; follow_up_at: string | null; next_step: string | null }
type TodoEvent = { id: string; title: string; details: string | null; due_on: string | null; link: string | null }
type Ev = { id: string; date: string; time: string; kind: string; color: string; name: string; status: string; href?: string; taskId?: string }

const STATUS_HE: Record<string, string> = {
  new: 'חדש', scheduled: 'קבענו פגישה', talked: 'דיברנו', joined: 'לקוח/ספק', not_relevant: 'לא רלוונטי',
  planned: 'מתוכנן', confirmed: 'אושר', in_progress: 'בליווי עכשיו', completed: 'הסתיים',
}

/** Real local hour of a stored timestamp — never an invented default hour. */
const localHM = (iso: string) => {
  const d = new Date(iso)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}
const localDate = (iso: string) => toISO(new Date(iso))

export default function Schedule() {
  const { tasks, slots, vendors, generateNow, openForm } = useStore()
  const [leadRows, setLeadRows] = useState<LeadRow[]>([])
  const [todoEvents, setTodoEvents] = useState<TodoEvent[]>([])
  // Refetch when the store refreshes (e.g. right after an event is added), so a
  // new lead / business-development event shows in the calendar immediately.
  useEffect(() => {
    void supabase.from('leads')
      .select('id,name,kind,status,follow_up_on,follow_up_at,next_step')
      .not('follow_up_on', 'is', null)
      .then(({ data }) => setLeadRows((data ?? []) as LeadRow[]))
    // Companion / supplier meetings from "אירוע חדש" are dated office items.
    void supabase.from('admin_todos').select('id,title,details,due_on,link')
      .like('title', 'אירוע %').eq('done', false)
      .then(({ data }) => setTodoEvents((data ?? []) as TodoEvent[]))
  }, [tasks])
  const [anchor, setAnchor] = useState(parseISO(TODAY))
  const weekStart = startOfWeek(anchor)
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i))
  const dayIsos = days.map(toISO)

  const weekTasks = tasks.filter((t) => t.date >= dayIsos[0] && t.date <= dayIsos[6] && t.statusKey !== 'cancelled')
  const unassigned = slots.filter((s) => s.active && !s.staffId).length

  const events: Ev[] = [
    ...weekTasks.map((t) => {
      const vendor = t.vendorId ? vendors.find((v) => v.id === t.vendorId) : null
      const kind = vendor ? 'ספק' : t.staffId ? 'ליווי' : 'לקוח'
      const who = vendor ? `לקוח: ${t.client}` : t.who ? `מלווה: ${t.who}` : ''
      return {
        id: t.id, date: t.date, time: t.end ? `${t.time}–${t.end}` : t.time, kind,
        color: vendor ? '#e8710a' : t.staffId ? '#34a853' : '#0b6e7a',
        name: vendor ? vendor.name : t.client,
        status: [STATUS_HE[t.statusKey] ?? t.statusKey, who, t.task, t.location && !t.task.includes(t.location) ? `כתובת: ${t.location}` : ''].filter(Boolean).join(' · '),
        taskId: t.id,
      }
    }),
    ...leadRows
      .filter((l) => l.status !== 'not_relevant')
      .map((l) => {
        // The real stored hour, in local time. No hour stored = "בלי שעה",
        // never a made-up 09:00.
        const date = l.follow_up_at ? localDate(l.follow_up_at) : (l.follow_up_on ?? '')
        const time = l.follow_up_at ? localHM(l.follow_up_at) : 'בלי שעה'
        const partner = l.kind === 'partner'
        return {
          id: l.id, date, time,
          kind: partner ? 'פיתוח עסקי' : 'ליד',
          color: partner ? '#d6336c' : '#1a73e8',
          name: l.name,
          status: [STATUS_HE[l.status] ?? l.status, l.next_step].filter(Boolean).join(' · '),
          href: partner ? `/admin/bizdev?lead=${l.id}` : `/admin/leads?lead=${l.id}`,
        }
      })
      .filter((e) => e.date >= dayIsos[0] && e.date <= dayIsos[6]),
    ...todoEvents
      .map((t) => {
        const m = t.title.match(/^אירוע (מלווה|ספק): (.+?) · (\d{2}:\d{2})$/)
        if (!m || !t.due_on) return null
        const companion = m[1] === 'מלווה'
        const lines = (t.details ?? '').split('\n').filter((x) => !x.startsWith('שעה:'))
        return {
          id: t.id, date: t.due_on, time: m[3],
          kind: m[1], color: companion ? '#7b3fa0' : '#e8710a', name: m[2],
          status: ['קבענו פגישה', ...lines].join(' · '),
          href: t.link ?? undefined,
        } as Ev
      })
      .filter((e): e is Ev => !!e && e.date >= dayIsos[0] && e.date <= dayIsos[6]),
  ]
  const sortKey = (e: Ev) => (e.time === 'בלי שעה' ? '99:99' : e.time)

  return (
    <Card flush>
      <div className="card-head">
        <div className="row" style={{ gap: 6 }}>
          <button className="icon-btn" aria-label="שבוע קודם" onClick={() => setAnchor(addDays(anchor, -7))}><Icon name="chevron-right" /></button>
          <h2 style={{ minWidth: 150, textAlign: 'center' }} aria-live="polite">{formatDM(days[0])} – {formatDM(days[6])}</h2>
          <button className="icon-btn" aria-label="שבוע הבא" onClick={() => setAnchor(addDays(anchor, 7))}><Icon name="chevron-left" /></button>
          <Button variant="secondary" size="sm" onClick={() => setAnchor(parseISO(TODAY))}>השבוע</Button>
        </div>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <h2>יומן</h2>
          <Button variant="secondary" size="sm" onClick={generateNow}>עדכון לו"ז לחודש הקרוב</Button>
          <Button size="sm" icon="plus" onClick={() => openForm('task', { event: '1' })}>אירוע חדש</Button>
        </div>
      </div>
      <p className="card-meta" style={{ padding: '10px 18px' }}>
        כל הפגישות במקום אחד, בשעה האמיתית שלהן: לקוח טורקיז · ליווי ירוק · מלווה סגול · ספק כתום · ליד כחול · פיתוח עסקי ורוד.
        בכל פגישה: צבע סוג, שם עם מי, סטטוס בתהליך.
        {unassigned > 0 && <> · <strong>ביקורים קבועים ללא מלווה/ת: {unassigned}</strong> (משבצים מתיק הלקוח)</>}
      </p>
      <div className="cal-scroll">
        {/* Seven equal day columns, and nothing below the calendar. */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7,1fr)', minWidth: 980 }}>
          {days.map((d, i) => {
            const iso = dayIsos[i]
            const dayEvents = events.filter((e) => e.date === iso).sort((a, b) => sortKey(a).localeCompare(sortKey(b)))
            return (
              <div key={iso} style={{ borderInlineStart: i ? '1px solid var(--border-hair)' : undefined, minHeight: 220, display: 'flex', flexDirection: 'column' }}>
                <div style={{ padding: '10px 12px', background: iso === TODAY ? 'var(--tint)' : 'var(--field)', color: iso === TODAY ? 'var(--brand-header)' : undefined, borderBottom: '1px solid var(--border-card)', font: '700 13px var(--font-ui)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                  <span>{DAY_NAMES[i]} <span className="num">{formatDM(d)}</span></span>
                  <button type="button" className="pill-action" aria-label={`אירוע חדש ב${DAY_NAMES[i]} ${formatDM(d)}`} onClick={() => openForm('task', { event: '1', date: iso })}>+ אירוע</button>
                </div>
                <div className="stack" style={{ gap: 6, padding: 8 }}>
                  {dayEvents.map((e) => {
                    const inner = (
                      <>
                        <div className="t">{e.time}</div>
                        <div><span style={{ background: e.color, color: '#fff', borderRadius: 999, padding: '2px 10px', fontWeight: 800 }}>{e.kind}</span></div>
                        <div style={{ fontWeight: 800, fontSize: 15 }}>{e.name}</div>
                        <div className="w">{e.status}</div>
                      </>
                    )
                    return e.href
                      ? <Link key={e.id} className="evt" style={{ borderInlineStart: `6px solid ${e.color}`, display: 'block' }} to={e.href}>{inner}</Link>
                      : <button key={e.id} type="button" className="evt" style={{ borderInlineStart: `6px solid ${e.color}` }} onClick={() => openForm('task', { id: e.taskId ?? '' })}>{inner}</button>
                  })}
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </Card>
  )
}
