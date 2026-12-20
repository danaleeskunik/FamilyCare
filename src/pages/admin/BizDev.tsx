import { useCallback, useEffect, useState } from 'react'
import { Button, Callout, Card, CardHead, Empty, Icon, Ltr } from '../../components/ui'
import { supabase } from '../../lib/supabase'
import { BIZ_SEEDS, CALL_BLOCKS, PRIORITY_LABEL, priorityOf, priorityScore, type Priority } from '../../data/bizSeeds'
import { dueInputStyle, dueLabel, duePillStyle, dueRank, dueState, dueStyle, ensureFollowUpTodos, waReminderHref } from '../../lib/followUp'

type Status = 'new' | 'talked' | 'scheduled' | 'joined' | 'not_relevant'
type Row = { id: string; name: string; phone: string | null; email?: string | null; status: Status; notes: string; created_at: string; updated_at: string; kind?: string; follow_up_on?: string | null; area?: string | null; audience?: string | null; next_step?: string | null; contact_date?: string | null; org_type?: string | null }

const STATUSES: { value: Status; label: string }[] = [
  { value: 'new', label: 'חדש' }, { value: 'talked', label: 'דיברנו' },
  { value: 'scheduled', label: 'קבענו לדבר' }, { value: 'joined', label: 'נסגר / שותף' },
  { value: 'not_relevant', label: 'לא רלוונטי' },
]
const ORG_TYPES = ['מפנה', 'דיור מוגן', 'קאנטרי', 'עירייה', 'מעסיק', 'פמילי אופיס', 'קהילה', 'אחר']
const SEND_OPTIONS = ['', 'לשלוח פלייר', 'לשלוח וואן-פייג׳ר', 'לשלוח פלייר ווואן-פייג׳ר', 'נשלח', 'לא צריך']

/** Call fields that have no DB column yet. They are stored as labelled lines at the
 *  end of notes (under a marker) and parsed back, so editing works before/after
 *  migration 0051 without showing any code to the user. */
const MARKER = '--- פרטי שיחה ---'
const EXTRA = [
  { key: 'contact_person', label: 'איש קשר ותפקיד', ph: 'עם מי דיברנו, מה התפקיד' },
  { key: 'website', label: 'אתר', ph: 'קישור לאתר' },
  { key: 'need', label: 'מה הם צריכים / אפשרות שיתוף פעולה', ph: 'מה יכול לעבוד בינינו' },
  { key: 'objection', label: 'התנגדות / חסם', ph: 'מה עוצר אותם' },
  { key: 'result', label: 'תוצאה', ph: 'איך הסתיימה השיחה' },
] as const
type ExtraKey = (typeof EXTRA)[number]['key'] | 'send_material'
type Extras = Record<ExtraKey, string>
const emptyExtras = (): Extras => ({ contact_person: '', website: '', need: '', objection: '', result: '', send_material: '' })

/** Labels that may appear as structured lines in notes (seeded / pre-migration rows). */
const NOTE_LABELS: Record<string, string> = {
  'אזור': 'area', 'קהל יעד': 'audience', 'סוג': 'org_type', 'צעד הבא': 'next_step',
  'תאריך שיחה': 'contact_date', 'עדיפות': '_priority',
  'איש קשר ותפקיד': 'contact_person', 'אתר': 'website',
  'מה הם צריכים / אפשרות שיתוף פעולה': 'need', 'התנגדות / חסם': 'objection',
  'לשלוח חומר': 'send_material', 'תוצאה': 'result', 'מייל': 'email',
}

type Fields = {
  name: string; phone: string; email: string; org_type: string; area: string
  contact_date: string; audience: string; notes: string; next_step: string
  follow_up_on: string; status: Status; extras: Extras
}

/** Split a row into editable fields: description text stays in notes, labelled
 *  lines become fields. Email/website found inside seed descriptions prefill too. */

/** Seed descriptions came from research files: English fragments, URLs, emails,
 *  verification codes. Show Alon clean short Hebrew only. */
