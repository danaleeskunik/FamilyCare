import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Button, Callout, Card, CardHead, Empty, Icon, Ltr } from '../../components/ui'
import { supabase } from '../../lib/supabase'
import { channelOf } from '../../lib/source'
import { useStore } from '../../store/AppStore'
import { useAuth } from '../../store/AuthStore'
import { dueInputStyle, dueLabel, duePillStyle, dueRank, dueState, dueStyle, ensureFollowUpTodos, waReminderHref } from '../../lib/followUp'

type Status = 'new' | 'talked' | 'scheduled' | 'joined' | 'not_relevant'
type Kind = 'client' | 'partner'

/** Opening-call fields. Names match the new-client form / intake questionnaire where possible,
 *  so opening a client file prefills instead of re-typing (see openClient below). */
const EXTRA = [
  { key: 'contact_name', label: 'שם הפונה', ph: 'מי פנה אלינו' },
  { key: 'contact_relation', label: 'קרבה להורה', ph: 'בן / בת / בן זוג / אחר' },
  { key: 'area', label: 'מקום מגורים / עיר', ph: 'עיר ושכונה' },
  { key: 'language', label: 'שפה', ph: 'עברית / רוסית / אנגלית…' },
  { key: 'mobility', label: 'מוגבלויות / ניידות', ph: 'הולך לבד / מקל / הליכון / מדרגות' },
  { key: 'senses_memory', label: 'שמיעה / ראייה / זיכרון', ph: 'ברמה כללית בלבד' },
  { key: 'why_now', label: 'מה השתנה / למה פנו עכשיו', ph: 'מה גרם לפנייה דווקא עכשיו' },
  { key: 'needs', label: 'מה צריך מהמלווה', ph: 'חברה, קניות, ליווי לרופא, סדר בבית…' },
  { key: 'frequency', label: 'תדירות רצויה', ph: 'כמה ביקורים בשבוע, אורך, ימים' },
  { key: 'parent_consents', label: 'ההורה יודע ומסכים?', ph: 'יודע ומסכים / יודע, מהסס / עוד לא יודע' },
  { key: 'payer', label: 'מי משלם', ph: 'הבן / הבת / ההורה / מתחלקים' },
  { key: 'plan_fit', label: 'תקציב / מסלול מתאים', ph: 'הכרות ₪1,000 / Business / Platinum…' },
  { key: 'start_when', label: 'מתי להתחיל', ph: 'מיד / תאריך / אחרי אירוע' },
  { key: 'next_step', label: 'מה הצעד הבא', ph: 'ראיון בבית, שליחת הצעה…' },
] as const
type ExtraKey = (typeof EXTRA)[number]['key']
type Extras = Record<ExtraKey, string>
const emptyExtras = (): Extras => Object.fromEntries(EXTRA.map((f) => [f.key, ''])) as Extras

type Lead = { id: string; name: string; phone: string | null; email: string | null; source: string; status: Status; notes: string; createdAt: string; updatedAt: string; utmSource: string | null; utmCampaign: string | null; heardFrom: string | null; referrer: string | null; kind: Kind; followUpOn: string | null; lostReason: string; extras: Extras }
type Patch = Partial<{ status: Status; follow_up_on: string | null; lost_reason: string | null }>

const STATUSES: { value: Status; label: string }[] = [
  { value: 'new', label: 'חדש' },
  { value: 'talked', label: 'דיברנו' },
  { value: 'scheduled', label: 'קבענו לדבר' },
  { value: 'joined', label: 'לקוח' },
  { value: 'not_relevant', label: 'לא רלוונטי' },
]

