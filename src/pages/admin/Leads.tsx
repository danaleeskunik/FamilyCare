import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Button, Callout, Card, CardHead, Empty, Icon, Ltr } from '../../components/ui'
import { supabase } from '../../lib/supabase'
import { channelOf } from '../../lib/source'
import { useStore } from '../../store/AppStore'
import { useAuth } from '../../store/AuthStore'

type Status = 'new' | 'talked' | 'scheduled' | 'joined' | 'not_relevant'
type Kind = 'client' | 'partner'
type Lead = { id: string; name: string; phone: string | null; email: string | null; source: string; status: Status; notes: string; createdAt: string; updatedAt: string; utmSource: string | null; utmCampaign: string | null; heardFrom: string | null; referrer: string | null; kind: Kind; followUpOn: string | null; lostReason: string }
type Patch = Partial<{ status: Status; kind: Kind; follow_up_on: string | null; lost_reason: string | null }>

const KINDS: { value: Kind; label: string }[] = [{ value: 'client', label: 'לקוחות' }, { value: 'partner', label: 'לידים' }]

const STATUSES: { value: Status; label: string }[] = [
  { value: 'new', label: 'חדש' },
  { value: 'talked', label: 'דיברנו' },
  { value: 'scheduled', label: 'קבענו לדבר' },
  { value: 'joined', label: 'לקוח' },
  { value: 'not_relevant', label: 'לא רלוונטי' },
]

type Row = { id: string; name: string; phone: string | null; email?: string | null; source?: string; status: Status; notes: string; created_at: string; updated_at: string; utm_source?: string | null; utm_campaign?: string | null; heard_from?: string | null; referrer?: string | null; kind?: Kind; follow_up_on?: string | null; lost_reason?: string | null }
const fromRow = (r: Row): Lead => ({ id: r.id, name: r.name, phone: r.phone, email: r.email ?? null, source: r.source ?? 'manual', status: r.status, notes: r.notes, createdAt: r.created_at, updatedAt: r.updated_at, utmSource: r.utm_source ?? null, utmCampaign: r.utm_campaign ?? null, heardFrom: r.heard_from ?? null, referrer: r.referrer ?? null, kind: r.kind ?? 'client', followUpOn: r.follow_up_on ?? null, lostReason: r.lost_reason ?? '' })

/** Israeli mobile/landline → international digits for wa.me; null if there is no usable number. */
function waNumber(phone: string | null): string | null {
  const d = (phone ?? '').replace(/\D/g, '')
  if (d.length < 8) return null
  if (d.startsWith('972')) return d
  return d.startsWith('0') ? `972${d.slice(1)}` : `972${d}`
}

function ago(iso: string): string {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000)
  if (m < 1) return 'עודכן עכשיו'
  if (m < 60) return `עודכן לפני ${m} דקות`
  const h = Math.round(m / 60)
  if (h < 24) return `עודכן לפני ${h} שעות`
  const d = Math.round(h / 24)
  return `עודכן לפני ${d} ימים`
}

const isMissingTable = (e: { code?: string; message?: string } | null) => !!e && (e.code === '42P01' || e.code === 'PGRST205' || /schema cache|does not exist/i.test(e.message ?? ''))