function cleanDescription(raw: string): string {
  const parts = raw
    .replace(/https?:\/\/[^\s·]+/g, ' ')
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, ' ')
    .split(/[·|\n]/)
    .map((x) => x.trim()
      .replace(/^(למה|קשר|גישה|עדיפות|הערה|מקור)\s*:\s*/, '')
      .replace(/\b(Trigger|Caution|Note|Possible|Verified|Unverified|via|Top 10)\b.*$/i, '')
      .replace(/\s+[VU](\s|$)/g, ' ')
      .replace(/[\w-]+\.(co\.il|com|org\.il|net|info|biz)\b/g, '')
      .replace(/\(?\d{2,4}[- ]\d{3,4}[- ]?\d{0,4}\)?/g, '')
      .trim())
    .filter((x) => {
      if (x.length < 4) return false
      const he = (x.match(/[א-ת]/g) ?? []).length
      const en = (x.match(/[A-Za-z]/g) ?? []).length
      return he >= 4 && he >= en * 0.7
    })
  const seen = new Set<string>()
  const out: string[] = []
  for (const x of parts) { const k = x.slice(0, 30); if (!seen.has(k)) { seen.add(k); out.push(x) } }
  return out.slice(0, 3).join(' · ').slice(0, 320)
}

function fieldsOf(r: Row): Fields {
  const extras = emptyExtras()
  const parsed: Record<string, string> = {}
  const kept: string[] = []
  for (const line of (r.notes ?? '').split('\n')) {
    if (line.trim() === MARKER) continue
    const m = line.match(/^([^:]{2,45}):\s*(.+)$/)
    const key = m ? NOTE_LABELS[m[1].trim()] : undefined
    if (key && m) { parsed[key] = m[2].trim(); continue }
    kept.push(line)
  }
  const rawNotes = kept.join('\n').trim()
  const notes = cleanDescription(rawNotes) || rawNotes.split('\n')[0]?.slice(0,120) || ''
  for (const f of EXTRA) extras[f.key] = parsed[f.key] ?? ''
  extras.send_material = parsed.send_material ?? ''
  if (!extras.website) extras.website = rawNotes.match(/https?:\/\/[^\s]+/)?.[0] ?? ''
  return {
    name: r.name, phone: r.phone ?? '',
    email: r.email ?? parsed.email ?? rawNotes.match(/[\w.+-]+@[\w-]+\.[\w.]+/)?.[0] ?? '',
    org_type: r.org_type ?? parsed.org_type ?? 'מפנה',
    area: r.area ?? parsed.area ?? '',
    contact_date: r.contact_date ?? parsed.contact_date ?? '',
    audience: r.audience ?? parsed.audience ?? '',
    notes, next_step: r.next_step ?? parsed.next_step ?? '',
    follow_up_on: r.follow_up_on ?? '', status: r.status, extras,
  }
}

function packNotes(f: Fields, setupNeeded: boolean): string {
  const lines = [f.notes.trim(), MARKER]
  for (const x of EXTRA) if (f.extras[x.key].trim()) lines.push(`${x.label}: ${f.extras[x.key].trim()}`)
  if (f.extras.send_material) lines.push(`לשלוח חומר: ${f.extras.send_material}`)
  if (setupNeeded) {
    if (f.area.trim()) lines.push(`אזור: ${f.area.trim()}`)
    if (f.audience.trim()) lines.push(`קהל יעד: ${f.audience.trim()}`)
    lines.push(`סוג: ${f.org_type}`)
    if (f.next_step.trim()) lines.push(`צעד הבא: ${f.next_step.trim()}`)
    if (f.contact_date) lines.push(`תאריך שיחה: ${f.contact_date}`)
  }
  return lines.filter(Boolean).join('\n')
}

const waNumber = (phone: string | null) => {
  const d = (phone ?? '').replace(/\D/g, '')
  if (d.length < 8) return null
  return d.startsWith('972') ? d : d.startsWith('0') ? `972${d.slice(1)}` : `972${d}`
}
const today = () => new Date().toISOString().slice(0, 10)
const grid: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(190px,1fr))', gap: 10 }