type Row = { id: string; name: string; phone: string | null; email?: string | null; source?: string; status: Status; notes: string; created_at: string; updated_at: string; utm_source?: string | null; utm_campaign?: string | null; heard_from?: string | null; referrer?: string | null; kind?: Kind; follow_up_on?: string | null; lost_reason?: string | null } & Partial<Record<ExtraKey, string | null>>
const fromRow = (r: Row): Lead => {
  // Extras may be packed as labelled lines in notes (before migration 0050 runs):
  // parse them back into fields and keep only the free conversation text in notes.
  const extras = emptyExtras()
  const kept: string[] = []
  for (const line of (r.notes ?? '').split('\n')) {
    const m = line.match(/^([^:]{2,45}):\s*(.+)$/)
    const field = m ? EXTRA.find((f) => f.label === m[1].trim()) : undefined
    if (field && m) { extras[field.key] = m[2].trim(); continue }
    kept.push(line)
  }
  for (const f of EXTRA) if (r[f.key]) extras[f.key] = r[f.key] as string
  return {
    id: r.id, name: r.name, phone: r.phone, email: r.email ?? null, source: r.source ?? 'manual', status: r.status, notes: kept.join('\n').trim(),
    createdAt: r.created_at, updatedAt: r.updated_at, utmSource: r.utm_source ?? null, utmCampaign: r.utm_campaign ?? null,
    heardFrom: r.heard_from ?? null, referrer: r.referrer ?? null, kind: r.kind ?? 'client', followUpOn: r.follow_up_on ?? null, lostReason: r.lost_reason ?? '',
    extras,
  }
}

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

const grid: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(190px,1fr))', gap: 10 }

function ExtraFields({ values, onChange, onBlurSave }: { values: Extras; onChange: (k: ExtraKey, v: string) => void; onBlurSave?: () => void }) {
  return (
    <div style={grid}>
      {EXTRA.map((f) => (
        <label key={f.key} className="card-meta">{f.label}
          <input className="input" placeholder={f.ph} aria-label={f.label} value={values[f.key]} onChange={(e) => onChange(f.key, e.target.value)} onBlur={() => onBlurSave?.()} />
        </label>
      ))}
    </div>
  )
}

