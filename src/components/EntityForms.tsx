import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import Modal from './Modal'
import { Button, Callout, Icon, RowActions } from './ui'
import { CheckGroup, SelectField, TextAreaField, TextField } from './Fields'
import { useStore } from '../store/AppStore'
import { useAuth } from '../store/AuthStore'
import { supabase } from '../lib/supabase'
import { DEPENDENCY_LEVELS, HOME_SUB_TRADES, ITEM_KINDS, ITEM_STATUSES, JOB_TITLES, STAFF_STATUS, TASK_STATUSES, TODAY, VENDOR_CATEGORIES, inferVendorCategory } from '../data/model'
import { OwnerControl, type Owner } from './OwnerAssign'
import { DAY_NAMES, addDays, formatDM, parseISO, toISO } from '../lib/dates'
import IntakeFields from './IntakeFields'
import { photoUrl } from '../lib/portal'
import { saveIntake, type Answers } from '../lib/intake'
import { fetchClientForEdit, fetchStaffForEdit, fetchVendorForEdit, shortName } from '../lib/queries'

type Errors = Record<string, string>
const REQUIRED = 'שדה חובה'
const ymOf = (iso: string | null) => (iso ? iso.slice(0, 7) : '')
const endOfMonth = (ym: string) => { const [y, m] = ym.split('-').map(Number); return `${ym}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}` }

function FormShell({ title, onSubmit, submitLabel, children }: { title: string; onSubmit: () => void | Promise<void>; submitLabel: string; children: ReactNode }) {
  const { closeForm } = useStore()
  const [busy, setBusy] = useState(false)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    try { await onSubmit() } finally { setBusy(false) }
  }
  return (
    <Modal
      title={title}
      onClose={closeForm}
      footer={
        <>
          <Button type="submit" form="entity-form" disabled={busy}>{busy ? 'שומרת…' : submitLabel}</Button>
          <Button variant="quiet" onClick={closeForm}>ביטול</Button>
        </>
      }
    >
      <form id="entity-form" onSubmit={submit} noValidate>
        <div className="form-grid">{children}</div>
      </form>
    </Modal>
  )
}

/** Loads the record being edited, then renders the form with it. */
function EditLoader<T>({ title, load, children }: { title: string; load: () => Promise<T | null>; children: (d: T) => ReactNode }) {
  const { closeForm } = useStore()
  const [state, setState] = useState<{ d: T | null } | 'loading' | 'error'>('loading')
  useEffect(() => {
    let cancelled = false
    load().then((d) => { if (!cancelled) setState({ d }) }).catch((e) => { console.error('edit load failed', e); if (!cancelled) setState('error') })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  if (state === 'loading' || state === 'error' || state.d === null) {
    return (
      <Modal title={title} onClose={closeForm}>
        <p className={state === 'loading' ? 'muted' : ''} role="status">
          {state === 'loading' ? 'טוענת…' : state === 'error' ? 'לא הצלחנו לטעון את הפרטים. סגרי ונסי שוב.' : 'הרשומה לא נמצאה. ייתכן שנמחקה.'}
        </p>
      </Modal>
    )
  }
  return <>{children(state.d)}</>
}

// ---------------------------------------------------------------- Task
/** Current local time as HH:MM, to prefill a new task. */
const nowHM = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` }

type EntityKind = 'client' | 'companion' | 'lead' | 'vendor' | 'bizdev'
type EntityOption = { value: string; kind: EntityKind; id: string; name: string; meta: string; group: string; sub: string; color: string }
const ENTITY_COLOR: Record<EntityKind, string> = { client: '#0b6e7a', companion: '#7b3fa0', lead: '#1c6dd9', vendor: '#e8710a', bizdev: '#d6336c' }
const ENTITY_LABEL: Record<EntityKind, string> = { client: 'לקוח', companion: 'מלווה', lead: 'ליד', vendor: 'ספק', bizdev: 'פיתוח עסקי' }
const LEAD_STATUS_HE: Record<string, string> = { new: 'חדש', scheduled: 'קבענו פגישה', talked: 'דיברנו', joined: 'ספק', not_relevant: 'לא רלוונטי' }
const COMPANY = ['אלון', 'רועי', 'דנה'] as const

/** Google Calendar add-link + ICS for Alon's personal calendar (1 hour). */
function googleLinks(ev: { name: string; date: string; time: string; address: string; desc: string; company: string[]; kindLabel: string }) {
  const start = new Date(`${ev.date}T${ev.time}:00`)
  const end = new Date(start.getTime() + 60 * 60000)
  const fmt = (d: Date) => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}T${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}00`
  const title = `פגישה עם ${ev.name}`
  const details = [ev.desc, `סוג: ${ev.kindLabel}`, `חברה: ${ev.company.join(', ')}`].filter(Boolean).join('\n')
  const url = `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(title)}&dates=${fmt(start)}/${fmt(end)}&details=${encodeURIComponent(details)}&location=${encodeURIComponent(ev.address)}&ctz=Asia/Jerusalem`
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Family Care//HE', 'BEGIN:VEVENT',
    `UID:${ev.date}-${ev.time}-${ev.name}@myfamilycareclub.com`, `DTSTART;TZID=Asia/Jerusalem:${fmt(start)}`, `DTEND;TZID=Asia/Jerusalem:${fmt(end)}`,
    `SUMMARY:${title}`, `DESCRIPTION:${details.replace(/\n/g, '\\n')}`, `LOCATION:${ev.address}`, 'END:VEVENT', 'END:VCALENDAR'].join('\r\n')
  return { url, ics }
}