export default function BizDev() {
  const [rows, setRows] = useState<Row[]>([])
  const [loading, setLoading] = useState(true)
  const [setupNeeded, setSetupNeeded] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [prio, setPrio] = useState<'all' | Priority>('all')
  const [callView, setCallView] = useState(false)
  const [saving, setSaving] = useState(false)
  const blank = (): Fields => ({ name: '', phone: '', email: '', org_type: 'מפנה', area: '', contact_date: today(), audience: '', notes: '', next_step: '', follow_up_on: '', status: 'new', extras: emptyExtras() })
  const [form, setForm] = useState<Fields>(blank)

  const load = useCallback(async () => {
    const { data, error: e } = await supabase.from('leads').select('*').eq('kind', 'partner').order('created_at', { ascending: false })
    if (e) setError('לא הצלחנו לטעון. אפשר לרענן ולנסות שוב.')
    else {
      const list = (data ?? []) as Row[]
      setRows(list)
      if (list.length > 0 && !('area' in list[0])) setSetupNeeded(true)
      if (list.length === 0) {
        const probe = await supabase.from('leads').select('area').limit(1)
        if (probe.error) setSetupNeeded(true)
      }
    }
    setLoading(false)
  }, [])
  useEffect(() => { void load() }, [load])

  const payloadOf = (f: Fields) => {
    const base = {
      name: f.name.trim(), phone: f.phone.trim() || null, email: f.email.trim() || null,
      status: f.status, kind: 'partner', follow_up_on: f.follow_up_on || null,
      notes: packNotes(f, setupNeeded),
    }
    return setupNeeded ? base : {
      ...base, area: f.area.trim() || null, audience: f.audience.trim() || null,
      next_step: f.next_step.trim() || null, contact_date: f.contact_date || null, org_type: f.org_type,
    }
  }

  const add = async (ev: React.FormEvent) => {
    ev.preventDefault()
    if (!form.name.trim()) return
    setSaving(true); setError(null)
    const { data, error: e } = await supabase.from('leads').insert(payloadOf(form)).select('*').single()
    setSaving(false)
    if (e || !data) { setError('לא הצלחנו לשמור. אפשר לנסות שוב.'); return }
    setRows((cur) => [data as Row, ...cur])
    setForm(blank())
  }

  const saveCard = useCallback(async (id: string, f: Fields): Promise<boolean> => {
    const payload = payloadOf(f)
    const { data, error: e } = await supabase.from('leads').update(payload).eq('id', id).select('*').single()
    if (e || !data) { setError('לא הצלחנו לשמור את העריכה. אפשר לנסות שוב.'); return false }
    setRows((cur) => cur.map((r) => (r.id === id ? data as Row : r)))
    return true
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setupNeeded])

  const remove = async (id: string) => {
    const prev = rows
    setRows((cur) => cur.filter((r) => r.id !== id))
    const { error: e } = await supabase.from('leads').delete().eq('id', id)
    if (e) { setRows(prev); setError('לא הצלחנו למחוק.') }
  }

  const [seeding, setSeeding] = useState(false)
  const [seedMsg, setSeedMsg] = useState<string | null>(null)
  const seedAll = async () => {
    setSeeding(true); setError(null)
    const existing = new Set(rows.map((r) => r.name.replace(/[^0-9a-zא-ת]/gi, '').toLowerCase()))
    const fresh = BIZ_SEEDS.filter((x) => !existing.has(x.name.replace(/[^0-9a-zא-ת]/gi, '').toLowerCase()))
    let added = 0
    for (let i = 0; i < fresh.length; i += 50) {
      const batch = fresh.slice(i, i + 50).map((x) => { const danny = x.name.includes('דני שטיינמץ'); const st = danny ? 'talked' : 'new'; const nxt = danny ? 'לקדם פיתוח עסקי ל-FC, כפי שסוכם בפגישה 20.12' : 'יצירת קשר ראשוני'; return setupNeeded
        ? { name: x.name, phone: x.phone, status: st, kind: 'partner', notes: `${cleanDescription(x.notes)}\nעדיפות: ${PRIORITY_LABEL[priorityOf(x)]}\nאזור: ${x.area}\nקהל יעד: ${x.audience}\nסוג: ${x.org_type}\nצעד הבא: ${nxt}` }
        : { name: x.name, phone: x.phone, status: st, kind: 'partner', notes: cleanDescription(x.notes), area: x.area || null, audience: x.audience || null, org_type: x.org_type, next_step: nxt } })
      const { error: e, count } = await supabase.from('leads').insert(batch, { count: 'exact' })
      if (e) { setError(`נטענו ${added} ואז נעצרנו. אפשר לנסות שוב.`); break }
      added += count ?? batch.length
    }
    setSeeding(false)
    setSeedMsg(`נטענו ${added} לידים מהרשימות הקיימות. ${BIZ_SEEDS.length - fresh.length} כבר היו כאן ודולגו.`)
    await load()
  }

  const dueRows = rows.filter((r) => dueState(r.follow_up_on, r.status))
  useEffect(() => {
    void ensureFollowUpTodos('פיתוח עסקי', '/admin/bizdev', dueRows.map((r) => { const f = fieldsOf(r); return { name: r.name, phone: r.phone, followUpOn: r.follow_up_on as string, nextStep: f.next_step } }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dueRows.map((r) => `${r.id}${r.follow_up_on}`).join(',')])
  const shown = rows.filter((r) => (prio === 'all' || priorityOf(r) === prio) && (!q.trim() || `${r.name} ${r.phone ?? ''} ${r.email ?? ''} ${r.area ?? ''} ${r.audience ?? ''} ${r.notes} ${r.next_step ?? ''} ${r.org_type ?? ''}`.toLowerCase().includes(q.trim().toLowerCase()))).sort((a, b) => dueRank(a.follow_up_on, a.status) - dueRank(b.follow_up_on, b.status) || (dueRank(a.follow_up_on, a.status) < 2 ? (a.follow_up_on ?? '').localeCompare(b.follow_up_on ?? '') : priorityScore(b) - priorityScore(a)))

  return (
    <>
      {setupNeeded && (
        <Callout tone="warning" title="הערה">
          <p>חלק מהשדות יישמרו בהערות עד לעדכון מערכת קצר. אפשר לערוך הכול כרגיל.</p>
        </Callout>
      )}
      {error && <Callout tone="warning" title="משהו לא הצליח">{error}</Callout>}

      <Card flush>
        <CardHead title="פיתוח עסקי"><span className="card-meta">שיחה או פגישה עם גורם רלוונטי. ממלאים מה שיש, לא חייבים הכול. כל ליד ניתן לעריכה מלאה בכרטיס שלו.</span></CardHead>
        <form onSubmit={add} style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: '14px 18px' }}>
          <FieldGrid f={form} onChange={setForm} />
          <div><Button type="submit" icon="plus" disabled={saving || !form.name.trim()}>שמירה</Button></div>
        </form>
      </Card>

      {dueRows.length > 0 && (
        <div role="alert" style={{ background: '#d92d20', color: '#fff', fontWeight: 700, borderRadius: 12, padding: '10px 16px' }}>
          🔴 {dueRows.length} מעקבים להיום או שעברו — הם ראשונים ברשימה, מסומנים באדום. נוצרה גם משימה ב"משימות לטיפול".
        </div>
      )}
      <div className="lead-bar">
        <Button variant="secondary" icon="plus" disabled={seeding} onClick={() => void seedAll()}>{seeding ? 'טוען…' : `טעינת רשימות קיימות (${BIZ_SEEDS.length})`}</Button>
        {seedMsg && <span className="card-meta" role="status">{seedMsg}</span>}
      </div>
      <div className="lead-bar">
        <input className="search" placeholder="חיפוש לפי שם, טלפון, אזור או תוכן" aria-label="חיפוש פיתוח עסקי" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="input" aria-label="סינון לפי עדיפות" value={prio} onChange={(e) => setPrio(e.target.value as 'all' | Priority)} style={{ maxWidth: 160 }}>
          <option value="all">כל העדיפויות</option><option value="high">עדיפות גבוהה</option><option value="medium">עדיפות בינונית</option><option value="low">עדיפות נמוכה</option>
        </select>
        <Button variant={callView ? 'primary' : 'secondary'} onClick={() => setCallView((v) => !v)}>סדר שיחות למחר</Button>
      </div>

      {callView && (
        <Card flush>
          <CardHead title="סדר שיחות למחר, 21.12, 09:00–16:00"><span className="card-meta">30 ראשונים לפי סיכוי. דני שטיינמץ כבר נפגש, לא בתור השיחות.</span></CardHead>
          <div style={{ padding: '10px 18px', display: 'grid', gap: 14 }}>
            {CALL_BLOCKS.map((b) => (
              <div key={b.time}>
                <strong>{b.time} · {b.title}</strong>
                <ol style={{ margin: '6px 0 0', paddingInlineStart: 22, display: 'grid', gap: 4 }}>
                  {b.names.map((name) => { const seed = BIZ_SEEDS.find((x) => x.name === name); const row = rows.find((r) => r.name === name); const phone = row?.phone ?? seed?.phone; return (
                    <li key={name}>{name}{phone ? <> · <a href={`tel:${phone.replace(/[^\d+]/g, '')}`}><Ltr>{phone}</Ltr></a></> : ' · דרך האתר/מייל בהערות'}{row?.status && row.status !== 'new' ? ` · ${STATUSES.find((x) => x.value === row.status)?.label}` : ''}</li>) })}
                </ol>
              </div>
            ))}
          </div>
        </Card>
      )}
      {loading ? <p className="muted" role="status">טוענת…</p>
        : shown.length === 0 ? <Empty text="עוד אין רשומות פיתוח עסקי. מוסיפים את הראשונה בטופס למעלה." />
        : (
          <div className="lead-list">
            {shown.map((r) => <BizCard key={r.id} row={r} onSave={saveCard} onDelete={remove} />)}
          </div>
        )}
    </>
  )
}

