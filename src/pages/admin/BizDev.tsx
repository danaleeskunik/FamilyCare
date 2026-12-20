import { useCallback, useEffect, useState } from 'react'
import { Button, Callout, Card, CardHead, Empty, Icon, Ltr } from '../../components/ui'
import { supabase } from '../../lib/supabase'
import { BIZ_SEEDS, CALL_BLOCKS, PRIORITY_LABEL, priorityOf, priorityScore, type Priority } from '../../data/bizSeeds'

type Status = 'new' | 'talked' | 'scheduled' | 'joined' | 'not_relevant'
type Row = { id: string; name: string; phone: string | null; status: Status; notes: string; created_at: string; updated_at: string; kind?: string; follow_up_on?: string | null; area?: string | null; audience?: string | null; next_step?: string | null; contact_date?: string | null; org_type?: string | null }

const STATUSES: { value: Status; label: string }[] = [
  { value: 'new', label: 'חדש' }, { value: 'talked', label: 'דיברנו' },
  { value: 'scheduled', label: 'קבענו לדבר' }, { value: 'joined', label: 'נסגר / שותף' },
  { value: 'not_relevant', label: 'לא רלוונטי' },
]
const ORG_TYPES = ['מפנה', 'דיור מוגן', 'קאנטרי', 'עירייה', 'מעסיק', 'פמילי אופיס', 'קהילה', 'אחר']
const waNumber = (phone: string | null) => {
  const d = (phone ?? '').replace(/\D/g, '')
  if (d.length < 8) return null
  return d.startsWith('972') ? d : d.startsWith('0') ? `972${d.slice(1)}` : `972${d}`
}
const today = () => new Date().toISOString().slice(0, 10)

export default function BizDev() {
  const [rows, setRows] = useState<Row[]>([])
  const [loading, setLoading] = useState(true)
  const [setupNeeded, setSetupNeeded] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [prio, setPrio] = useState<'all' | Priority>('all')
  const [callView, setCallView] = useState(false)
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState({ name: '', area: '', contact_date: today(), phone: '', audience: '', notes: '', next_step: '', org_type: 'מפנה', status: 'new' as Status, follow_up_on: '' })
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setForm((f) => ({ ...f, [k]: e.target.value }))

  const load = useCallback(async () => {
    const { data, error: e } = await supabase.from('leads').select('*').eq('kind', 'partner').order('created_at', { ascending: false })
    if (e) setError('לא הצלחנו לטעון. אפשר לרענן ולנסות שוב.')
    else {
      const list = (data ?? []) as Row[]
      setRows(list)
      // Columns from migration 0049 are absent until it runs in Supabase.
      if (list.length > 0 && !('area' in list[0])) setSetupNeeded(true)
      if (list.length === 0) {
        const probe = await supabase.from('leads').select('area').limit(1)
        if (probe.error) setSetupNeeded(true)
      }
    }
    setLoading(false)
  }, [])
  useEffect(() => { void load() }, [load])

  const add = async (ev: React.FormEvent) => {
    ev.preventDefault()
    if (!form.name.trim()) return
    setSaving(true); setError(null)
    const base = { name: form.name.trim(), phone: form.phone.trim() || null, status: form.status, kind: 'partner', follow_up_on: form.follow_up_on || null }
    const payload = setupNeeded
      ? { ...base, notes: [form.notes, form.area && `אזור: ${form.area}`, form.audience && `קהל יעד: ${form.audience}`, form.next_step && `צעד הבא: ${form.next_step}`, `סוג: ${form.org_type}`, `תאריך שיחה: ${form.contact_date}`].filter(Boolean).join('\n') }
      : { ...base, notes: form.notes, area: form.area || null, audience: form.audience || null, next_step: form.next_step || null, contact_date: form.contact_date || null, org_type: form.org_type }
    const { data, error: e } = await supabase.from('leads').insert(payload).select('*').single()
    setSaving(false)
    if (e || !data) { setError('לא הצלחנו לשמור. אפשר לנסות שוב.'); return }
    setRows((cur) => [data as Row, ...cur])
    setForm({ name: '', area: '', contact_date: today(), phone: '', audience: '', notes: '', next_step: '', org_type: 'מפנה', status: 'new', follow_up_on: '' })
  }

  const patch = async (id: string, p: Record<string, string | null>) => {
    const prev = rows
    setRows((cur) => cur.map((r) => (r.id === id ? { ...r, ...p } as Row : r)))
    const { error: e } = await supabase.from('leads').update(p).eq('id', id)
    if (e) { setRows(prev); setError('לא הצלחנו לעדכן.') }
  }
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
        ? { name: x.name, phone: x.phone, status: st, kind: 'partner', notes: `${x.notes}\nעדיפות: ${PRIORITY_LABEL[priorityOf(x)]}\nאזור: ${x.area}\nקהל יעד: ${x.audience}\nסוג: ${x.org_type}\nצעד הבא: ${nxt}` }
        : { name: x.name, phone: x.phone, status: st, kind: 'partner', notes: x.notes, area: x.area || null, audience: x.audience || null, org_type: x.org_type, next_step: nxt } })
      const { error: e, count } = await supabase.from('leads').insert(batch, { count: 'exact' })
      if (e) { setError(`נטענו ${added} ואז נעצרנו: ${e.message}`); break }
      added += count ?? batch.length
    }
    setSeeding(false)
    setSeedMsg(`נטענו ${added} לידים מהרשימות הקיימות. ${BIZ_SEEDS.length - fresh.length} כבר היו כאן ודולגו.`)
    await load()
  }

  const shown = rows.filter((r) => (prio === 'all' || priorityOf(r) === prio) && (!q.trim() || `${r.name} ${r.phone ?? ''} ${r.area ?? ''} ${r.audience ?? ''} ${r.notes} ${r.next_step ?? ''} ${r.org_type ?? ''}`.toLowerCase().includes(q.trim().toLowerCase()))).sort((a, b) => priorityScore(b) - priorityScore(a))

  return (
    <>
      {setupNeeded && (
        <Callout tone="warning" title="הערה">
          <p>חלק מהשדות יישמרו בהערות עד לעדכון מערכת קצר.</p>
        </Callout>
      )}
      {error && <Callout tone="warning" title="משהו לא הצליח">{error}</Callout>}

      <Card flush>
        <CardHead title="פיתוח עסקי"><span className="card-meta">שיחה או פגישה עם גורם רלוונטי. ממלאים מה שיש, לא חייבים הכול.</span></CardHead>
        <form onSubmit={add} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(180px,1fr))', gap: 10, padding: '14px 18px' }}>
          <input className="input" placeholder="שם ליד / איש קשר *" aria-label="שם ליד" value={form.name} onChange={set('name')} required />
          <input className="input" placeholder="טלפון" aria-label="טלפון" inputMode="tel" dir="ltr" value={form.phone} onChange={set('phone')} />
          <select className="input" aria-label="סוג גורם" value={form.org_type} onChange={set('org_type')}>{ORG_TYPES.map((t) => <option key={t}>{t}</option>)}</select>
          <input className="input" placeholder="אזור" aria-label="אזור" value={form.area} onChange={set('area')} />
          <label className="card-meta">תאריך שיחה<input className="input" type="date" dir="ltr" aria-label="תאריך שיחה" value={form.contact_date} onChange={set('contact_date')} /></label>
          <input className="input" placeholder="מי קהל היעד שלו" aria-label="קהל יעד" value={form.audience} onChange={set('audience')} />
          <textarea className="input" rows={2} placeholder="תוכן השיחה" aria-label="תוכן השיחה" value={form.notes} onChange={set('notes')} style={{ gridColumn: '1 / -1' }} />
          <input className="input" placeholder="מה הצעד הבא" aria-label="צעד הבא" value={form.next_step} onChange={set('next_step')} />
          <label className="card-meta">תאריך מעקב<input className="input" type="date" dir="ltr" aria-label="תאריך מעקב" value={form.follow_up_on} onChange={set('follow_up_on')} /></label>
          <select className="input" aria-label="סטטוס" value={form.status} onChange={set('status')}>{STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}</select>
          <Button type="submit" icon="plus" disabled={saving || !form.name.trim()}>שמירה</Button>
        </form>
      </Card>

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
            {shown.map((r) => <BizCard key={r.id} row={r} setupNeeded={setupNeeded} onPatch={patch} onDelete={remove} />)}
          </div>
        )}
    </>
  )
}