function TaskForm({ editId, preset }: { editId: string | null; preset: Record<string, string> }) {
  const { tasks, clients, staff, assignable, vendors, regions, saveTask, closeForm, setRegionFilter, notify, reload } = useStore()
  const existing = editId ? tasks.find((t) => t.id === editId) : undefined
  // "אירוע חדש" (Alon 31.12.2026): address, ONE picker over every entity
  // (client / companion / lead / supplier by type / bizdev by type),
  // free-text meeting description, no area, company = אלון/רועי/דנה.
  const isEvent = !editId && preset.event === '1'
  const [v, setV] = useState({
    date: existing?.date ?? preset.date ?? TODAY, time: existing?.time ?? preset.time ?? nowHM(), clientId: existing?.clientId ?? preset.clientId ?? '',
    task: existing?.task ?? preset.task ?? '', staffId: existing?.staffId ?? '', vendorId: existing?.vendorId ?? '',
    regionId: existing?.regionId ? String(existing.regionId) : '', status: existing?.statusKey ?? 'planned',
    checkedIn: existing?.checkedIn ?? '', checkedOut: existing?.checkedOut ?? '', location: existing?.location ?? '',
    entity: '',
  })
  const [company, setCompany] = useState<string[]>(['אלון'])
  const [query, setQuery] = useState('')
  const [listOpen, setListOpen] = useState(false)
  const [savedGoogle, setSavedGoogle] = useState<null | { name: string; date: string; time: string; address: string; desc: string; company: string[]; kindLabel: string }>(null)
  const [err, setErr] = useState<Errors>({})
  const set = (k: keyof typeof v) => (val: string) => setV((s) => ({ ...s, [k]: val }))
  const [leadOptions, setLeadOptions] = useState<{ id: string; name: string; kind: string | null; status: string; org_type: string | null }[]>([])
  useEffect(() => {
    if (!isEvent) return
    void supabase.from('leads').select('id,name,kind,status,org_type').neq('status', 'not_relevant').order('name')
      .then(({ data }) => setLeadOptions((data ?? []) as typeof leadOptions))
  }, [isEvent])

  const entities: EntityOption[] = [
    ...clients.map((c) => ({ value: `client:${c.id}`, kind: 'client' as const, id: c.id, name: c.name, meta: `לקוח · ${c.area || 'לקוח פעיל'}`, group: 'לקוח', sub: '', color: ENTITY_COLOR.client })),
    ...staff.filter((x) => x.status !== 'unsuitable').map((x) => ({ value: `companion:${x.id}`, kind: 'companion' as const, id: x.id, name: x.name, meta: `מלווה${x.areas ? ` · ${x.areas}` : ''}`, group: 'מלווה', sub: '', color: ENTITY_COLOR.companion })),
    ...leadOptions.filter((l) => l.kind !== 'partner').map((l) => ({ value: `lead:${l.id}`, kind: 'lead' as const, id: l.id, name: l.name, meta: `ליד · ${LEAD_STATUS_HE[l.status] ?? l.status}`, group: 'ליד', sub: '', color: ENTITY_COLOR.lead })),
    ...vendors.filter((x) => !x.licBad).map((x) => {
      const cat = VENDOR_CATEGORIES.find((c) => c.value === x.category)?.label ?? 'אחר'
      return { value: `vendor:${x.id}`, kind: 'vendor' as const, id: x.id, name: x.name, meta: `ספק · ${cat}${x.recommended ? ' ★' : ''}`, group: 'ספק — לפי סוגים', sub: cat, color: ENTITY_COLOR.vendor }
    }),
    ...leadOptions.filter((l) => l.kind === 'partner').map((l) => ({ value: `bizdev:${l.id}`, kind: 'bizdev' as const, id: l.id, name: l.name, meta: `פיתוח עסקי · ${l.org_type || 'אחרים'} · ${LEAD_STATUS_HE[l.status] ?? l.status}`, group: 'פיתוח עסקי — לפי סוגים', sub: l.org_type || 'אחרים', color: ENTITY_COLOR.bizdev })),
  ]
  const chosen = entities.find((e) => e.value === v.entity)
  const q = query.trim().toLowerCase()
  const shown = q ? entities.filter((e) => `${e.name} ${e.meta} ${e.sub}`.toLowerCase().includes(q)) : entities
  const groups: { group: string; color: string; subs: { sub: string; items: EntityOption[] }[] }[] = []
  for (const e of shown) {
    let g = groups.find((x) => x.group === e.group)
    if (!g) { g = { group: e.group, color: e.color, subs: [] }; groups.push(g) }
    let sg = g.subs.find((x) => x.sub === e.sub)
    if (!sg) { sg = { sub: e.sub, items: [] }; g.subs.push(sg) }
    sg.items.push(e)
  }

  const vendorOptions = vendors.filter((x) => !x.licBad || x.id === existing?.vendorId).map((x) => ({ value: x.id, label: x.licBad ? `${x.name} (מוקפא)` : x.name }))
  const pickClient = (id: string) => {
    const c = clients.find((x) => x.id === id)
    const r = c ? regions.find((x) => x.name === c.area) : undefined
    setV((s) => ({ ...s, clientId: id, regionId: s.regionId || (r ? String(r.id) : '') }))
  }

  const finishSave = (name: string, kindLabel: string) => {
    notify(`האירוע נוסף ליומן: ${name}, ${formatDM(parseISO(v.date))} בשעה ${v.time}`)
    reload()
    // Only meetings Alon attends go to his personal Google calendar.
    if (company.includes('אלון')) {
      setSavedGoogle({ name, date: v.date, time: v.time, address: v.location.trim(), desc: v.task.trim(), company, kindLabel })
    } else closeForm()
  }

  const submit = async () => {
    const e: Errors = {}
    if (!v.date) e.date = REQUIRED
    if (!v.time) e.time = REQUIRED
    if (!v.task.trim()) e.task = REQUIRED
    if (isEvent) {
      if (!chosen) e.entity = 'בחרי עם מי הפגישה'
      if (!company.length) e.company = 'בחרי מי מהחברה מגיע'
    } else {
      if (!v.clientId) e.clientId = 'בחרי לקוח/ה'
      if (!v.regionId) e.regionId = 'בחרי אזור'
    }
    if (v.checkedOut && !v.checkedIn) e.checkedIn = 'הזיני גם שעת כניסה'
    if (v.checkedIn && v.checkedOut && v.checkedOut <= v.checkedIn) e.checkedOut = 'שעת היציאה חייבת להיות אחרי הכניסה'
    setErr(e)
    if (Object.keys(e).length) return

    if (isEvent && chosen) {
      const address = v.location.trim()
      const packed = [v.task.trim(), address && `כתובת: ${address}`, `חברה: ${company.join(', ')}`].filter(Boolean).join(' · ')
      if (chosen.kind === 'lead' || chosen.kind === 'bizdev') {
        const when = new Date(`${v.date}T${v.time}:00`)
        const { error } = await supabase.from('leads').update({
          follow_up_on: v.date, follow_up_at: when.toISOString(), status: 'scheduled', next_step: packed,
        }).eq('id', chosen.id)
        if (error) { notify('האירוע לא נשמר, נסי שוב'); return }
        void supabase.from('lead_activity').insert({
          lead_id: chosen.id, kind: 'scheduled', title: v.task.trim(),
          body: [address && `כתובת: ${address}`, `חברה: ${company.join(', ')}`].filter(Boolean).join('\n'),
          happened_at: new Date().toISOString(), scheduled_for: when.toISOString(),
          external_id: `event:${chosen.id}:${when.toISOString()}`,
        })
        finishSave(chosen.name, ENTITY_LABEL[chosen.kind])
        return
      }
      if (chosen.kind === 'client') {
        const c = clients.find((x) => x.id === chosen.id)
        const regionId = regions.find((r) => r.name === c?.area)?.id ?? 0
        const ok = await saveTask(null, { clientId: chosen.id, date: v.date, time: v.time, title: packed, regionId, staffId: '', vendorId: '', status: 'planned', checkedIn: '', checkedOut: '', location: address })
        if (!ok) return
        finishSave(chosen.name, ENTITY_LABEL.client)
        return
      }
      // Companion / supplier meeting: no client task exists for it, so it is
      // kept as a dated office item the calendar reads back (see Schedule).
      const { error } = await supabase.from('admin_todos').insert({
        title: `אירוע ${ENTITY_LABEL[chosen.kind]}: ${chosen.name} · ${v.time}`,
        details: [`שעה: ${v.time}`, `תיאור הפגישה: ${v.task.trim()}`, address && `כתובת: ${address}`, `חברה: ${company.join(', ')}`].filter(Boolean).join('\n'),
        due_on: v.date,
        link: chosen.kind === 'companion' ? `/admin/staff/${chosen.id}` : `/admin/vendors/${chosen.id}`,
      })
      if (error) { notify('האירוע לא נשמר, נסי שוב'); return }
      finishSave(chosen.name, ENTITY_LABEL[chosen.kind])
      return
    }

    const ok = await saveTask(editId, { clientId: v.clientId, date: v.date, time: v.time, title: v.task.trim(), regionId: Number(v.regionId), staffId: v.staffId, vendorId: v.vendorId, status: v.status, checkedIn: v.checkedIn, checkedOut: v.checkedOut, location: v.location.trim() || existing?.location ? v.location : undefined })
    if (!ok) return
    const region = regions.find((r) => r.id === Number(v.regionId))
    if (v.date === TODAY && region) setRegionFilter((f) => (f.length && !f.includes(region.name) ? [...f, region.name] : f))
    notify(editId ? 'המשימה עודכנה' : v.date === TODAY ? 'המשימה נוספה ללוח היום' : `המשימה נוספה ליום ${formatDM(parseISO(v.date))} — אפשר לראות אותה בלוח השנה`)
    closeForm()
  }

  if (savedGoogle) {
    const g = googleLinks(savedGoogle)
    const downloadIcs = () => {
      const a = document.createElement('a')
      a.href = URL.createObjectURL(new Blob([g.ics], { type: 'text/calendar' }))
      a.download = 'family-care-event.ics'
      a.click()
      URL.revokeObjectURL(a.href)
    }
    return (
      <Modal title="האירוע נוסף ליומן" onClose={closeForm} footer={<Button onClick={closeForm}>סגירה</Button>}>
        <div className="stack" style={{ gap: 14 }}>
          <p style={{ fontSize: 17, lineHeight: 1.6 }}>
            פגישה עם <strong>{savedGoogle.name}</strong>, {formatDM(parseISO(savedGoogle.date))} בשעה {savedGoogle.time}
            {savedGoogle.address ? <> · {savedGoogle.address}</> : null}
            <br />אלון מופיע בפגישה — אפשר להוסיף אותה גם ליומן Google האישי של אלון:
          </p>
          <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
            <a className="btn" href={g.url} target="_blank" rel="noreferrer">הוספה ליומן Google של אלון</a>
            <Button variant="secondary" onClick={downloadIcs}>הורדת קובץ ICS</Button>
          </div>
          <p className="card-meta">הקישור נפתח ביומן Google של החשבון המחובר בדפדפן, ושם מאשרים את ההוספה. משך ברירת מחדל: שעה.</p>
        </div>
      </Modal>
    )
  }

  if (isEvent) {
    return (
      <FormShell title="אירוע חדש" onSubmit={submit} submitLabel="הוספת אירוע">
        <div className="full card-meta">האירוע יופיע ביומן בצבע הסוג, עם שם וסטטוס בתהליך. לחיצה עליו תפתח את הכרטיס.</div>
        <TextField label="תאריך" type="date" value={v.date} onChange={(e) => set('date')(e.target.value)} error={err.date} />
        <TextField label="שעה" type="time" value={v.time} onChange={(e) => set('time')(e.target.value)} error={err.time} hint="השעה האמיתית של הפגישה" />
        <div className="full"><TextField label="כתובת — איפה נפגשים" value={v.location} onChange={(e) => set('location')(e.target.value)} placeholder="למשל: האומנות 6, נתניה · בבית הלקוחה · בזום · בטלפון" /></div>
        <div className="full field">
          <label htmlFor="event-entity-search">עם מי? — בחירה אחת מכל הישויות</label>
          {chosen && (
            <div className="row" style={{ gap: 10, alignItems: 'center', border: '1.5px solid #9fc6cc', borderRadius: 12, padding: '10px 14px', background: '#fff', marginBottom: 8 }}>
              <span aria-hidden="true" style={{ width: 16, height: 16, borderRadius: 5, background: chosen.color, flex: 'none' }} />
              <strong style={{ fontSize: 17 }}>{chosen.name}</strong>
              <span className="card-meta">{chosen.meta}</span>
            </div>
          )}
          <input id="event-entity-search" className="input" placeholder="🔍 חיפוש שם…" aria-label="חיפוש עם מי" value={query}
            onFocus={() => setListOpen(true)} onChange={(e) => { setQuery(e.target.value); setListOpen(true) }} />
          {err.entity && <div className="err" role="alert">{err.entity}</div>}
          {listOpen && (
            <div style={{ maxHeight: 340, overflowY: 'auto', border: '1.5px solid #c4d8d8', borderRadius: 12, padding: '10px 14px', background: '#fff', marginTop: 8 }}>
              {groups.length === 0 && <p className="card-meta">לא נמצא שם כזה.</p>}
              {groups.map((g) => (
                <div key={g.group} style={{ marginTop: 10 }}>
                  <div className="row" style={{ gap: 8, alignItems: 'center', fontWeight: 800, fontSize: 16 }}>
                    <span aria-hidden="true" style={{ width: 16, height: 16, borderRadius: 5, background: g.color, flex: 'none' }} />{g.group}
                  </div>
                  {g.subs.map((sg) => (
                    <div key={sg.sub || g.group}>
                      {sg.sub && <div style={{ fontWeight: 700, fontSize: 14.5, color: '#345', margin: '8px 24px 2px 0' }}>{sg.sub}</div>}
                      {sg.items.map((o) => (
                        <button key={o.value} type="button" aria-pressed={v.entity === o.value}
                          onClick={() => { set('entity')(o.value); setQuery(''); setListOpen(false) }}
                          style={{ display: 'flex', gap: 10, alignItems: 'center', width: '100%', textAlign: 'start', background: v.entity === o.value ? '#e6f4f4' : 'none', border: 0, borderBottom: '1px solid #eef2f2', padding: '9px 24px 9px 6px', cursor: 'pointer', font: 'inherit', fontSize: 16.5 }}>
                          <strong>{o.name}</strong><span className="card-meta">{o.meta}</span>
                        </button>
                      ))}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="full"><TextAreaField label="תיאור הפגישה — מלל חופשי" rows={3} value={v.task} onChange={set('task')} placeholder="למשל: פגישת הכרות, לבחון שיתוף פעולה. להביא ברושור ומחירון." /></div>
        {err.task && <div className="full err" role="alert">{err.task}</div>}
        <div className="full field">
          <span style={{ font: '700 13px var(--font-ui)' }}>חברה — מי מהחברה מגיע? אפשר יותר מאחד</span>
          <div className="row" style={{ gap: 10, marginTop: 6 }} role="group" aria-label="חברה">
            {COMPANY.map((name) => {
              const on = company.includes(name)
              return (
                <button key={name} type="button" aria-pressed={on}
                  onClick={() => setCompany((cur) => (on ? cur.filter((x) => x !== name) : [...cur, name]))}
                  style={{ flex: 1, minHeight: 54, borderRadius: 12, fontSize: 17, fontWeight: 700, cursor: 'pointer', fontFamily: 'var(--font-ui)', border: `1.5px solid ${on ? '#0b6e7a' : '#9fc6cc'}`, background: on ? '#0b6e7a' : '#fff', color: on ? '#fff' : 'inherit' }}>
                  {name}{on ? ' ✓' : ''}
                </button>
              )
            })}
          </div>
          {err.company && <div className="err" role="alert">{err.company}</div>}
          <div className="hint">רק פגישה שאלון מופיע בה תוצע להוספה ליומן Google האישי של אלון.</div>
        </div>
      </FormShell>
    )
  }

  return (
    <FormShell title={editId ? 'עריכת משימה' : 'משימה חדשה'} onSubmit={submit} submitLabel={editId ? 'שמירה' : 'הוספת משימה'}>
      <TextField label="תאריך" type="date" value={v.date} onChange={(e) => set('date')(e.target.value)} error={err.date} hint="ברירת המחדל: היום" />
      <TextField label="שעה" type="time" value={v.time} onChange={(e) => set('time')(e.target.value)} error={err.time} hint={editId ? undefined : 'השעה האמיתית של הפגישה'} />
      <div className="full"><TextField label="איפה הפגישה" value={v.location} onChange={(e) => set('location')(e.target.value)} placeholder="בבית" hint="אם לא כותבים, הפגישה בבית הלקוח/ה" /></div>
      <div className="full"><SelectField label="לקוח/ה" value={v.clientId} onChange={pickClient} options={clients.map((c) => ({ value: c.id, label: c.name }))} placeholder="בחרי לקוח/ה" error={err.clientId} /></div>
      <div className="full"><TextField label="משימה" value={v.task} onChange={(e) => set('task')(e.target.value)} error={err.task} placeholder="למשל: ליווי לרופא + מרשמים" /></div>
      <SelectField label="מלווה/ת" value={v.staffId} onChange={set('staffId')} options={assignable.map((s) => ({ value: s.id, label: s.name }))} placeholder="ללא מלווה/ת" />
      <SelectField label="ספק" value={v.vendorId} onChange={set('vendorId')} options={vendorOptions} placeholder="ללא ספק" />
      <SelectField label="אזור" value={v.regionId} onChange={set('regionId')} options={regions.map((r) => ({ value: String(r.id), label: r.name }))} placeholder="בחרי אזור" error={err.regionId} />
      {editId && <SelectField label="סטטוס" value={v.status} onChange={set('status')} options={TASK_STATUSES} />}
      {editId && <TextField label="שעת כניסה בפועל" type="time" value={v.checkedIn} onChange={(e) => set('checkedIn')(e.target.value)} error={err.checkedIn} hint="לתיקון ידני אם המלווה/ת לא דיווח/ה" />}
      {editId && <TextField label="שעת יציאה בפועל" type="time" value={v.checkedOut} onChange={(e) => set('checkedOut')(e.target.value)} error={err.checkedOut} />}
      {!v.staffId && !v.vendorId && <div className="full notice">בלי מלווה/ת או ספק האירוע יופיע כ"ללא שיבוץ" ויחכה לשיבוץ.</div>}
    </FormShell>
  )
}

// ---------------------------------------------------------------- Client
type ClientRow = Record<string, string | number | null>
function ClientForm({ editId, initial, ordererName, ordererPhone, preset }: { editId: string | null; initial?: ClientRow; ordererName?: string; ordererPhone?: string; preset?: Record<string, string> }) {
  const { clients, assignable, regions, plans, saveClient, closeForm, notify } = useStore()
  const i = initial ?? {}
  const str = (k: string) => (i[k] == null ? '' : String(i[k]))
  const existingTrial = str('trial_ends_on')
  const [v, setV] = useState({
    name: str('full_name') || preset?.clientName || '', birthDate: str('birth_date'), residence: str('residence') || preset?.area || '', regionId: str('region_id'), planId: str('plan_id') || preset?.planId || 'basic',
    trial: editId ? !!existingTrial && existingTrial >= TODAY : false, companionId: str('regular_companion_id'), orderer: ordererName ?? '', ordererPhone: ordererPhone ?? '',
    phone: str('phone'), address: str('address') || preset?.address || '', buildingCode: str('building_code'), dependency: str('dependency_level'),
    mobilityNotes: str('mobility_notes') || preset?.mobilityNotes || '', cognitiveNotes: str('cognitive_notes') || preset?.cognitiveNotes || '', cap: str('monthly_budget_cap'), cardLast4: str('card_last4'),
  })
  const [err, setErr] = useState<Errors>({})
  // A new client continues to the intake questionnaire; answers are saved together with the client.
  const [step, setStep] = useState<1 | 2>(1)
  const [intake, setIntake] = useState<Answers>(() => { try { return preset?.intake ? JSON.parse(preset.intake) as Answers : {} } catch { return {} } })
  const [busy, setBusy] = useState(false)
  const set = <K extends keyof typeof v>(k: K) => (val: (typeof v)[K]) => setV((s) => ({ ...s, [k]: val }))

  const validate = () => {
    const e: Errors = {}
    const name = v.name.trim()
    if (!name) e.name = REQUIRED
    else if (clients.some((c) => c.name === name && c.id !== editId)) e.name = 'לקוח/ה בשם הזה כבר קיים/ת'
    if (!v.birthDate) e.birthDate = REQUIRED
    else {
      const age = Math.floor((parseISO(TODAY).getTime() - parseISO(v.birthDate).getTime()) / (365.25 * 86400000))
      if (age < 50 || age > 110) e.birthDate = 'הזיני תאריך לידה שמתאים לגיל 50–110'
    }
    if (!v.residence.trim()) e.residence = REQUIRED
    if (!v.orderer.trim()) e.orderer = REQUIRED
    if (v.cardLast4 && !/^\d{4}$/.test(v.cardLast4)) e.cardLast4 = 'ארבע ספרות אחרונות בלבד'
    if (v.cap && !(Number(v.cap) >= 0)) e.cap = 'הזיני סכום תקין'
    setErr(e)
    if (Object.keys(e).length) document.querySelector('dialog.modal[open] .modal-body')?.scrollTo({ top: 0, behavior: 'smooth' })
    return Object.keys(e).length === 0
  }
  const FIELD_LABELS: Record<string, string> = { name: 'שם מלא', birthDate: 'תאריך לידה', residence: 'מקום מגורים', orderer: 'מזמין/ת השירות', cap: 'תקרה חודשית', cardLast4: 'ספרות הכרטיס' }
  const missing = Object.keys(err).map((k) => FIELD_LABELS[k]).filter(Boolean)

  const toQuestionnaire = () => { if (validate()) setStep(2) }

  const submit = async (withIntake = false) => {
    if (!validate()) { setStep(1); return }
    const name = v.name.trim()
    const monthAhead = new Date(); monthAhead.setMonth(monthAhead.getMonth() + 1)
    const trialEndsOn = !v.trial ? null : existingTrial && existingTrial >= TODAY ? existingTrial : monthAhead.toISOString().slice(0, 10)
    const savedId = await saveClient(editId, {
      name, birthDate: v.birthDate, residence: v.residence.trim(), regionId: regions.find((r) => r.name === v.residence.trim())?.id ?? (v.regionId ? Number(v.regionId) : null), planId: v.planId, trialEndsOn, companionId: v.companionId, orderer: v.orderer.trim(), ordererPhone: v.ordererPhone.trim(),
      phone: v.phone, address: v.address, buildingCode: v.buildingCode, dependency: v.dependency, mobilityNotes: v.mobilityNotes, cognitiveNotes: v.cognitiveNotes, cap: v.cap, cardLast4: v.cardLast4,
    })
    if (!savedId) return
    if (!editId && withIntake && Object.values(intake).some((x) => x.trim())) {
      const r = await saveIntake(savedId, intake)
      if (!r.ok) {
        notify(r.setup ? `נוסף/ה לקוח/ה: ${name}. השאלון לא נשמר: צריך להריץ את upgrade_0016 ב-Supabase` : `נוסף/ה לקוח/ה: ${name}. השאלון לא נשמר, אפשר למלא אותו מתיק הלקוח`)
        closeForm()
        return
      }
    }
    // The orderer's phone and relation from the questionnaire belong on their contact card too.
    if (!editId && withIntake && (intake.orderer_phone?.trim() || intake.orderer_relation?.trim())) {
      await supabase.from('family_contacts').update({ phone: intake.orderer_phone?.trim() || null, relation: intake.orderer_relation?.trim() || null }).eq('client_id', savedId).eq('is_orderer', true)
    }
    notify(editId ? 'פרטי הלקוח/ה עודכנו' : `נוסף/ה לקוח/ה: ${name}`)
    closeForm()
  }

  const finish = async (withIntake: boolean) => {
    if (busy) return
    setBusy(true)
    try { await submit(withIntake) } finally { setBusy(false) }
  }

  if (!editId && step === 2) {
    return (
      <Modal
        wide
        title={`שאלון היכרות · ${v.name.trim() || 'לקוח/ה חדש/ה'}`}
        onClose={closeForm}
        footer={
          <>
            <Button disabled={busy} onClick={() => void finish(true)}>{busy ? 'שומרת…' : 'הוספת לקוח/ה'}</Button>
            <Button variant="secondary" disabled={busy} onClick={() => setStep(1)}>חזרה לפרטים</Button>
            <Button variant="quiet" disabled={busy} onClick={() => void finish(false)}>הוספה בלי שאלון</Button>
          </>
        }
      >
        <IntakeFields values={intake} onChange={(k, val) => setIntake((cur) => ({ ...cur, [k]: val }))} />
      </Modal>
    )
  }

  return (
    <FormShell title={editId ? 'עריכת פרטי לקוח/ה' : 'לקוח/ה חדש/ה · פרטים'} onSubmit={editId ? () => submit() : toQuestionnaire} submitLabel={editId ? 'שמירה' : 'המשך לשאלון היכרות'}>
      {missing.length > 0 && <div className="full"><Callout tone="warning" title="צריך להשלים כמה פרטים לפני שממשיכים">{missing.join(' · ')}</Callout></div>}
      <div className="full"><TextField label="שם מלא" value={v.name} onChange={(e) => set('name')(e.target.value)} error={err.name} /></div>
      <TextField label="תאריך לידה" type="date" value={v.birthDate} onChange={(e) => set('birthDate')(e.target.value)} error={err.birthDate} />
      <TextField label="מקום מגורים" value={v.residence} onChange={(e) => set('residence')(e.target.value)} error={err.residence} placeholder="למשל: רמת השרון" />
      <SelectField label="מסלול" value={v.planId} onChange={set('planId')} options={plans.map((p) => ({ value: p.id, label: p.name }))} />
      <SelectField label="מלווה קבוע/ה" value={v.companionId} onChange={set('companionId')} options={assignable.map((s) => ({ value: s.id, label: s.name }))} placeholder="עדיין ללא" />
      <div className="full"><TextField label="מזמין/ת השירות" value={v.orderer} onChange={(e) => set('orderer')(e.target.value)} error={err.orderer} hint="בן או בת משפחה שמזמינים ומקבלים את החשבוניות" /></div>
      <div className="full"><TextField label="טלפון המזמין/ת" type="tel" dir="ltr" value={v.ordererPhone} onChange={(e) => set('ordererPhone')(e.target.value)} placeholder="052-000-0000" /></div>
      <TextField label="טלפון" type="tel" dir="ltr" value={v.phone} onChange={(e) => set('phone')(e.target.value)} placeholder="052-000-0000" />
      <TextField label="קוד לבניין" dir="ltr" value={v.buildingCode} onChange={(e) => set('buildingCode')(e.target.value)} />
      <div className="full"><TextField label="כתובת" value={v.address} onChange={(e) => set('address')(e.target.value)} /></div>
      <div className="full"><SelectField label="רמת תלות" value={v.dependency} onChange={set('dependency')} options={DEPENDENCY_LEVELS} placeholder="לא הוגדר" /></div>
      <div className="full"><TextAreaField label="ניידות" value={v.mobilityNotes} onChange={set('mobilityNotes')} placeholder="למשל: הליכון · מדרגות בקושי · מעלית בבניין" /></div>
      <div className="full"><TextAreaField label="מצב קוגניטיבי" value={v.cognitiveNotes} onChange={set('cognitiveNotes')} /></div>
      <TextField label="תקרה חודשית לחיובים נוספים (₪)" type="number" inputMode="decimal" min="0" value={v.cap} onChange={(e) => set('cap')(e.target.value)} error={err.cap} />
      <TextField label="ארבע ספרות אחרונות של הכרטיס" dir="ltr" maxLength={4} value={v.cardLast4} onChange={(e) => set('cardLast4')(e.target.value)} error={err.cardLast4} />
    </FormShell>
  )
}

// ---------------------------------------------------------------- Vendor
function VendorForm({ editId, initial }: { editId: string | null; initial?: { vendor: Record<string, string>; regionIds: number[]; prices: Record<string, string | number>[] } }) {
  const { vendors, regions, saveVendor, closeForm, notify } = useStore()
  const [v, setV] = useState({
    name: initial?.vendor.name ?? '', trade: initial?.vendor.trade ?? '', regionIds: initial?.regionIds ?? ([] as number[]),
    license: ymOf(initial?.vendor.license_expires_on ?? null), insurance: ymOf(initial?.vendor.insurance_expires_on ?? null),
    contactName: initial?.vendor.contact_name ?? '', phone: initial?.vendor.phone ?? '', email: initial?.vendor.email ?? '',
    website: initial?.vendor.website ?? '', since: initial?.vendor.relationship_started_on ?? '', notes: initial?.vendor.notes ?? '',
    category: initial?.vendor.category ?? inferVendorCategory(initial?.vendor.trade ?? '').category,
    subTrade: initial?.vendor.sub_trade ?? inferVendorCategory(initial?.vendor.trade ?? '').subTrade,
    owner: (initial?.vendor.owner === 'roy' || initial?.vendor.owner === 'both' ? initial.vendor.owner : 'alon') as Owner,
    recommended: !!(initial?.vendor as unknown as { recommended?: boolean } | undefined)?.recommended,
  })
  const [prices, setPrices] = useState<{ id?: string; label: string; amount: string }[]>(
    initial?.prices.length ? initial.prices.map((p) => ({ id: String(p.id), label: String(p.label), amount: String(p.amount) })) : [{ label: 'ביקור', amount: '' }],
  )
  const [err, setErr] = useState<Errors>({})
  const set = <K extends keyof typeof v>(k: K) => (val: (typeof v)[K]) => setV((s) => ({ ...s, [k]: val }))
  const cutoff = TODAY.slice(0, 7)
  const expired = (!!v.license && v.license < cutoff) || (!!v.insurance && v.insurance < cutoff)

  /** Contact columns come from migration 0019; until it runs, send only what has a value or already exists, so saving still works. */
  const contactRow = () => {
    const url = v.website.trim()
    const vals: Record<string, string | null> = {
      contact_name: v.contactName.trim() || null, phone: v.phone.trim() || null, email: v.email.trim() || null,
      website: url ? (/^https?:\/\//i.test(url) ? url : `https://${url}`) : null, relationship_started_on: v.since || null, notes: v.notes.trim() || null,
    }
    return Object.fromEntries(Object.entries(vals).filter(([k, x]) => x !== null || (initial?.vendor && k in initial.vendor)))
  }

  const submit = async () => {
    const e: Errors = {}
    const name = v.name.trim()
    if (!name) e.name = REQUIRED
    else if (vendors.some((x) => x.name === name && x.id !== editId)) e.name = 'ספק בשם הזה כבר קיים'
    if (!v.trade.trim()) e.trade = REQUIRED
    if (v.email.trim() && !/^\S+@\S+\.\S+$/.test(v.email.trim())) e.email = 'כתובת מייל לא תקינה'
    if (v.since && v.since > TODAY) e.since = 'התאריך עוד לא הגיע'
    if (!v.license) e.license = 'הזיני תוקף רישיון'
    if (!v.insurance) e.insurance = 'הזיני תוקף ביטוח'
    const items = prices.filter((p) => p.label.trim() || p.amount)
    if (!items.length) e.prices = 'הוסיפי לפחות מחיר אחד'
    else if (items.some((p) => !p.label.trim() || p.amount === '' || !(Number(p.amount) >= 0))) e.prices = 'לכל מחיר צריך שם וסכום'
    setErr(e)
    if (Object.keys(e).length) return
    const ok = await saveVendor(editId, {
      name, trade: v.trade.trim(), regionIds: v.regionIds, licenseExpiry: endOfMonth(v.license), insuranceExpiry: endOfMonth(v.insurance),
      contact: contactRow(), prices: items.map((p) => ({ id: p.id, label: p.label.trim(), amount: Number(p.amount) })),
      category: v.category, subTrade: v.category === 'home' ? v.subTrade : '', owner: v.owner, recommended: v.recommended,
    })
    if (!ok) return
    notify(editId ? 'פרטי הספק עודכנו' : expired ? `${name} נוסף ומוקפא עד העלאת מסמך מעודכן` : `נוסף ספק: ${name}`)
    closeForm()
  }

  return (
    <FormShell title={editId ? 'עריכת ספק' : 'ספק חדש'} onSubmit={submit} submitLabel={editId ? 'שמירה' : 'הוספת ספק'}>
      <div className="full"><TextField label="שם בעל המקצוע / העסק" value={v.name} onChange={(e) => set('name')(e.target.value)} error={err.name} /></div>
      <div className="full"><TextField label="תחום" value={v.trade} onChange={(e) => set('trade')(e.target.value)} error={err.trade} placeholder="למשל: אינסטלציה" /></div>
      <SelectField label="קטגוריה" value={v.category} onChange={(val) => set('category')(val as typeof v.category)} options={VENDOR_CATEGORIES} />
      {v.category === 'home'
        ? <SelectField label="תת־מקצוע באחזקת הבית" value={v.subTrade || 'אחר'} onChange={set('subTrade')} options={HOME_SUB_TRADES.map((x) => ({ value: x, label: x }))} />
        : <div />}
      <div className="full row" style={{ gap: 16, flexWrap: 'wrap', alignItems: 'center' }}>
        <OwnerControl owner={v.owner} name={v.name || 'הספק'} onChange={set('owner')} />
        <button type="button" className={`chip${v.recommended ? ' active' : ''}`} aria-pressed={v.recommended} onClick={() => set('recommended')(!v.recommended)}>★ מומלץ</button>
      </div>
      <div className="full"><CheckGroup label="אזורי פעילות" options={regions.map((r) => ({ value: r.id, label: r.name }))} value={v.regionIds} onChange={set('regionIds')} error={err.regionIds} /></div>
      <TextField label="איש קשר" value={v.contactName} onChange={(e) => set('contactName')(e.target.value)} />
      <TextField label="טלפון" type="tel" inputMode="tel" dir="ltr" value={v.phone} onChange={(e) => set('phone')(e.target.value)} />
      <TextField label="מייל" type="email" dir="ltr" value={v.email} onChange={(e) => set('email')(e.target.value)} error={err.email} />
      <TextField label="אתר הספק (קישור)" type="url" dir="ltr" placeholder="https://" value={v.website} onChange={(e) => set('website')(e.target.value)} />
      <TextField label="תחילת קשר עם החברה" type="date" max={TODAY} value={v.since} onChange={(e) => set('since')(e.target.value)} error={err.since} />
      <div className="full"><TextAreaField label="הערות" value={v.notes} onChange={set('notes')} rows={3} /></div>
      <TextField label="תוקף רישיון" type="month" value={v.license} onChange={(e) => set('license')(e.target.value)} error={err.license} />
      <TextField label="תוקף ביטוח צד ג׳" type="month" value={v.insurance} onChange={(e) => set('insurance')(e.target.value)} error={err.insurance} />
      <div className="full stack" style={{ gap: 8 }}>
        <div style={{ font: '700 13px var(--font-ui)' }}>מחירון מוסכם (₪)</div>
        {prices.map((p, i) => (
          <div key={p.id ?? `new-${i}`} className="row" style={{ gap: 8 }}>
            <input className="input" aria-label={`שם מחיר ${i + 1}`} placeholder="ביקור / שעה / המתנה" value={p.label} onChange={(e) => setPrices((x) => x.map((y, j) => (j === i ? { ...y, label: e.target.value } : y)))} />
            <input className="input" aria-label={`סכום ${i + 1}`} type="number" inputMode="decimal" min="0" placeholder="סכום" style={{ maxWidth: 120 }} value={p.amount} onChange={(e) => setPrices((x) => x.map((y, j) => (j === i ? { ...y, amount: e.target.value } : y)))} />
            {prices.length > 1 && <button type="button" className="icon-btn" aria-label={`הסרת מחיר ${i + 1}`} onClick={() => setPrices((x) => x.filter((_, j) => j !== i))}>×</button>}
          </div>
        ))}
        {err.prices && <div className="err" role="alert" style={{ color: 'var(--danger)', font: '600 12.5px var(--font-ui)' }}>{err.prices}</div>}
        <div><Button variant="secondary" size="sm" icon="plus" onClick={() => setPrices((x) => [...x, { label: '', amount: '' }])}>הוספת מחיר</Button></div>
      </div>
      {expired && <div className="full notice">התוקף כבר עבר, אז הספק יופיע כמוקפא ולא ניתן יהיה לשבץ אותו עד העלאת מסמך מעודכן.</div>}
    </FormShell>
  )
}

// ---------------------------------------------------------------- Staff
/** The companion's photo, shown to the family and in the admin screens. Uploads right away (existing companions only). */
export function StaffPhoto({ staffId, current, name }: { staffId: string; current: string | null; name: string }) {
  const { notify, reload } = useStore()
  const [path, setPath] = useState(current)
  const [busy, setBusy] = useState(false)
  const pick = async (file: File | undefined) => {
    if (!file) return
    if (!file.type.startsWith('image/') || file.size > 4_000_000) { notify('בחרי תמונה (JPG או PNG) עד 4MB'); return }
    setBusy(true)
    const ext = file.type === 'image/png' ? 'png' : 'jpg'
    const key = `${staffId}/${Date.now()}.${ext}`
    const up = await supabase.storage.from('staff-photos').upload(key, file, { contentType: file.type, upsert: true })
    if (up.error) { console.error('photo upload failed', up.error); setBusy(false); notify('לא הצלחנו להעלות. צריך להריץ את upgrade_0018 ב-Supabase'); return }
    const { error } = await supabase.from('staff_members').update({ photo_path: key }).eq('id', staffId)
    setBusy(false)
    if (error) { console.error('photo save failed', error); notify('התמונה הועלתה אבל לא נשמרה'); return }
    setPath(key); notify('התמונה עודכנה'); reload()
  }
  const src = photoUrl(path)
  return (
    <div className="full row" style={{ gap: 14 }}>
      {src ? <img src={src} alt={name} width={64} height={64} style={{ borderRadius: '50%', objectFit: 'cover' }} /> : <span className="avatar" style={{ width: 64, height: 64, background: '#E3EAF2' }}>{name[0]}</span>}
      <label className="btn secondary sm" style={{ cursor: 'pointer' }}>{busy ? 'מעלה…' : path ? 'החלפת תמונה' : 'העלאת תמונה'}
        <input type="file" accept="image/png,image/jpeg" hidden disabled={busy} onChange={(e) => void pick(e.target.files?.[0])} />
      </label>
      <span className="card-meta">התמונה מוצגת ללקוחות באזור האישי ובניהול המלווים</span>
    </div>
  )
}

const HR_KINDS = [
  { kind: 'interview', title: 'טופס ראיון אישי', hint: 'ראיון הקבלה למלווה' },
  { kind: 'contract', title: 'חוזה עבודה חתום', hint: 'החוזה החתום' },
  { kind: 'other', title: 'טפסים נוספים', hint: 'כל מסמך אחר' },
] as const
type HrDoc = { id: string; kind: string; title: string; storage_path: string }

/** Admin-only HR file: meeting notes + uploaded documents. Documents upload right away; notes save with the form. */
function StaffHr({ staffId, notes, onNotes }: { staffId: string; notes: string; onNotes: (v: string) => void }) {
  const { notify } = useStore()
  const [docs, setDocs] = useState<HrDoc[]>([])
  const [ready, setReady] = useState(true)
  const [busy, setBusy] = useState<string | null>(null)
  const load = async () => {
    const { data, error } = await supabase.from('staff_documents').select('id, kind, title, storage_path').eq('staff_id', staffId).order('uploaded_at')
    if (error) { setReady(false); return }
    setDocs((data ?? []) as HrDoc[])
  }
  useEffect(() => { void load() }, [staffId]) // eslint-disable-line react-hooks/exhaustive-deps

  const upload = async (kind: string, file: File | undefined) => {
    if (!file) return
    if (file.size > 15_000_000) { notify('הקובץ גדול מ-15MB'); return }
    setBusy(kind)
    const key = `${staffId}/${Date.now()}-${file.name.replace(/[^\w.\-]+/g, '_')}`
    const up = await supabase.storage.from('staff-documents').upload(key, file, { contentType: file.type || undefined })
    if (up.error) { console.error('staff document upload failed', up.error); setBusy(null); notify('לא הצלחנו להעלות את הקובץ'); return }
    const { data: u } = await supabase.auth.getUser()
    const { error } = await supabase.from('staff_documents').insert({ staff_id: staffId, kind, title: file.name, storage_path: key, uploaded_by: u.user?.id ?? null })
    setBusy(null)
    if (error) { console.error('staff document save failed', error); notify('הקובץ הועלה אבל לא נשמר'); return }
    notify('הקובץ הועלה'); void load()
  }
  const open = async (d: HrDoc) => {
    const { data, error } = await supabase.storage.from('staff-documents').createSignedUrl(d.storage_path, 120)
    if (error || !data) { notify('לא הצלחנו לפתוח את הקובץ'); return }
    window.open(data.signedUrl, '_blank', 'noopener')
  }
  const remove = async (d: HrDoc) => {
    await supabase.storage.from('staff-documents').remove([d.storage_path])
    const { error } = await supabase.from('staff_documents').delete().eq('id', d.id)
    if (error) { notify('לא הצלחנו למחוק'); return }
    void load()
  }

  if (!ready) return <div className="full notice">תיק המלווה (סיכום פגישות ומסמכים) יופעל אחרי הרצת upgrade_0026 ב-Supabase.</div>
  return (
    <>
      <div className="full"><TextAreaField label="סיכום פגישות איתי" rows={5} value={notes} onChange={onNotes} hint="מוצג למנהלים בלבד. נשמר עם לחיצה על שמירה." /></div>
      {HR_KINDS.map((k) => {
        const mine = docs.filter((d) => d.kind === k.kind)
        return (
          <div key={k.kind} className="full stack" style={{ gap: 8 }}>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <strong style={{ font: '600 14px var(--font-ui)' }}>{k.title}</strong>
              <label className="btn secondary sm" style={{ cursor: 'pointer' }}>{busy === k.kind ? 'מעלה…' : 'העלאת קובץ'}
                <input type="file" accept="application/pdf,image/*,.doc,.docx" hidden disabled={busy !== null} onChange={(e) => { void upload(k.kind, e.target.files?.[0]); e.target.value = '' }} />
              </label>
            </div>
            {mine.map((d) => (
              <div key={d.id} className="item-box row" style={{ gap: 8, padding: '9px 11px', fontSize: 13.5, justifyContent: 'space-between' }}>
                <button type="button" className="row" style={{ gap: 8, background: 'none', border: 0, cursor: 'pointer', font: 'inherit', color: 'inherit', textAlign: 'start' }} onClick={() => void open(d)}>
                  <Icon name="document" size={17} />{d.title}
                </button>
                <RowActions what={d.title} onEdit={() => void open(d)} onDelete={() => void remove(d)} />
              </div>
            ))}
            {mine.length === 0 && <div className="card-meta">{k.hint}: עוד לא הועלה.</div>}
          </div>
        )
      })}
    </>
  )
}

function StaffForm({ editId, initial, preset }: { editId: string | null; initial?: { staff: Record<string, unknown>; regionIds: number[]; regionNames?: string[] }; preset?: Record<string, string> }) {
  const { staff, saveStaff, closeForm, notify } = useStore()
  const s0 = initial?.staff ?? {}
  const prof = s0.profiles as { email: string | null } | { email: string | null }[] | null | undefined
  const currentEmail = (Array.isArray(prof) ? prof[0]?.email : prof?.email) ?? null
  const [v, setV] = useState({
    status: (s0.status as string) ?? 'before_interview', name: (s0.full_name as string) ?? preset?.name ?? '', jobTitle: (s0.job_title as string) ?? JOB_TITLES[0].value, gender: (s0.gender as string) ?? 'f',
    phone: (s0.phone as string) ?? preset?.phone ?? '', languages: ((s0.languages as string[]) ?? []).join(', ') || preset?.languages || '', workArea: (s0.work_area as string) || (initial?.regionNames ?? []).join(', ') || preset?.area || '',
    email: currentEmail ?? preset?.email ?? '',
  })
  const [notes, setNotes] = useState(preset?.notes ?? '')
  const [notesLoaded, setNotesLoaded] = useState(false)
  useEffect(() => {
    if (!editId) return
    void supabase.from('staff_hr_notes').select('meeting_notes').eq('staff_id', editId).maybeSingle().then(({ data }) => { setNotes((data?.meeting_notes as string) ?? ''); setNotesLoaded(true) })
  }, [editId])
  const [err, setErr] = useState<Errors>({})
  const set = <K extends keyof typeof v>(k: K) => (val: (typeof v)[K]) => setV((s) => ({ ...s, [k]: val }))

  const submit = async () => {
    const e: Errors = {}
    const name = v.name.trim()
    if (!name) e.name = REQUIRED
    else if (staff.some((x) => x.name === name && x.id !== editId)) e.name = 'מלווה בשם הזה כבר קיים/ת'
    if (!v.languages.trim()) e.languages = REQUIRED
    if (v.email.trim() && !/^\S+@\S+\.\S+$/.test(v.email.trim())) e.email = 'כתובת אימייל לא תקינה'
    setErr(e)
    if (Object.keys(e).length) return
    const ok = await saveStaff(editId, { status: v.status, name, jobTitle: v.jobTitle, gender: v.gender, phone: v.phone, languages: v.languages, workArea: v.workArea.trim(), email: v.email, currentEmail })
    if (!ok) return
    if ((editId && notesLoaded) || (!editId && notes.trim())) {
      let sid = editId
      if (!sid) {
        const { data: created } = await supabase.from('staff_members').select('id').eq('full_name', name).order('created_at', { ascending: false }).limit(1).maybeSingle()
        sid = (created?.id as string) ?? null
      }
      if (sid) {
        const { error } = await supabase.from('staff_hr_notes').upsert({ staff_id: sid, meeting_notes: notes, updated_at: new Date().toISOString() })
        if (error) { console.error('hr notes save failed', error); notify('סיכום הפגישות לא נשמר'); return }
      }
    }
    notify(editId ? 'פרטי המלווה עודכנו' : `נוסף/ה מלווה: ${shortName(name)}`)
    closeForm()
  }

  return (
    <FormShell title={editId ? 'עריכת מלווה' : 'מלווה חדש/ה'} onSubmit={submit} submitLabel={editId ? 'שמירה' : 'הוספת מלווה'}>
      {!editId && preset?.notes && <div className="full notice">הועבר מלקוחות חדשים / לידים, הפרטים מולאו מהליד. סטטוס לפני ראיון{preset.area ? `, מקום מגורים מהליד: ${preset.area}` : ''}. למלא אזור עבודה לפי הראיון ולשמור.</div>}
      <div className="full"><TextField label="שם מלא" value={v.name} onChange={(e) => set('name')(e.target.value)} error={err.name} /></div>
      <div className="full"><SelectField label="סטטוס" value={v.status} onChange={set('status')} options={STAFF_STATUS.map((x) => ({ value: x.value, label: x.label }))} /></div>
      <SelectField label="תפקיד" value={v.jobTitle} onChange={set('jobTitle')} options={JOB_TITLES} />
      <SelectField label="מגדר" value={v.gender} onChange={set('gender')} options={[{ value: 'f', label: 'אישה' }, { value: 'm', label: 'גבר' }]} />
      <TextField label="טלפון" type="tel" dir="ltr" value={v.phone} onChange={(e) => set('phone')(e.target.value)} placeholder="052-000-0000" />
      <TextField label="שפות" value={v.languages} onChange={(e) => set('languages')(e.target.value)} error={err.languages} placeholder="עברית, אנגלית" hint="מופרדות בפסיק" />
      <div className="full"><TextField label="אזור עבודה" value={v.workArea} onChange={(e) => set('workArea')(e.target.value)} placeholder="למשל: רמת השרון, הרצליה וצפון תל אביב" hint="טקסט חופשי, ממלאים לפי הראיון" /></div>
      {editId && <StaffPhoto staffId={editId} current={(s0.photo_path as string) ?? null} name={v.name || 'מלווה'} />}
      <div className="full"><TextField label="אימייל להתחברות לאפליקציה" type="email" dir="ltr" value={v.email} onChange={(e) => set('email')(e.target.value)} error={err.email}
        hint={currentEmail ? 'החשבון מחובר. מחיקת האימייל תנתק את הגישה.' : 'קודם יוצרים משתמש ב-Supabase ← Authentication ← Add user, ואז מזינים כאן את אותו אימייל.'} /></div>
      {editId && <StaffHr staffId={editId} notes={notes} onNotes={setNotes} />}
      {!editId && preset?.notes && <div className="full"><TextAreaField label="סיכום מהליד" value={notes} onChange={setNotes} /></div>}
    </FormShell>
  )
}


// ---------------------------------------------------------------- Recurring visit slot
const minutes = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m }

function SlotForm({ editId, preset }: { editId: string | null; preset: Record<string, string> }) {
  const { slots, clients, assignable, tasks, saveSlot, closeForm, notify } = useStore()
  const existing = editId ? slots.find((x) => x.id === editId) : undefined
  const initialClient = existing?.clientId ?? preset.clientId ?? ''
  const [v, setV] = useState({
    clientId: initialClient, weekday: String(existing?.weekday ?? 0), start: existing?.start ?? '', end: existing?.end ?? '', purpose: existing?.purpose ?? '',
    staffId: existing ? (existing.staffId ?? '') : (clients.find((c) => c.id === initialClient)?.companionId ?? ''),
    validFrom: existing?.validFrom ?? TODAY, validTo: existing?.validTo ?? '', active: existing?.active ?? true,
  })
  const [err, setErr] = useState<Errors>({})
  const set = <K extends keyof typeof v>(k: K) => (val: (typeof v)[K]) => setV((s) => ({ ...s, [k]: val }))

  // Heads-up (not a block): the chosen companion already has a visit at that time on that weekday in the coming weeks.
  const clash = (() => {
    if (!v.staffId || !v.start) return null
    const from = minutes(v.start), to = v.end ? minutes(v.end) : from + 120
    const horizon = toISO(addDays(parseISO(TODAY), 35))
    return tasks.find((t) => t.staffId === v.staffId && t.slotId !== editId && t.date >= TODAY && t.date <= horizon
      && parseISO(t.date).getDay() === Number(v.weekday) && t.statusKey !== 'cancelled'
      && minutes(t.time) < to && (t.end ? minutes(t.end) : minutes(t.time) + 120) > from) ?? null
  })()

  const submit = async () => {
    const e: Errors = {}
    if (!v.clientId) e.clientId = 'בחרי לקוח/ה'
    if (!v.start) e.start = REQUIRED
    if (v.end && v.start && v.end <= v.start) e.end = 'שעת הסיום חייבת להיות אחרי ההתחלה'
    if (!v.purpose.trim()) e.purpose = 'כתבי את מטרת הביקור'
    if (!v.validFrom) e.validFrom = REQUIRED
    if (v.validTo && v.validFrom && v.validTo < v.validFrom) e.validTo = 'התאריך חייב להיות אחרי ההתחלה'
    setErr(e)
    if (Object.keys(e).length) return
    const ok = await saveSlot(editId, { clientId: v.clientId, weekday: Number(v.weekday), start: v.start, end: v.end, purpose: v.purpose, staffId: v.staffId, validFrom: v.validFrom, validTo: v.validTo, active: v.active })
    if (!ok) return
    notify(editId ? 'הביקור הקבוע עודכן, והביקורים העתידיים התעדכנו' : 'נוסף ביקור קבוע. הביקורים נוצרו בלו"ז לחודש הקרוב')
    closeForm()
  }

  return (
    <FormShell title={editId ? 'עריכת ביקור קבוע' : 'ביקור קבוע חדש'} onSubmit={submit} submitLabel={editId ? 'שמירה' : 'הוספה'}>
      <div className="full"><SelectField label="לקוח/ה" value={v.clientId} onChange={(id) => setV((s) => ({ ...s, clientId: id, staffId: s.staffId || (clients.find((c) => c.id === id)?.companionId ?? '') }))} options={clients.map((c) => ({ value: c.id, label: c.name }))} placeholder="בחרי לקוח/ה" error={err.clientId} /></div>
      <SelectField label="יום בשבוע" value={v.weekday} onChange={set('weekday')} options={DAY_NAMES.map((n, i) => ({ value: String(i), label: n }))} />
      <SelectField label="מלווה/ת" value={v.staffId} onChange={set('staffId')} options={assignable.map((s) => ({ value: s.id, label: s.name }))} placeholder="עדיין ללא" />
      <TextField label="שעת התחלה" type="time" value={v.start} onChange={(e) => set('start')(e.target.value)} error={err.start} />
      <TextField label="שעת סיום" type="time" value={v.end} onChange={(e) => set('end')(e.target.value)} error={err.end} hint="בלי שעת סיום לא ניתן לחשב תוספת זמן" />
      <div className="full"><TextField label="מטרת הביקור" value={v.purpose} onChange={(e) => set('purpose')(e.target.value)} error={err.purpose} placeholder="למשל: ליווי לרופא, קניות, הליכה" /></div>
      <TextField label="בתוקף מתאריך" type="date" value={v.validFrom} onChange={(e) => set('validFrom')(e.target.value)} error={err.validFrom} />
      <TextField label="עד תאריך (אופציונלי)" type="date" value={v.validTo} onChange={(e) => set('validTo')(e.target.value)} error={err.validTo} />
      {editId && (
        <label className="full row" style={{ gap: 10, font: '600 14px var(--font-ui)', minHeight: 44 }}>
          <input type="checkbox" checked={v.active} onChange={(e) => set('active')(e.target.checked)} style={{ width: 20, height: 20 }} />
          פעיל (כיבוי מסיר את הביקורים העתידיים שטרם התקיימו)
        </label>
      )}
      {clash && <div className="full notice">למלווה/ת כבר יש ביקור באותו יום ובשעות חופפות: {clash.client}, {formatDM(parseISO(clash.date))} {clash.time}. אפשר לשמור, אבל כדאי לבדוק.</div>}
    </FormShell>
  )
}

// ---------------------------------------------------------------- Office planning item
function ItemForm({ editId, preset }: { editId: string | null; preset: Record<string, string> }) {
  const { items, clients, vendors, admins, saveItem, closeForm, notify } = useStore()
  const existing = editId ? items.find((x) => x.id === editId) : undefined
  const [v, setV] = useState({
    clientId: existing?.clientId ?? preset.clientId ?? '', kind: existing?.kind ?? preset.kind ?? 'transport', title: existing?.title ?? '',
    eventDate: existing?.eventDate ?? preset.date ?? '', dueDate: existing?.dueDate ?? '', assigneeId: existing?.assigneeId ?? '',
    vendorId: existing?.vendorId ?? '', status: existing?.status ?? 'new', notes: existing?.notes ?? '',
  })
  const [dueTouched, setDueTouched] = useState(!!existing?.dueDate)
  const [err, setErr] = useState<Errors>({})
  const set = <K extends keyof typeof v>(k: K) => (val: (typeof v)[K]) => setV((s) => ({ ...s, [k]: val }))
  const vendorOptions = vendors.filter((x) => !x.licBad || x.id === existing?.vendorId).map((x) => ({ value: x.id, label: x.licBad ? `${x.name} (מוקפא)` : x.name }))

  // Default deadline: 3 days before the event (the plan promises 3 days' notice), until the user picks one.
  const pickEventDate = (d: string) => setV((s) => ({ ...s, eventDate: d, dueDate: dueTouched || !d ? s.dueDate : toISO(addDays(parseISO(d), -3)) }))

  const submit = async () => {
    const e: Errors = {}
    if (!v.clientId) e.clientId = 'בחרי לקוח/ה'
    if (!v.title.trim()) e.title = REQUIRED
    if (!v.eventDate) e.eventDate = REQUIRED
    if (v.dueDate && v.eventDate && v.dueDate > v.eventDate) e.dueDate = 'המועד לסיום התיאום חייב להיות לפני האירוע'
    setErr(e)
    if (Object.keys(e).length) return
    const ok = await saveItem(editId, { clientId: v.clientId, kind: v.kind, title: v.title, eventDate: v.eventDate, dueDate: v.dueDate, assigneeId: v.assigneeId, vendorId: v.vendorId, status: v.status, notes: v.notes })
    if (!ok) return
    notify(editId ? 'הפריט עודכן' : 'הפריט נוסף ללוח הניהול')
    closeForm()
  }

  return (
    <FormShell title={editId ? 'עריכת פריט תיאום' : 'פריט תיאום חדש'} onSubmit={submit} submitLabel={editId ? 'שמירה' : 'הוספה'}>
      <div className="full"><SelectField label="לקוח/ה" value={v.clientId} onChange={set('clientId')} options={clients.map((c) => ({ value: c.id, label: c.name }))} placeholder="בחרי לקוח/ה" error={err.clientId} /></div>
      <SelectField label="סוג" value={v.kind} onChange={set('kind')} options={ITEM_KINDS} />
      <SelectField label="סטטוס" value={v.status} onChange={set('status')} options={ITEM_STATUSES.map((s) => ({ value: s.value, label: s.label }))} />
      <div className="full"><TextField label="מה צריך לתאם" value={v.title} onChange={(e) => set('title')(e.target.value)} error={err.title} placeholder="למשל: מונית VIP להצגה + המתנה" /></div>
      <TextField label="תאריך האירוע" type="date" value={v.eventDate} onChange={(e) => pickEventDate(e.target.value)} error={err.eventDate} />
      <TextField label="לסיים לתאם עד" type="date" value={v.dueDate} onChange={(e) => { setDueTouched(true); set('dueDate')(e.target.value) }} error={err.dueDate} hint="ברירת מחדל: שלושה ימים לפני האירוע" />
      <SelectField label="בטיפול של" value={v.assigneeId} onChange={set('assigneeId')} options={admins.map((a) => ({ value: a.id, label: a.name }))} placeholder="עוד לא הוקצה" />
      <SelectField label="ספק" value={v.vendorId} onChange={set('vendorId')} options={vendorOptions} placeholder="ללא ספק" />
      <div className="full"><TextAreaField label="הערות" value={v.notes} onChange={set('notes')} /></div>
    </FormShell>
  )
}

// ---------------------------------------------------------------- Hosts
export default function FormHost() {
  const { form } = useStore()
  if (!form) return null
  const preset = form.preset ?? {}
  const id = preset.id ?? null
  // key resets local state each time a form is opened
  switch (form.kind) {
    case 'task': return <TaskForm key={`task-${id}`} editId={id} preset={preset} />
    case 'slot': return <SlotForm key={`slot-${id}`} editId={id} preset={preset} />
    case 'item': return <ItemForm key={`item-${id}`} editId={id} preset={preset} />
    case 'client':
      return id
        ? <EditLoader key={`c-${id}`} title="עריכת פרטי לקוח/ה" load={() => fetchClientForEdit(id)}>
            {(d) => <ClientForm editId={id} initial={d.client as ClientRow} ordererName={(d.orderer?.full_name as string) ?? ''} ordererPhone={(d.orderer?.phone as string) ?? ''} />}
          </EditLoader>
        : <ClientForm key="client" editId={null} ordererName={preset.orderer} ordererPhone={preset.ordererPhone} preset={preset} />
    case 'vendor':
      return id
        ? <EditLoader key={`v-${id}`} title="עריכת ספק" load={() => fetchVendorForEdit(id)}>{(d) => <VendorForm editId={id} initial={d as never} />}</EditLoader>
        : <VendorForm key="vendor" editId={null} />
    case 'staff':
      return id
        ? <EditLoader key={`s-${id}`} title="עריכת מלווה" load={() => fetchStaffForEdit(id)}>{(d) => <StaffForm editId={id} initial={d} />}</EditLoader>
        : <StaffForm key="staff" editId={null} preset={preset} />
  }
}

const KIND_LABEL = { task: 'המשימה', client: 'הלקוח/ה', vendor: 'הספק', staff: 'המלווה', slot: 'הביקור הקבוע', item: 'הפריט' } as const

export function DeleteHost() {
  const { pendingDelete, cancelDelete, confirmDelete } = useStore()
  const { isOwner, session } = useAuth()
  const [busy, setBusy] = useState(false)
  const [pw, setPw] = useState('')
  const [pwError, setPwError] = useState('')
  const [showPw, setShowPw] = useState(false)
  const pendingId = pendingDelete?.id
  useEffect(() => { setPw(''); setPwError(''); setShowPw(false) }, [pendingId])
  if (!pendingDelete) return null

  // Deleting a client needs the owner's approval: only the owner can do it, and only after re-entering the password.
  const needsOwner = pendingDelete.kind === 'client'
  const run = async () => {
    setBusy(true)
    setPwError('')
    if (needsOwner) {
      const { error } = await supabase.auth.signInWithPassword({ email: session?.user.email ?? '', password: pw })
      if (error) { setPwError('הסיסמה שגויה'); setBusy(false); return }
    }
    await confirmDelete()
    setBusy(false)
  }

  if (needsOwner && !isOwner) {
    return (
      <Modal title="מחיקת הלקוח/ה" onClose={cancelDelete} footer={<Button variant="secondary" onClick={cancelDelete}>הבנתי</Button>}>
        <p style={{ font: '500 15px/1.5 var(--font-ui)', marginBottom: 8 }}>מחיקת לקוח/ה דורשת אישור של אלון קוניק.</p>
        <p className="muted" style={{ lineHeight: 1.55 }}>רק אלון, אחרי הזדהות והקלדת הסיסמה שלו, יכול למחוק לקוח/ה. אפשר לבקש ממנו למחוק את {pendingDelete.name}.</p>
      </Modal>
    )
  }

  return (
    <Modal
      title={`מחיקת ${KIND_LABEL[pendingDelete.kind]}`}
      onClose={cancelDelete}
      footer={
        <>
          <Button variant="danger" disabled={busy || (needsOwner && !pw)} onClick={run}>{busy ? 'מוחקת…' : 'כן, למחוק'}</Button>
          <Button variant="quiet" onClick={cancelDelete}>ביטול</Button>
        </>
      }
    >
      <p style={{ font: '500 15px/1.5 var(--font-ui)', marginBottom: 8 }}>למחוק את {pendingDelete.name}?</p>
      <p className="muted" style={{ lineHeight: 1.55 }}>{pendingDelete.warning}</p>
      {needsOwner && (
        <div style={{ marginTop: 14, position: 'relative' }}>
          <TextField label="לאישור, הקלידי את הסיסמה שלך" type={showPw ? 'text' : 'password'} autoComplete="current-password" dir="ltr" style={{ paddingInlineEnd: 48 }} value={pw} onChange={(e) => setPw(e.target.value)} error={pwError} />
          <button type="button" className="icon-btn" aria-label={showPw ? 'הסתרת הסיסמה' : 'הצגת הסיסמה'} title={showPw ? 'הסתרת הסיסמה' : 'הצגת הסיסמה'} aria-pressed={showPw} onClick={() => setShowPw((v) => !v)} style={{ position: 'absolute', insetInlineEnd: 6, bottom: pwError ? 28 : 4, width: 36, height: 36, display: 'grid', placeItems: 'center', background: 'transparent', border: 0, cursor: 'pointer', opacity: showPw ? 1 : 0.55 }}>
            <Icon name="eye" size={20} />
          </button>
        </div>
      )}
    </Modal>
  )
}

export function Toast() {
  const { toast } = useStore()
  return toast ? <div className="toast" role="status">{toast}</div> : null
}