/** All call fields, shared by the add form and each card's edit section. */
function FieldGrid({ f, onChange, onBlurSave }: {
  f: Fields; onChange: (f: Fields) => void; onBlurSave?: () => void
}) {
  const set = (k: keyof Fields) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => onChange({ ...f, [k]: e.target.value })
  const setExtra = (k: ExtraKey) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => onChange({ ...f, extras: { ...f.extras, [k]: e.target.value } })
  const blur = () => onBlurSave?.()
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }} onBlur={blur}>
      <div style={grid}>
        <label className="card-meta">שם ליד / גורם *
          <input className="input" placeholder="שם הליד או החברה" aria-label="שם ליד" value={f.name} onChange={set('name')} /></label>
        <label className="card-meta">איש קשר ותפקיד
          <input className="input" placeholder="עם מי דיברנו, מה התפקיד" aria-label="איש קשר ותפקיד" value={f.extras.contact_person} onChange={setExtra('contact_person')} /></label>
        <label className="card-meta">טלפון
          <input className="input" placeholder="טלפון" aria-label="טלפון" inputMode="tel" dir="ltr" value={f.phone} onChange={set('phone')} /></label>
        <label className="card-meta">מייל
          <input className="input" placeholder="מייל" aria-label="מייל" inputMode="email" dir="ltr" value={f.email} onChange={set('email')} /></label>
        <label className="card-meta">אתר
          <input className="input" placeholder="קישור לאתר" aria-label="אתר" dir="ltr" value={f.extras.website} onChange={setExtra('website')} /></label>
        <label className="card-meta">סוג גורם
          <select className="input" aria-label="סוג גורם" value={f.org_type} onChange={set('org_type')}>{ORG_TYPES.map((t) => <option key={t}>{t}</option>)}</select></label>
        <label className="card-meta">אזור
          <input className="input" placeholder="אזור / עיר" aria-label="אזור" value={f.area} onChange={set('area')} /></label>
        <label className="card-meta">מי קהל היעד שלו
          <input className="input" placeholder="מי קהל היעד שלו" aria-label="קהל יעד" value={f.audience} onChange={set('audience')} /></label>
        <label className="card-meta">תאריך שיחה
          <input className="input" type="date" dir="ltr" aria-label="תאריך שיחה" value={f.contact_date} onChange={set('contact_date')} /></label>
        <label className="card-meta">סטטוס
          <select className="input" aria-label="סטטוס" value={f.status} onChange={set('status')}>{STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}</select></label>
      </div>
      <label className="card-meta">תוכן השיחה / תיאור
        <textarea className="input" rows={3} placeholder="מה דובר, מה חשוב לזכור על הגורם" aria-label="תוכן השיחה" value={f.notes} onChange={set('notes')} /></label>
      <div style={grid}>
        <label className="card-meta">מה הם צריכים / אפשרות שיתוף פעולה
          <input className="input" placeholder="מה יכול לעבוד בינינו" aria-label="מה הם צריכים" value={f.extras.need} onChange={setExtra('need')} /></label>
        <label className="card-meta">התנגדות / חסם
          <input className="input" placeholder="מה עוצר אותם" aria-label="התנגדות או חסם" value={f.extras.objection} onChange={setExtra('objection')} /></label>
        <label className="card-meta">לשלוח פלייר / וואן-פייג׳ר?
          <select className="input" aria-label="לשלוח חומר" value={f.extras.send_material} onChange={setExtra('send_material')}>
            {SEND_OPTIONS.map((o) => <option key={o} value={o}>{o || 'עוד לא הוחלט'}</option>)}
          </select></label>
        <label className="card-meta">תוצאה
          <input className="input" placeholder="איך הסתיימה השיחה" aria-label="תוצאה" value={f.extras.result} onChange={setExtra('result')} /></label>
        <label className="card-meta">מה הצעד הבא
          <input className="input" placeholder="מה הצעד הבא ומתי" aria-label="צעד הבא" value={f.next_step} onChange={set('next_step')} /></label>
        <label className="card-meta">תאריך מעקב
          <input className="input" type="date" dir="ltr" aria-label="תאריך מעקב" style={dueState(f.follow_up_on, f.status) ? dueInputStyle : undefined} value={f.follow_up_on} onChange={set('follow_up_on')} /></label>
      </div>
    </div>
  )
}