function LeadCard({ lead, onUpdate, onOpenClient, onNotes, onExtras, onIdentity, onDelete }: {
  lead: Lead; onUpdate: (id: string, p: Patch) => void; onOpenClient: ((l: Lead) => void) | null
  onNotes: (id: string, text: string, x: Extras) => Promise<void>; onExtras: (id: string, x: Extras, baseNotes: string) => Promise<void>
  onIdentity: (id: string, name: string, phone: string) => Promise<void>; onDelete: (id: string) => void
}) {
  const [name, setName] = useState(lead.name)
  const [phone, setPhone] = useState(lead.phone ?? '')
  const [notes, setNotes] = useState(lead.notes)
  const [extras, setExtras] = useState<Extras>(lead.extras)
  const [state, setState] = useState<'idle' | 'saving' | 'saved'>('idle')
  const [confirming, setConfirming] = useState(false)
  // "לא רלוונטי" cards collapse to one line; expand to see/edit everything.
  const [expanded, setExpanded] = useState(lead.status !== 'not_relevant')
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const dirty = useRef(false)
  const latest = useRef(notes)

  const flush = useCallback(async () => {
    clearTimeout(timer.current)
    if (!dirty.current) return
    dirty.current = false
    setState('saving')
    await onNotes(lead.id, latest.current, extras)
    setState('saved')
  }, [lead.id, onNotes, extras])

  useEffect(() => () => { clearTimeout(timer.current) }, [])

  const change = (v: string) => {
    setNotes(v); latest.current = v; dirty.current = true; setState('idle')
    clearTimeout(timer.current)
    timer.current = setTimeout(() => void flush(), 900)
  }

  const due = dueState(lead.followUpOn, lead.status)
  const summary = EXTRA.filter((f) => extras[f.key].trim()).map((f) => `${f.label}: ${extras[f.key].trim()}`)
  const wa = waNumber(lead.phone)
  if (lead.status === 'not_relevant' && !expanded) {
    return (
      <article className="lead not_relevant" style={{ padding: '8px 18px' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '4px 14px' }}>
          <strong>{lead.name}</strong>
          {lead.phone && <Ltr>{lead.phone}</Ltr>}
          <span className="card-meta">לא רלוונטי</span>
          {lead.lostReason && <span className="card-meta" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 420 }}>{lead.lostReason}</span>}
          <span style={{ marginInlineStart: 'auto' }}>
            <Button size="sm" variant="secondary" onClick={() => setExpanded(true)}>פתיחה</Button>
          </span>
        </div>
      </article>
    )
  }
  return (
    <article className={`lead ${lead.status}`} style={due ? dueStyle : undefined}>
      <div className="lead-top">
        <div className="lead-id">
          <strong>{lead.name}</strong>
          {due && <span style={duePillStyle}>{dueLabel(due)}{lead.followUpOn ? ` · ${lead.followUpOn}` : ''}</span>}
          {extras.contact_name && <span className="card-meta">פונה: {extras.contact_name}{extras.contact_relation ? ` (${extras.contact_relation})` : ''}</span>}
          {extras.area && <span className="card-meta">{extras.area}</span>}
          {lead.phone && <Ltr>{lead.phone}</Ltr>}
          {lead.email && <Ltr>{lead.email}</Ltr>}
          {lead.source === 'landing' && <span className="card-meta">מהאתר · {channelOf(lead)}{lead.utmCampaign ? ` (${lead.utmCampaign})` : ''}{lead.utmSource && lead.heardFrom ? ` · סיפרו: ${lead.heardFrom}` : ''}</span>}
        </div>
        <div className="lead-actions">
          <select className="input lead-status" aria-label={`סטטוס של ${lead.name}`} value={lead.status} onChange={(e) => {
            const status = e.target.value as Status
            onUpdate(lead.id, { status })
            if (status === 'joined') onOpenClient?.({ ...lead, extras })
          }}>
            {STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
          {lead.phone && <a className="icon-btn" href={`tel:${lead.phone.replace(/[^\d+]/g, '')}`} aria-label={`התקשרות אל ${lead.name}`} title="התקשרות"><Icon name="phone" size={18} /></a>}
          {wa && <a className="icon-btn" href={`https://wa.me/${wa}`} target="_blank" rel="noreferrer" aria-label={`WhatsApp אל ${lead.name}`} title="WhatsApp"><Icon name="message" size={18} /></a>}
          {due && <a className="btn secondary sm" href={waReminderHref({ kind: 'לקוח חדש', name: lead.name, phone: lead.phone, followUpOn: lead.followUpOn, nextStep: extras.next_step })} target="_blank" rel="noreferrer">תזכורת WhatsApp</a>}
          {lead.status === 'not_relevant' && <Button size="sm" variant="secondary" onClick={() => setExpanded(false)}>צמצום</Button>}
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
      {summary.length > 0 && <div className="card-meta">{summary.join(' · ')}</div>}
      <div>
        <strong style={{ fontSize: 15 }}>פרטי שיחת פתיחה — אפשר לערוך, נשמר ביציאה מהשדה</strong>
        <div style={{ ...grid, paddingTop: 10 }}>
          <label className="card-meta">שם ההורה
            <input className="input" aria-label="שם ההורה" value={name} onChange={(e) => setName(e.target.value)} onBlur={() => { if (name.trim() && name !== lead.name) void onIdentity(lead.id, name.trim(), phone) }} /></label>
          <label className="card-meta">טלפון
            <input className="input" aria-label="טלפון" inputMode="tel" dir="ltr" value={phone} onChange={(e) => setPhone(e.target.value)} onBlur={() => { if (phone !== (lead.phone ?? '')) void onIdentity(lead.id, name.trim() || lead.name, phone) }} /></label>
        </div>
        <div style={{ paddingTop: 10 }}>
          <ExtraFields values={extras} onChange={(k, v) => setExtras((x) => ({ ...x, [k]: v }))} onBlurSave={() => void onExtras(lead.id, extras, notes)} />
        </div>
      </div>
      <label className="lead-extra"><span>תאריך מעקב</span>
        <input className="input" type="date" dir="ltr" style={due ? dueInputStyle : undefined} value={lead.followUpOn ?? ''} onChange={(e) => onUpdate(lead.id, { follow_up_on: e.target.value || null })} />
      </label>
      {lead.status === 'not_relevant' && (
        <label className="lead-extra"><span>מה הסיבה?</span>
          <input className="input" maxLength={300} defaultValue={lead.lostReason} onBlur={(e) => { const v = e.target.value.trim(); if (v !== lead.lostReason) onUpdate(lead.id, { lost_reason: v || null }) }} />
        </label>
      )}
      {lead.status === 'joined' && (onOpenClient
        ? <div><Button size="sm" variant="secondary" icon="plus" onClick={() => onOpenClient({ ...lead, extras })}>פתיחת תיק לקוח</Button></div>
        : <div className="card-meta">את תיק הלקוח פותחים המנהלים.</div>)}
      <textarea className="input lead-notes" rows={2} placeholder="תוכן השיחה: מה דובר, מה חשוב לזכור" aria-label={`תוכן שיחה עם ${lead.name}`} value={notes} onChange={(e) => change(e.target.value)} onBlur={() => void flush()} />
      <div className="card-meta">{state === 'saving' ? 'שומר…' : state === 'saved' ? 'נשמר' : ago(lead.updatedAt)}</div>
    </article>
  )
}