function BizCard({ row, setupNeeded, onPatch, onDelete }: { row: Row; setupNeeded: boolean; onPatch: (id: string, p: Record<string, string | null>) => void; onDelete: (id: string) => void }) {
  const [confirming, setConfirming] = useState(false)
  const wa = waNumber(row.phone)
  return (
    <article className={`lead ${row.status}`}>
      <div className="lead-top">
        <div className="lead-id">
          <strong>{row.name}</strong>
          {row.phone && <Ltr>{row.phone}</Ltr>}
          <span className="card-meta">{[`עדיפות ${PRIORITY_LABEL[priorityOf(row)]}`, row.org_type, row.area, row.contact_date && `שיחה: ${row.contact_date}`, row.audience && `קהל: ${row.audience}`].filter(Boolean).join(' · ')}</span>
        </div>
        <div className="lead-actions">
          <select className="input lead-status" aria-label={`סטטוס של ${row.name}`} value={row.status} onChange={(e) => onPatch(row.id, { status: e.target.value })}>
            {STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
          {row.phone && <a className="icon-btn" href={`tel:${row.phone.replace(/[^\d+]/g, '')}`} aria-label={`התקשרות אל ${row.name}`} title="התקשרות"><Icon name="phone" size={18} /></a>}
          {wa && <a className="icon-btn" href={`https://wa.me/${wa}`} target="_blank" rel="noreferrer" aria-label={`WhatsApp אל ${row.name}`} title="WhatsApp"><Icon name="message" size={18} /></a>}
          {confirming ? (
            <span className="lead-confirm">
              <Button size="sm" variant="danger" onClick={() => onDelete(row.id)}>מחיקה</Button>
              <Button size="sm" variant="quiet" onClick={() => setConfirming(false)}>ביטול</Button>
            </span>
          ) : <button type="button" className="icon-btn danger" aria-label={`מחיקת ${row.name}`} title="מחיקה" onClick={() => setConfirming(true)}><Icon name="trash" size={18} /></button>}
        </div>
      </div>
      {row.notes && <p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{row.notes}</p>}
      {!setupNeeded && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(180px,1fr))', gap: 10 }}>
          <input className="input" placeholder="מה הצעד הבא" aria-label={`צעד הבא ${row.name}`} defaultValue={row.next_step ?? ''} onBlur={(e) => { if (e.target.value !== (row.next_step ?? '')) onPatch(row.id, { next_step: e.target.value || null }) }} />
          <label className="card-meta">מעקב<input className="input" type="date" dir="ltr" aria-label={`מעקב ${row.name}`} value={row.follow_up_on ?? ''} onChange={(e) => onPatch(row.id, { follow_up_on: e.target.value || null })} /></label>
        </div>
      )}
    </article>
  )
}