function BizCard({ row, onSave, onDelete }: {
  row: Row; onSave: (id: string, f: Fields) => Promise<boolean>; onDelete: (id: string) => void
}) {
  const [f, setF] = useState<Fields>(() => fieldsOf(row))
  const [open, setOpen] = useState(false)
  // "לא רלוונטי" cards collapse to one line; expand to see/edit everything.
  const [expanded, setExpanded] = useState(row.status !== 'not_relevant')
  const [confirming, setConfirming] = useState(false)
  const [state, setState] = useState<'idle' | 'saving' | 'saved'>('idle')
  const wa = waNumber(f.phone || null)

  const save = async (next: Fields = f) => {
    if (!next.name.trim()) return
    setState('saving')
    setState(await onSave(row.id, next) ? 'saved' : 'idle')
  }

  const due = dueState(f.follow_up_on, f.status)
  const reason = f.extras.result || f.extras.objection
  if (f.status === 'not_relevant' && !expanded) {
    return (
      <article className="lead not_relevant" style={{ padding: '8px 18px' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '4px 14px' }}>
          <strong>{f.name}</strong>
          {f.phone && <Ltr>{f.phone}</Ltr>}
          <span className="card-meta">לא רלוונטי</span>
          {reason && <span className="card-meta" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 420 }}>{reason}</span>}
          <span style={{ marginInlineStart: 'auto' }}>
            <Button size="sm" variant="secondary" onClick={() => setExpanded(true)}>פתיחה</Button>
          </span>
        </div>
      </article>
    )
  }
  return (
    <article className={`lead ${f.status}`} style={due ? dueStyle : undefined}>
      <div className="lead-top">
        <div className="lead-id">
          <strong>{f.name}</strong>
          {due && <span style={duePillStyle}>{dueLabel(due)}{f.follow_up_on ? ` · ${f.follow_up_on}` : ''}</span>}
          {f.extras.contact_person && <span className="card-meta">{f.extras.contact_person}</span>}
          {f.phone && <Ltr>{f.phone}</Ltr>}
          {f.email && <Ltr>{f.email}</Ltr>}
          <span className="card-meta">{[`עדיפות ${PRIORITY_LABEL[priorityOf(row)]}`, f.org_type, f.area, f.contact_date && `שיחה: ${f.contact_date}`, f.audience && `קהל: ${f.audience}`, f.next_step && `צעד הבא: ${f.next_step}`, f.follow_up_on && `מעקב: ${f.follow_up_on}`].filter(Boolean).join(' · ')}</span>
        </div>
        <div className="lead-actions">
          <select className="input lead-status" aria-label={`סטטוס של ${f.name}`} value={f.status}
            onChange={(e) => { const next = { ...f, status: e.target.value as Status }; setF(next); void save(next) }}>
            {STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
          {f.phone && <a className="icon-btn" href={`tel:${f.phone.replace(/[^\d+]/g, '')}`} aria-label={`התקשרות אל ${f.name}`} title="התקשרות"><Icon name="phone" size={18} /></a>}
          {wa && <a className="icon-btn" href={`https://wa.me/${wa}`} target="_blank" rel="noreferrer" aria-label={`WhatsApp אל ${f.name}`} title="WhatsApp"><Icon name="message" size={18} /></a>}
          {due && <a className="btn secondary sm" href={waReminderHref({ kind: 'פיתוח עסקי', name: f.name, phone: f.phone, followUpOn: f.follow_up_on, nextStep: f.next_step })} target="_blank" rel="noreferrer">תזכורת WhatsApp</a>}
          {f.extras.website && <a className="icon-btn" href={f.extras.website.startsWith('http') ? f.extras.website : `https://${f.extras.website}`} target="_blank" rel="noreferrer" aria-label={`אתר של ${f.name}`} title="אתר"><Icon name="home" size={18} /></a>}
          {f.status === 'not_relevant' && <Button size="sm" variant="secondary" onClick={() => { setOpen(false); setExpanded(false) }}>צמצום</Button>}
          <Button size="sm" variant={open ? 'primary' : 'secondary'} onClick={() => setOpen((v) => !v)}>{open ? 'סגירת עריכה' : 'עריכה ופרטי שיחה'}</Button>
          {confirming ? (
            <span className="lead-confirm">
              <Button size="sm" variant="danger" onClick={() => onDelete(row.id)}>מחיקה</Button>
              <Button size="sm" variant="quiet" onClick={() => setConfirming(false)}>ביטול</Button>
            </span>
          ) : <button type="button" className="icon-btn danger" aria-label={`מחיקת ${f.name}`} title="מחיקה" onClick={() => setConfirming(true)}><Icon name="trash" size={18} /></button>}
        </div>
      </div>
      {!open && f.notes && <p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{f.notes}</p>}
      {!open && (f.extras.need || f.extras.objection || f.extras.result || f.extras.send_material) && (
        <div className="card-meta">{[
          f.extras.need && `שיתוף פעולה: ${f.extras.need}`,
          f.extras.objection && `חסם: ${f.extras.objection}`,
          f.extras.send_material && `חומר: ${f.extras.send_material}`,
          f.extras.result && `תוצאה: ${f.extras.result}`,
        ].filter(Boolean).join(' · ')}</div>
      )}
      {open && (
        <>
          <FieldGrid f={f} onChange={(next) => { setF(next); setState('idle') }} onBlurSave={() => void save()} />
          <div className="row" style={{ gap: 10, alignItems: 'center' }}>
            <Button size="sm" onClick={() => void save()}>שמירת עריכה</Button>
            <span className="card-meta">{state === 'saving' ? 'שומר…' : state === 'saved' ? 'נשמר' : 'נשמר גם ביציאה מהשדה'}</span>
          </div>
        </>
      )}
    </article>
  )
}