export default function Leads() {
  const { openForm } = useStore()
  const { role } = useAuth()
  const [leads, setLeads] = useState<Lead[]>([])
  const [loading, setLoading] = useState(true)
  const [setupNeeded, setSetupNeeded] = useState(false)
  const [colsMissing, setColsMissing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState<'all' | Status>('all')
  const [q, setQ] = useState('')
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [status, setStatus] = useState<Status>('new')
  const [followUp, setFollowUp] = useState('')
  const [notes, setNotes] = useState('')
  const [extras, setExtras] = useState<Extras>(emptyExtras)
  const [adding, setAdding] = useState(false)

  useEffect(() => {
    let alive = true
    void (async () => {
      const { data, error: e } = await supabase.from('leads').select('*').order('created_at', { ascending: false })
      if (!alive) return
      if (e) { if (isMissingTable(e)) setSetupNeeded(true); else setError('לא הצלחנו לטעון את הלידים. אפשר לרענן ולנסות שוב.') }
      else {
        const list = (data ?? []) as Row[]
        setLeads(list.map(fromRow))
        // Opening-call columns (migration 0050) may not exist yet; then extras are packed into notes.
        if (list.length > 0 && !('contact_name' in list[0])) setColsMissing(true)
        if (list.length === 0) {
          const probe = await supabase.from('leads').select('contact_name').limit(1)
          if (probe.error) setColsMissing(true)
        }
      }
      setLoading(false)
    })()
    return () => { alive = false }
  }, [])

  const packNotes = (x: Extras, base: string) =>
    [base, ...EXTRA.filter((f) => x[f.key].trim()).map((f) => `${f.label}: ${x[f.key].trim()}`)].filter(Boolean).join('\n')

  const add = async (ev: React.FormEvent) => {
    ev.preventDefault()
    if (!name.trim() || !phone.trim()) return
    setAdding(true); setError(null)
    const base = { name: name.trim(), phone: phone.trim(), kind: 'client', status, follow_up_on: followUp || null }
    const payload = colsMissing
      ? { ...base, notes: packNotes(extras, notes.trim()) }
      : { ...base, notes: notes.trim(), ...Object.fromEntries(EXTRA.map((f) => [f.key, extras[f.key].trim() || null])) }
    const { data, error: e } = await supabase.from('leads').insert(payload).select('*').single()
    setAdding(false)
    if (e || !data) { setError('לא הצלחנו להוסיף. אפשר לנסות שוב.'); return }
    const lead = fromRow(data as Row)
    if (colsMissing) lead.extras = extras
    setLeads((cur) => [lead, ...cur])
    setName(''); setPhone(''); setNotes(''); setExtras(emptyExtras()); setStatus('new'); setFollowUp('')
  }

  const update = useCallback(async (id: string, p: Patch) => {
    const prev = leads
    setLeads((cur) => cur.map((l) => (l.id === id ? {
      ...l, status: p.status ?? l.status,
      followUpOn: p.follow_up_on !== undefined ? p.follow_up_on : l.followUpOn,
      lostReason: p.lost_reason !== undefined ? p.lost_reason ?? '' : l.lostReason,
      updatedAt: new Date().toISOString(),
    } : l)))
    const { error: e } = await supabase.from('leads').update(p).eq('id', id)
    if (e) { setLeads(prev); setError('לא הצלחנו לעדכן. אפשר לנסות שוב.') }
  }, [leads])

  /** Prefill the new-client form + intake questionnaire from the opening call, so nothing is typed twice. */
  const openClient = useCallback((l: Lead) => {
    const x = l.extras
    const plan = /top/i.test(x.plan_fit) ? 'top_platinum' : /platinum|פלטינום/i.test(x.plan_fit) ? 'platinum' : /business|ביזנס/i.test(x.plan_fit) ? 'basic' : /הכרות|היכרות|intro|1,?000/.test(x.plan_fit) ? 'intro' : ''
    const intake = {
      orderer_phone: l.phone ?? '', orderer_relation: x.contact_relation, why_now: x.why_now,
      knows_about_us: x.parent_consents, visits_week: x.frequency, mobility: x.mobility,
      sum_plan: x.plan_fit, meet_parent: x.start_when,
      typical_week: [x.needs && `מה צריך מהמלווה: ${x.needs}`, x.language && `שפה: ${x.language}`, x.senses_memory && `שמיעה/ראייה/זיכרון: ${x.senses_memory}`, x.payer && `מי משלם: ${x.payer}`, l.notes].filter(Boolean).join('\n'),
    }
    openForm('client', {
      orderer: x.contact_name || l.name, ordererPhone: l.phone ?? '', clientName: l.name,
      address: x.area, mobilityNotes: x.mobility, cognitiveNotes: x.senses_memory, planId: plan,
      intake: JSON.stringify(intake),
    })
  }, [openForm])

  const saveNotes = useCallback(async (id: string, text: string, x: Extras) => {
    const packed = colsMissing ? packNotes(x, text.trim()) : text
    const { error: e } = await supabase.from('leads').update({ notes: packed }).eq('id', id)
    if (e) setError('לא הצלחנו לשמור את תוכן השיחה.')
    else setLeads((cur) => cur.map((l) => (l.id === id ? { ...l, notes: text, extras: x, updatedAt: new Date().toISOString() } : l)))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [colsMissing])

  const saveExtras = useCallback(async (id: string, x: Extras, baseNotes: string) => {
    setLeads((cur) => cur.map((l) => (l.id === id ? { ...l, extras: x, updatedAt: new Date().toISOString() } : l)))
    const payload = colsMissing
      ? { notes: packNotes(x, baseNotes.trim()) }
      : Object.fromEntries(EXTRA.map((f) => [f.key, x[f.key].trim() || null]))
    const { error: e } = await supabase.from('leads').update(payload).eq('id', id)
    if (e) setError('לא הצלחנו לשמור את פרטי השיחה.')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [colsMissing])

  const saveIdentity = useCallback(async (id: string, name: string, phone: string) => {
    const { error: e } = await supabase.from('leads').update({ name, phone: phone.trim() || null }).eq('id', id)
    if (e) setError('לא הצלחנו לשמור את השם או הטלפון.')
    else setLeads((cur) => cur.map((l) => (l.id === id ? { ...l, name, phone: phone.trim() || null, updatedAt: new Date().toISOString() } : l)))
  }, [])

  const remove = useCallback(async (id: string) => {
    const prev = leads
    setLeads((cur) => cur.filter((l) => l.id !== id))
    const { error: e } = await supabase.from('leads').delete().eq('id', id)
    if (e) { setLeads(prev); setError('לא הצלחנו למחוק.') }
  }, [leads])

  const ofKind = useMemo(() => leads.filter((l) => l.kind === 'client'), [leads])
  const counts = useMemo(() => {
    const c: Record<string, number> = { all: ofKind.length }
    for (const l of ofKind) c[l.status] = (c[l.status] ?? 0) + 1
    return c
  }, [ofKind])

  const channels = useMemo(() => {
    const since = Date.now() - 30 * 24 * 3600 * 1000
    const m = new Map<string, { month: number; total: number; joined: number }>()
    for (const l of ofKind) {
      const key = channelOf(l)
      const c = m.get(key) ?? { month: 0, total: 0, joined: 0 }
      c.total += 1
      if (new Date(l.createdAt).getTime() >= since) c.month += 1
      if (l.status === 'joined') c.joined += 1
      m.set(key, c)
    }
    return [...m.entries()].sort((a, b) => b[1].month - a[1].month || b[1].total - a[1].total)
  }, [ofKind])

  const dueLeads = ofKind.filter((l) => dueState(l.followUpOn, l.status))
  useEffect(() => {
    void ensureFollowUpTodos('לקוח חדש', '/admin/leads', dueLeads.map((l) => ({ name: l.name, phone: l.phone, followUpOn: l.followUpOn as string, nextStep: l.extras.next_step })))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dueLeads.map((l) => `${l.id}${l.followUpOn}`).join(',')])
  const shown = [...ofKind].sort((a, b) => dueRank(a.followUpOn, a.status) - dueRank(b.followUpOn, b.status) || (a.followUpOn ?? '9999').localeCompare(b.followUpOn ?? '9999')).filter((l) => (filter === 'all' || l.status === filter) && (!q.trim() || `${l.name} ${l.phone ?? ''} ${l.email ?? ''} ${l.notes} ${Object.values(l.extras).join(' ')}`.toLowerCase().includes(q.trim().toLowerCase())))

  if (setupNeeded) {
    return (
      <Callout tone="warning" title="הערה">
        רשימת הלקוחות החדשים עוד לא מוכנה במערכת. צריך עדכון מערכת קצר, ואז מרעננים את העמוד.
      </Callout>
    )
  }

  return (
    <>
      {colsMissing && (
        <Callout tone="warning" title="הערה">
          <p>חלק מהשדות יישמרו בהערות עד לעדכון מערכת קצר.</p>
        </Callout>
      )}
      <Card flush>
        <CardHead title="לקוחות חדשים">
          <span className="card-meta">שיחת פתיחה עם משפחה. רק שם ההורה וטלפון חובה, השאר לפי מה שעולה בשיחה.</span>
        </CardHead>
        <form onSubmit={add} style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: '14px 18px' }}>
          <div style={grid}>
            <label className="card-meta">שם ההורה *
              <input className="input" placeholder="שם ההורה" aria-label="שם ההורה" value={name} onChange={(e) => setName(e.target.value)} required />
            </label>
            <label className="card-meta">טלפון *
              <input className="input" placeholder="טלפון" aria-label="טלפון" inputMode="tel" dir="ltr" value={phone} onChange={(e) => setPhone(e.target.value)} required />
            </label>
            <label className="card-meta">סטטוס
              <select className="input" aria-label="סטטוס" value={status} onChange={(e) => setStatus(e.target.value as Status)}>
                {STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
              </select>
            </label>
            <label className="card-meta">תאריך מעקב
              <input className="input" type="date" dir="ltr" aria-label="תאריך מעקב" value={followUp} onChange={(e) => setFollowUp(e.target.value)} />
            </label>
          </div>
          <div>
            <strong style={{ fontSize: 15 }}>פרטי שיחת פתיחה</strong>
            <div className="card-meta" style={{ marginBottom: 8 }}>מקום מגורים, שפה, מוגבלויות, למה פנו ומה צריך — ממלאים מה שעולה בשיחה, עובר אחר כך לתיק הלקוח.</div>
            <ExtraFields values={extras} onChange={(k, v) => setExtras((x) => ({ ...x, [k]: v }))} />
          </div>
          <textarea className="input" rows={2} placeholder="תוכן השיחה: מה דובר, מה חשוב לזכור" aria-label="תוכן השיחה" value={notes} onChange={(e) => setNotes(e.target.value)} />
          <div><Button type="submit" icon="plus" disabled={adding || !name.trim() || !phone.trim()}>הוספה</Button></div>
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
                {channels.map(([n, c]) => <tr key={n}><td className="name">{n}</td><td className="num">{c.month}</td><td className="num">{c.total}</td><td className="num">{c.joined}</td></tr>)}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {dueLeads.length > 0 && (
        <div role="alert" style={{ background: '#d92d20', color: '#fff', fontWeight: 700, borderRadius: 12, padding: '10px 16px' }}>
          🔴 {dueLeads.length} מעקבים להיום או שעברו — הם ראשונים ברשימה, מסומנים באדום. נוצרה גם משימה ב"משימות לטיפול".
        </div>
      )}
      <div className="lead-bar">
        <input className="search" placeholder="חיפוש לפי שם, טלפון, עיר או הערות" aria-label="חיפוש לקוחות חדשים" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="lead-chips" role="group" aria-label="סינון לפי סטטוס">
          <button type="button" className={`chip ${filter === 'all' ? 'active' : ''}`} aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>הכול {counts.all}</button>
          {STATUSES.map((s) => (
            <button key={s.value} type="button" className={`chip ${filter === s.value ? 'active' : ''}`} aria-pressed={filter === s.value} onClick={() => setFilter(s.value)}>{s.label} {counts[s.value] ?? 0}</button>
          ))}
        </div>
      </div>

      {loading ? <p className="muted" role="status">טוענת…</p>
        : shown.length === 0 ? <Empty text={ofKind.length === 0 ? 'עוד אין כאן רשומות. מוסיפים את הראשונה למעלה, עם שם וטלפון.' : 'אין לקוחות חדשים שמתאימים לחיפוש או לסינון.'} />
        : <div className="lead-list">{shown.map((l) => <LeadCard key={l.id} lead={l} onUpdate={update} onOpenClient={role === 'admin' ? openClient : null} onNotes={saveNotes} onExtras={saveExtras} onIdentity={saveIdentity} onDelete={remove} />)}</div>}
    </>
  )
}