function LeadCard({ lead, onUpdate, onOpenClient, onNotes, onDelete }: {
  lead: Lead; onUpdate: (id: string, p: Patch) => void; onOpenClient: ((l: Lead) => void) | null; onNotes: (id: string, text: string) => Promise<void>; onDelete: (id: string) => void
}) {
  const [notes, setNotes] = useState(lead.notes)
  const [state, setState] = useState<'idle' | 'saving' | 'saved'>('idle')
  const [confirming, setConfirming] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const dirty = useRef(false)
  const latest = useRef(notes)

  const flush = useCallback(async () => {
    clearTimeout(timer.current)
    if (!dirty.current) return
    dirty.current = false
    setState('saving')
    await onNotes(lead.id, latest.current)
    setState('saved')
  }, [lead.id, onNotes])

  useEffect(() => () => { clearTimeout(timer.current); if (dirty.current) void onNotes(lead.id, latest.current) }, [lead.id, onNotes])

  const change = (v: string) => {
    setNotes(v); latest.current = v; dirty.current = true; setState('idle')
    clearTimeout(timer.current)
    timer.current = setTimeout(() => void flush(), 900)
  }

  const wa = waNumber(lead.phone)
  return (
    <article className={`lead ${lead.status}`}>
      <div className="lead-top">
        <div className="lead-id">
          <strong>{lead.name}</strong>
          {lead.phone && <Ltr>{lead.phone}</Ltr>}
          {lead.email && <Ltr>{lead.email}</Ltr>}
          {lead.source === 'landing' && <span className="card-meta">מהאתר · {channelOf(lead)}{lead.utmCampaign ? ` (${lead.utmCampaign})` : ''}{lead.utmSource && lead.heardFrom ? ` · סיפרו: ${lead.heardFrom}` : ''}</span>}
        </div>
        <div className="lead-actions">
          <select className="input lead-status" aria-label={`סטטוס של ${lead.name}`} value={lead.status} onChange={(e) => {
            const status = e.target.value as Status
            onUpdate(lead.id, { status })
            if (status === 'joined') onOpenClient?.(lead)
          }}>
            {STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
          <select className="input lead-status" aria-label={`סוג של ${lead.name}`} value={lead.kind} onChange={(e) => onUpdate(lead.id, { kind: e.target.value as Kind })}>
            {KINDS.map((k) => <option key={k.value} value={k.value}>ב{k.label}</option>)}
          </select>
          {lead.phone && <a className="icon-btn" href={`tel:${lead.phone.replace(/[^\d+]/g, '')}`} aria-label={`התקשרות אל ${lead.name}`} title="התקשרות"><Icon name="phone" size={18} /></a>}
          {wa && <a className="icon-btn" href={`https://wa.me/${wa}`} target="_blank" rel="noreferrer" aria-label={`WhatsApp אל ${lead.name}`} title="WhatsApp"><Icon name="message" size={18} /></a>}
          {confirming ? (
            <span className="lead-confirm">
              <Button size="sm" variant="danger" onClick={() => onDelete(lead.id)}>מחיקה</Button>
              <Button size="sm" variant="quiet" onClick={() => setConfirming(false)}>ביטול</Button>
            </span>
          ) : (
            <button type="button" className="icon-btn danger" aria-label={`מחיקת ${lead.name}`} title="מחיקה" onClick={() => setConfirming(true)}><Icon name="trash" size={18} /></button>
          )}
        </div>
      </div>
      {lead.status === 'scheduled' && (
        <label className="lead-extra"><span>מתי קבענו לדבר?</span>
          <input className="input" type="date" dir="ltr" value={lead.followUpOn ?? ''} onChange={(e) => onUpdate(lead.id, { follow_up_on: e.target.value || null })} />
        </label>
      )}
      {lead.status === 'not_relevant' && (
        <label className="lead-extra"><span>מה הסיבה?</span>
          <input className="input" maxLength={300} defaultValue={lead.lostReason} onBlur={(e) => { const v = e.target.value.trim(); if (v !== lead.lostReason) onUpdate(lead.id, { lost_reason: v || null }) }} />
        </label>
      )}
      {lead.status === 'joined' && (onOpenClient
        ? <div><Button size="sm" variant="secondary" icon="plus" onClick={() => onOpenClient(lead)}>פתיחת תיק לקוח</Button></div>
        : <div className="card-meta">את תיק הלקוח פותחים המנהלים.</div>)}
      <textarea className="input lead-notes" rows={2} placeholder="הערות: מה דובר, מה הצעד הבא" aria-label={`הערות על ${lead.name}`} value={notes} onChange={(e) => change(e.target.value)} onBlur={() => void flush()} />
      <div className="card-meta">{state === 'saving' ? 'שומר…' : state === 'saved' ? 'נשמר' : ago(lead.updatedAt)}</div>
    </article>
  )
}

export default function Leads() {
  const { openForm } = useStore()
  const { role } = useAuth()
  const [kind, setKind] = useState<Kind>('client')
  const [leads, setLeads] = useState<Lead[]>([])
  const [loading, setLoading] = useState(true)
  const [setupNeeded, setSetupNeeded] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState<'all' | Status>('all')
  const [q, setQ] = useState('')
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [adding, setAdding] = useState(false)

  useEffect(() => {
    let alive = true
    void (async () => {
      const { data, error: e } = await supabase.from('leads').select('*').order('created_at', { ascending: false })
      if (!alive) return
      if (e) { if (isMissingTable(e)) setSetupNeeded(true); else setError('לא הצלחנו לטעון את הלידים. אפשר לרענן ולנסות שוב.') }
      else setLeads((data as Row[]).map(fromRow))
      setLoading(false)
    })()
    return () => { alive = false }
  }, [])

  const add = async (ev: React.FormEvent) => {
    ev.preventDefault()
    if (!name.trim()) return
    setAdding(true); setError(null)
    const { data, error: e } = await supabase.from('leads').insert({ name: name.trim(), phone: phone.trim() || null, ...(kind === 'partner' ? { kind } : {}) }).select('*').single()
    setAdding(false)
    if (e || !data) { setError('לא הצלחנו להוסיף את הליד. אפשר לנסות שוב.'); return }
    setLeads((cur) => [fromRow(data as Row), ...cur]); setName(''); setPhone('')
  }

  const update = useCallback(async (id: string, p: Patch) => {
    const prev = leads
    setLeads((cur) => cur.map((l) => (l.id === id ? {
      ...l, status: p.status ?? l.status, kind: p.kind ?? l.kind,
      followUpOn: p.follow_up_on !== undefined ? p.follow_up_on : l.followUpOn,
      lostReason: p.lost_reason !== undefined ? p.lost_reason ?? '' : l.lostReason,
      updatedAt: new Date().toISOString(),
    } : l)))
    const { error: e } = await supabase.from('leads').update(p).eq('id', id)
    if (e) { setLeads(prev); setError('לא הצלחנו לעדכן את הליד. בדקי שהרצת את 0048.') }
  }, [leads])

  const openClient = useCallback((l: Lead) => openForm('client', { orderer: l.name, ordererPhone: l.phone ?? '' }), [openForm])

  const saveNotes = useCallback(async (id: string, text: string) => {
    const { error: e } = await supabase.from('leads').update({ notes: text }).eq('id', id)
    if (e) setError('לא הצלחנו לשמור את ההערה.')
    else setLeads((cur) => cur.map((l) => (l.id === id ? { ...l, notes: text, updatedAt: new Date().toISOString() } : l)))
  }, [])

  const remove = useCallback(async (id: string) => {
    const prev = leads
    setLeads((cur) => cur.filter((l) => l.id !== id))
    const { error: e } = await supabase.from('leads').delete().eq('id', id)
    if (e) { setLeads(prev); setError('לא הצלחנו למחוק את הליד.') }
  }, [leads])

  const ofKind = useMemo(() => leads.filter((l) => l.kind === kind), [leads, kind])
  const counts = useMemo(() => {
    const c: Record<string, number> = { all: ofKind.length }
    for (const l of ofKind) c[l.status] = (c[l.status] ?? 0) + 1
    return c
  }, [ofKind])

  // Which channels bring inquiries: how many in the last 30 days and in total, and how many of them joined.
  const channels = useMemo(() => {
    const since = Date.now() - 30 * 24 * 3600 * 1000
    const m = new Map<string, { month: number; total: number; joined: number }>()
    for (const l of leads) {
      const key = channelOf(l)
      const c = m.get(key) ?? { month: 0, total: 0, joined: 0 }
      c.total += 1
      if (new Date(l.createdAt).getTime() >= since) c.month += 1
      if (l.status === 'joined') c.joined += 1
      m.set(key, c)
    }
    return [...m.entries()].sort((a, b) => b[1].month - a[1].month || b[1].total - a[1].total)
  }, [leads])

  const shown = ofKind.filter((l) => (filter === 'all' || l.status === filter) && (!q.trim() || `${l.name} ${l.phone ?? ''} ${l.email ?? ''} ${l.notes}`.toLowerCase().includes(q.trim().toLowerCase())))

  if (setupNeeded) {
    return (
      <Callout tone="warning" title="צריך להקים את טבלת הלידים">
        הטבלה עוד לא קיימת במסד הנתונים. מריצים פעם אחת ב-SQL Editor של Supabase את הקובץ <Ltr>supabase/upgrade_0013_leads.sql</Ltr>, ואז מרעננים את העמוד.
      </Callout>
    )
  }

  return (
    <>
      <div className="lead-chips" role="group" aria-label="סוג">
        {KINDS.map((k) => <button key={k.value} type="button" className={`chip ${kind === k.value ? 'active' : ''}`} aria-pressed={kind === k.value} onClick={() => { setKind(k.value); setFilter('all') }}>{k.label} {leads.filter((l) => l.kind === k.value).length}</button>)}
      </div>

      <Card flush>
        <CardHead title={kind === 'client' ? 'לקוחות' : 'לידים'}>
          <span className="card-meta">{kind === 'client' ? 'משפחות ואנשים שאנחנו בקשר איתם לפני ההצטרפות' : 'מקורות אחרים: בנקים, ביטוח, ארגונים ועוד'}</span>
        </CardHead>
        <form className="lead-add" onSubmit={add}>
          <input className="input" placeholder="שם" aria-label="שם" value={name} onChange={(e) => setName(e.target.value)} required />
          <input className="input" placeholder="טלפון" aria-label="טלפון" inputMode="tel" dir="ltr" value={phone} onChange={(e) => setPhone(e.target.value)} />
          <Button type="submit" icon="plus" disabled={adding || !name.trim()}>הוספה</Button>
        </form>
      </Card>

      {error && <Callout tone="warning" title="משהו לא הצליח">{error}</Callout>}

      {channels.length > 0 && (
        <Card flush>
          <CardHead title="מאיפה מגיעות הפניות" />
          <div className="table-wrap">
            <table>
              <thead><tr><th>ערוץ</th><th>30 הימים האחרונים</th><th>סה"כ</th><th>הצטרפו</th></tr></thead>
              <tbody>
                {channels.map(([name, c]) => <tr key={name}><td className="name">{name}</td><td className="num">{c.month}</td><td className="num">{c.total}</td><td className="num">{c.joined}</td></tr>)}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <div className="lead-bar">
        <input className="search" placeholder="חיפוש לפי שם, טלפון או הערות" aria-label="חיפוש לידים" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="lead-chips" role="group" aria-label="סינון לפי סטטוס">
          <button type="button" className={`chip ${filter === 'all' ? 'active' : ''}`} aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>הכול {counts.all}</button>
          {STATUSES.map((s) => (
            <button key={s.value} type="button" className={`chip ${filter === s.value ? 'active' : ''}`} aria-pressed={filter === s.value} onClick={() => setFilter(s.value)}>{s.label} {counts[s.value] ?? 0}</button>
          ))}
        </div>
      </div>

      {loading ? <p className="muted" role="status">טוענת…</p>
        : shown.length === 0 ? <Empty text={ofKind.length === 0 ? 'עוד אין כאן רשומות. מוסיפים את הראשונה למעלה, עם שם וטלפון.' : 'אין לידים שמתאימים לחיפוש או לסינון.'} />
        : <div className="lead-list">{shown.map((l) => <LeadCard key={l.id} lead={l} onUpdate={update} onOpenClient={role === 'admin' ? openClient : null} onNotes={saveNotes} onDelete={remove} />)}</div>}
    </>
  )
}
