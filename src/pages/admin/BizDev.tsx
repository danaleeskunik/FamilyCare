import { Fragment, useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Button, Callout, Card, CardHead, Empty, Ltr } from '../../components/ui'
import { supabase } from '../../lib/supabase'
import { BIZ_SEEDS, CALL_BLOCKS, PRIORITY_LABEL, priorityOf, priorityScore, type Priority } from '../../data/bizSeeds'
import { OwnerChip, OwnerControl, OwnerFilterChips, nextOwner, ownerCounts, ownerOf, type Owner, type OwnerFilter } from '../../components/OwnerAssign'
import { useAuth } from '../../store/AuthStore'
import { dueState, ensureFollowUpTodos, waReminderHref } from '../../lib/followUp'
import { CloseToList, useSingleOpen } from '../../components/CompactCard'
import { HOME_SUB_TRADES, VENDOR_CATEGORIES, inferVendorCategory, vendorCategoryLabel, type VendorCategory } from '../../data/model'

type Status = 'new' | 'talked' | 'scheduled' | 'joined' | 'not_relevant'
/** "שלחנו הודעה" is a stage packed in notes (no DB column / constraint change needed). */
type EffStatus = Status | 'sent'
type Row = { id: string; name: string; phone: string | null; email?: string | null; status: Status; notes: string; created_at: string; updated_at: string; kind?: string; follow_up_on?: string | null; follow_up_at?: string | null; area?: string | null; audience?: string | null; next_step?: string | null; contact_date?: string | null; org_type?: string | null; roy?: boolean | null; owner?: string | null }

/** Timeline event on a card (lead_activity, migration 0057). */
type ActKind = 'email_sent' | 'reply_received' | 'we_replied' | 'scheduled' | 'call' | 'whatsapp' | 'note' | 'bounce'
type Activity = { id: string; lead_id: string; kind: ActKind; happened_at: string; title?: string | null; body?: string | null; to_email?: string | null; from_email?: string | null; scheduled_for?: string | null }
const ACT_LABEL: Record<ActKind, string> = {
  email_sent: 'נשלח מייל', reply_received: 'התקבלה תשובה', we_replied: 'ענינו',
  scheduled: 'נקבע להמשך', call: 'שיחה', whatsapp: 'WhatsApp', note: 'הערה', bounce: 'המייל חזר ולא נמסר',
}

const STATUSES: { value: EffStatus; label: string }[] = [
  { value: 'new', label: 'חדש' }, { value: 'sent', label: 'שלחנו הודעה' },
  { value: 'talked', label: 'דיברנו' }, { value: 'scheduled', label: 'קבענו פגישה' },
  { value: 'joined', label: 'ספק' }, { value: 'not_relevant', label: 'לא רלוונטי' },
]
const statusLabel = (st: EffStatus) => STATUSES.find((x) => x.value === st)?.label ?? st
/** Cockpit colours, same logic as leads: light green before we talked (new / message
 *  sent, waiting), dark green after a talk, red narrow row at the bottom. */
type Tone = 'before' | 'after' | 'irrelevant'
const toneOf = (st: EffStatus, due: boolean): Tone =>
  st === 'not_relevant' ? 'irrelevant'
  : (st === 'talked' || st === 'joined') && !due ? 'after'
  : 'before'
const ORG_TYPES = ['עורכי דין', 'ביטוח', 'בתי אבות / דיור מוגן', 'יועצי גיל שלישי', 'רופאים', 'משרדי משפחות / נאמנות', 'קהילה ומועדונים', 'מעסיקים וארגונים', 'מפנה', 'דיור מוגן', 'קאנטרי', 'עירייה', 'מעסיק', 'פמילי אופיס', 'קהילה', 'אחר']
/** Families (משפחות) — the cockpit's top navigation. Derived from the existing
 *  record (org_type / name / area / audience / notes); nothing is rewritten. */
const FAMILIES = ['עורכי דין', 'ביטוח', 'בתי אבות / דיור מוגן', 'יועצי גיל שלישי', 'רופאים', 'משרדי משפחות / נאמנות', 'קהילה ומועדונים', 'מעסיקים וארגונים', 'אחרים'] as const
type Family = (typeof FAMILIES)[number]
/** Discipline-cube values (org_type) belong to these families, so a new
 *  entity picked by discipline also lands under the right family filter. */
const DISC_FAMILY: Record<string, Family> = {
  'עו״ד': 'עורכי דין', 'עובד סוציאלי': 'יועצי גיל שלישי', 'גרונטולוג/ית': 'יועצי גיל שלישי',
  'יועץ/ת גיל שלישי': 'יועצי גיל שלישי', 'רופא/ה': 'רופאים',
  'Family Office': 'משרדי משפחות / נאמנות', 'ביטוח־פנסיה': 'ביטוח',
  'דיור מוגן': 'בתי אבות / דיור מוגן', 'קהילה ומועדונים': 'קהילה ומועדונים',
  'מעסיקים וארגונים': 'מעסיקים וארגונים',
}
function familyOf(r: Row, f: Fields): Family {
  if (DISC_FAMILY[f.org_type]) return DISC_FAMILY[f.org_type]
  if ((FAMILIES as readonly string[]).includes(f.org_type)) return f.org_type as Family
  if (f.org_type === 'דיור מוגן') return 'בתי אבות / דיור מוגן'
  if (f.org_type === 'פמילי אופיס') return 'משרדי משפחות / נאמנות'
  if (['קהילה', 'קאנטרי', 'עירייה'].includes(f.org_type)) return 'קהילה ומועדונים'
  if (f.org_type === 'מעסיק') return 'מעסיקים וארגונים'
  // Head (name/area) decides first: a consultant whose notes mention דיור מוגן
  // is still a consultant. Notes are only a fallback.
  const head = `${r.name} ${f.area}`.toLowerCase()
  const body = `${f.audience} ${r.notes ?? ''}`.toLowerCase()
  const pick = (t: string): Family | null =>
    /עו"ד|עורך דין|עורכת דין|משרד עורכי|דיני זקנה|נוטריון/.test(t) ? 'עורכי דין'
    : /ד"ר|רופא|גריאטר|פסיכוגריאטר|מרפא|אחות פרטית|הומדיקל/.test(t) ? 'רופאים'
    : /גרונטולוג|יועץ|ייעוץ|מיצוי זכויות|עו"ס|ניהול טיפול/.test(t) ? 'יועצי גיל שלישי'
    : /בית אבות|בתי אבות|דיור מוגן|בית דיור/.test(t) ? 'בתי אבות / דיור מוגן'
    : /פמילי אופיס|family office|נאמנות|trust|בנקאות פרטית|בנק פרטי|wealth|ניהול עושר/.test(t) ? 'משרדי משפחות / נאמנות'
    : /ביטוח|פנסי|תכנון פרישה|הפניקס/.test(t) ? 'ביטוח'
    : /מועדון|קאנטרי|קהיל|עירי|מתנ"ס|מרכז יום/.test(t) ? 'קהילה ומועדונים'
    : /מעסיק|רילוקיישן|relocation|משאבי אנוש/.test(t) ? 'מעסיקים וארגונים'
    : null
  return pick(head) ?? pick(body) ?? 'אחרים'
}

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
type ExtraKey = (typeof EXTRA)[number]['key'] | 'send_material' | 'stage' | 'vendor'
type Extras = Record<ExtraKey, string>
const emptyExtras = (): Extras => ({ contact_person: '', website: '', need: '', objection: '', result: '', send_material: '', stage: '', vendor: '' })

/** Labels that may appear as structured lines in notes (seeded / pre-migration rows). */
const NOTE_LABELS: Record<string, string> = {
  'אזור': 'area', 'קהל יעד': 'audience', 'סוג': 'org_type', 'צעד הבא': 'next_step',
  'תאריך שיחה': 'contact_date', 'עדיפות': '_priority',
  'איש קשר ותפקיד': 'contact_person', 'אתר': 'website',
  'מה הם צריכים / אפשרות שיתוף פעולה': 'need', 'התנגדות / חסם': 'objection',
  'לשלוח חומר': 'send_material', 'תוצאה': 'result', 'מייל': 'email', 'שלב': 'stage', 'הוכנס כספק': 'vendor',
}

type Fields = {
  name: string; phone: string; email: string; org_type: string; area: string
  contact_date: string; audience: string; notes: string; next_step: string
  follow_up_on: string; follow_up_at: string; status: EffStatus; extras: Extras; owner: Owner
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
  extras.stage = parsed.stage ?? ''
  extras.vendor = parsed.vendor ?? ''
  // Already-emailed partners read as "שלחנו הודעה" even before anyone sets the stage.
  if (!extras.stage && r.status === 'new' && /נשלח מייל|נשלחה הודעה|שלחנו הודעה/.test(r.notes ?? '')) extras.stage = 'sent'
  if (!extras.website) extras.website = rawNotes.match(/https?:\/\/[^\s]+/)?.[0] ?? ''
  const status: EffStatus = extras.stage === 'sent' && r.status === 'new' ? 'sent' : r.status
  // Waiting on an email reply: follow-up is one week after sending, unless a
  // manual follow-up date / next step was already set on the record.
  const sent = status === 'sent' && !bounced(r.notes ?? '') && !replied(r.notes ?? '') ? sentInfo(r.notes ?? '') : null
  const followUpEmail = sent ? addDays(sent.day, 7) : ''
  return {
    name: r.name, phone: r.phone ?? '',
    email: r.email ?? parsed.email ?? rawNotes.match(/[\w.+-]+@[\w-]+\.[\w.]+/)?.[0] ?? '',
    org_type: r.org_type ?? parsed.org_type ?? 'מפנה',
    area: r.area ?? parsed.area ?? '',
    contact_date: r.contact_date ?? parsed.contact_date ?? '',
    audience: r.audience ?? parsed.audience ?? '',
    notes, next_step: r.next_step || parsed.next_step || (followUpEmail ? 'לשלוח מייל נוסף' : ''),
    follow_up_on: r.follow_up_on || followUpEmail,
    follow_up_at: r.follow_up_at ? toLocalInput(new Date(r.follow_up_at))
      : (r.follow_up_on || followUpEmail) ? `${r.follow_up_on || followUpEmail}T09:00` : '',
    status, extras, owner: ownerOf(r),
  }
}

function packNotes(f: Fields, setupNeeded: boolean): string {
  const lines = [f.notes.trim(), MARKER]
  for (const x of EXTRA) if (f.extras[x.key].trim()) lines.push(`${x.label}: ${f.extras[x.key].trim()}`)
  if (f.extras.send_material) lines.push(`לשלוח חומר: ${f.extras.send_material}`)
  if (f.extras.stage === 'sent') lines.push('שלב: sent')
  if (f.extras.vendor) lines.push(`הוכנס כספק: ${f.extras.vendor}`)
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
/** Alon: dates always weekday + date, never raw ISO in the card meta. */
const fmtDate = (iso: string) => {
  const d = new Date(`${iso}T12:00:00`)
  return Number.isNaN(d.getTime()) ? iso
    : `${d.toLocaleDateString('he-IL', { weekday: 'long' })} ${d.toLocaleDateString('he-IL', { day: '2-digit', month: '2-digit', year: 'numeric' })}`
}
/** Any stored date shape -> weekday + date (+ time when stored). Never invents. */
const fmtAnyDate = (v: string) => {
  const iso = v.match(/(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}:\d{2}))?/)
  const dmy = v.match(/(\d{1,2})[./](\d{1,2})[./](\d{4})/)
  const isoDay = iso ? `${iso[1]}-${iso[2]}-${iso[3]}` : dmy ? `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}` : ''
  return isoDay ? fmtDate(isoDay) + (iso?.[4] ? `, שעה ${iso[4]}` : '') : v
}
/** Sent-email date parsed from the record itself; never invented. */
function sentInfo(raw: string): { day: string; time: string } | null {
  const m = raw.match(/(?:נשלח מייל|נשלחה הודעה|שלחנו הודעה|שלחנו מייל|נשלח)[^\n]{0,40}?(\d{4}-\d{2}-\d{2}(?:[T ](\d{2}:\d{2}))?|\d{1,2}[./]\d{1,2}[./]\d{4})/)
  if (!m) return null
  const iso = m[1].match(/(\d{4})-(\d{2})-(\d{2})/)
  const dmy = m[1].match(/(\d{1,2})[./](\d{1,2})[./](\d{4})/)
  const day = iso ? `${iso[1]}-${iso[2]}-${iso[3]}` : dmy ? `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}` : ''
  return day ? { day, time: m[2] ?? '' } : null
}
const addDays = (isoDay: string, n: number) => {
  const d = new Date(`${isoDay}T12:00:00`)
  d.setDate(d.getDate() + n)
  return d.toISOString().slice(0, 10)
}
/** Date -> value for <input type="datetime-local"> in local (Israel) time. */
const toLocalInput = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
/** Weekday + date + time, Alon's format. Input: datetime-local value or ISO. */
const fmtWhen = (v: string) => {
  const d = new Date(v)
  if (Number.isNaN(d.getTime())) return v
  return `${d.toLocaleDateString('he-IL', { weekday: 'long' })} ${d.toLocaleDateString('he-IL', { day: '2-digit', month: '2-digit', year: 'numeric' })}, שעה ${d.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit', hour12: false })}`
}
/** Traffic light of the follow-up task (Alon 29.12.2026):
 *  overdue = red, today = orange, future = light green, no date = grey. */
type Traffic = 'overdue' | 'today' | 'future' | 'none'
const trafficOf = (f: Fields): Traffic => {
  if (f.status === 'not_relevant' || f.status === 'joined') return 'none'
  const day = (f.follow_up_at || f.follow_up_on).slice(0, 10)
  if (!day) return 'none'
  const t = today()
  return day < t ? 'overdue' : day === t ? 'today' : 'future'
}
const TRAFFIC_RANK: Record<Traffic, number> = { overdue: 0, today: 1, future: 2, none: 3 }
const TRAFFIC_HEAD: Record<Traffic, string> = { overdue: 'באיחור', today: 'היום', future: 'קרוב', none: 'בלי תאריך המשך' }
const bounced = (raw: string) => /חזר|לא נמסר|bounce|domain not found/i.test(raw)
const replied = (raw: string) => /ענתה|ענה|השיב|השיבה|התקבלה תשובה/.test(raw)
/** מה נעשה עד כה — one line on the collapsed card, only from the record itself. */
function historyOf(r: Row, f: Fields): string {
  const raw = `${r.notes ?? ''} ${f.next_step} ${f.extras.result}`
  const parts: string[] = []
  const sent = sentInfo(raw)
  const waiting = f.status === 'sent' && !bounced(raw) && !replied(raw)
  if (bounced(raw)) parts.push('המייל חזר ולא נמסר')
  else if (sent) parts.push(`שלחנו מייל ב${fmtDate(sent.day)}${sent.time ? `, שעה ${sent.time}` : ''}`)
  else if (f.status === 'sent') parts.push('שלחנו מייל')
  if (f.status === 'talked') parts.push(f.contact_date ? `דיברנו · ${fmtAnyDate(f.contact_date)}` : 'דיברנו')
  else if (f.status === 'joined') parts.push('ספק')
  else if (f.status === 'scheduled') parts.push(f.contact_date ? `קבענו פגישה · ${fmtAnyDate(f.contact_date)}` : 'קבענו פגישה')
  else if (waiting) {
    parts.push('ממתינים לתשובה')
    const next = sent ? addDays(sent.day, 7) : ''
    if (next) parts.push(`מייל נוסף ב${fmtDate(next)}${next < today() ? ' · הגיע הזמן' : ''}`)
  }
  else if (f.status === 'sent' && replied(raw)) parts.push('התקבלה תשובה')
  else if (f.status === 'not_relevant') parts.push('לא רלוונטי')
  else if (parts.length === 0) parts.push('עדיין לא יצרנו קשר')
  if (f.extras.result.trim() && f.status !== 'not_relevant') parts.push(`תוצאה: ${f.extras.result.trim()}`)
  return parts.join(' · ')
}
const grid: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(190px,1fr))', gap: 10 }

export default function BizDev() {
  const { isRoy } = useAuth()
  const [rows, setRows] = useState<Row[]>([])
  const [loading, setLoading] = useState(true)
  const [setupNeeded, setSetupNeeded] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [prio, setPrio] = useState<'all' | Priority>('all')
  const [callView, setCallView] = useState(false)
  const [filter, setFilter] = useState<'all' | EffStatus>('all')
  const [showAddForm, setShowAddForm] = useState(false)
  const [showMore, setShowMore] = useState(false)
  const [family, setFamily] = useState<'all' | Family>('all')
  const [ownerFilter, setOwnerFilter] = useState<OwnerFilter>('all')
  const [royMissing, setRoyMissing] = useState(false)
  const [ownerMissing, setOwnerMissing] = useState(false)
  const [activity, setActivity] = useState<Record<string, Activity[]>>({})
  const [activityMissing, setActivityMissing] = useState(false)
  const [followAtMissing, setFollowAtMissing] = useState(false)
  const [params] = useSearchParams()
  const { openId, setOpenId, toggle: toggleOpen, close: closeOpen } = useSingleOpen(params.get('lead'))
  useEffect(() => { const id = params.get('lead'); if (id) setOpenId(id) }, [params, setOpenId])
  const [saving, setSaving] = useState(false)
  const blank = (): Fields => ({ name: '', phone: '', email: '', org_type: 'מפנה', area: '', contact_date: today(), audience: '', notes: '', next_step: '', follow_up_on: '', follow_up_at: '', status: 'new', extras: emptyExtras(), owner: 'alon' })
  const [form, setForm] = useState<Fields>(blank)

  const load = useCallback(async () => {
    const { data, error: e } = await supabase.from('leads').select('*').eq('kind', 'partner').order('created_at', { ascending: false })
    if (e) setError('לא הצלחנו לטעון. אפשר לרענן ולנסות שוב.')
    else {
      const list = (data ?? []) as Row[]
      setRows(list)
      if (list.length > 0 && !('area' in list[0])) setSetupNeeded(true)
      if (list.length > 0 && !('roy' in list[0])) setRoyMissing(true)
      if (list.length > 0 && !('owner' in list[0])) setOwnerMissing(true)
      if (list.length > 0 && !('follow_up_at' in list[0])) setFollowAtMissing(true)
      if (list.length === 0) {
        const probe = await supabase.from('leads').select('area').limit(1)
        if (probe.error) setSetupNeeded(true)
        const royProbe = await supabase.from('leads').select('roy').limit(1)
        if (royProbe.error) setRoyMissing(true)
        const ownerProbe = await supabase.from('leads').select('owner').limit(1)
        if (ownerProbe.error) setOwnerMissing(true)
        const followProbe = await supabase.from('leads').select('follow_up_at').limit(1)
        if (followProbe.error) setFollowAtMissing(true)
      }
    }
    // Timeline (0057). Before the migration runs this errors gently: cards keep
    // working from the record text, only the full timeline waits.
    const act = await supabase.from('lead_activity').select('*').order('happened_at', { ascending: true })
    if (act.error) setActivityMissing(true)
    else {
      const map: Record<string, Activity[]> = {}
      for (const a of (act.data ?? []) as Activity[]) (map[a.lead_id] ??= []).push(a)
      setActivity(map)
    }
    setLoading(false)
  }, [])
  useEffect(() => { void load() }, [load])

  const payloadOf = (f: Fields) => {
    const packed: Fields = { ...f, extras: { ...f.extras, stage: f.status === 'sent' ? 'sent' : '' } }
    const base = {
      name: f.name.trim(), phone: f.phone.trim() || null, email: f.email.trim() || null,
      status: (f.status === 'sent' ? 'new' : f.status) as Status, kind: 'partner',
      follow_up_on: (f.follow_up_at || f.follow_up_on).slice(0, 10) || null,
      ...(followAtMissing ? {} : { follow_up_at: f.follow_up_at ? new Date(f.follow_up_at).toISOString() : null }),
      notes: packNotes(packed, setupNeeded), ...(ownerMissing ? {} : { owner: f.owner }), ...(royMissing ? {} : { roy: f.owner !== 'alon' }),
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
    setForm(blank()); setShowAddForm(false)
  }

  const saveCard = useCallback(async (id: string, f: Fields): Promise<boolean> => {
    const payload = payloadOf(f)
    const { data, error: e } = await supabase.from('leads').update(payload).eq('id', id).select('*').single()
    if (e || !data) { setError('לא הצלחנו לשמור את העריכה. אפשר לנסות שוב.'); return false }
    setRows((cur) => cur.map((r) => (r.id === id ? data as Row : r)))
    return true
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setupNeeded, royMissing, ownerMissing, followAtMissing])

  const remove = async (id: string) => {
    const prev = rows
    setRows((cur) => cur.filter((r) => r.id !== id))
    const { error: e } = await supabase.from('leads').delete().eq('id', id)
    if (e) { setRows(prev); setError('לא הצלחנו למחוק.') }
  }

  const setOwner = async (id: string, owner: Owner) => {
    if (ownerMissing && royMissing) { setError('שיוך מטפל יעבוד אחרי עדכון מערכת קצר.'); return }
    const prev = rows
    setRows((cur) => cur.map((r) => (r.id === id ? { ...r, owner, roy: owner !== 'alon' } : r)))
    const payload = { ...(ownerMissing ? {} : { owner }), ...(royMissing ? {} : { roy: owner !== 'alon' }) }
    const { error: e } = await supabase.from('leads').update(payload).eq('id', id)
    if (e) { setRows(prev); setError('לא הצלחנו לשייך מטפל. אפשר לנסות שוב.') }
  }

  const addActivity = useCallback(async (leadId: string, a: Omit<Activity, 'id' | 'lead_id'>): Promise<boolean> => {
    if (activityMissing) { setError('ציר הזמן יופעל אחרי עדכון מערכת קצר.'); return false }
    const { data, error: e } = await supabase.from('lead_activity').insert({ lead_id: leadId, ...a }).select('*').single()
    if (e || !data) { setError('לא הצלחנו לרשום את האירוע. אפשר לנסות שוב.'); return false }
    setActivity((cur) => ({ ...cur, [leadId]: [...(cur[leadId] ?? []), data as Activity].sort((x, y) => x.happened_at.localeCompare(y.happened_at)) }))
    return true
  }, [activityMissing])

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

  const followOf = (r: Row) => fieldsOf(r).follow_up_on
  const dueRows = rows.filter((r) => r.status !== 'joined' && r.status !== 'not_relevant' && followOf(r))
  useEffect(() => {
    void ensureFollowUpTodos('פיתוח עסקי', '/admin/bizdev', dueRows.map((r) => { const f = fieldsOf(r); return { id: r.id, name: r.name, phone: r.phone, followUpOn: f.follow_up_on, nextStep: f.next_step } }), rows.filter((r) => r.status === 'joined' || r.status === 'not_relevant').map((r) => ({ id: r.id, name: r.name })))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dueRows.map((r) => `${r.id}${followOf(r)}`).join(','), rows.map((r) => `${r.id}${r.status}`).join(',')])
  const effOf = (r: Row): EffStatus => fieldsOf(r).status
  const counts = useMemo(() => {
    const c: Record<string, number> = { all: rows.length }
    for (const r of rows) { const e = effOf(r); c[e] = (c[e] ?? 0) + 1 }
    return c
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows])
  const toneRank = (r: Row) => { const t = toneOf(effOf(r), !!dueState(followOf(r), r.status)); return t === 'before' ? 0 : t === 'after' ? 1 : 2 }
  const famOf = (r: Row): Family => familyOf(r, fieldsOf(r))
  const base = rows.filter((r) => r.id === openId || r.id === params.get('lead') || ((ownerFilter === 'all' || ownerOf(r) === ownerFilter) && (filter === 'all' || effOf(r) === filter) && (prio === 'all' || priorityOf(r) === prio) && (!q.trim() || `${r.name} ${r.phone ?? ''} ${r.email ?? ''} ${r.area ?? ''} ${r.audience ?? ''} ${r.notes} ${r.next_step ?? ''} ${r.org_type ?? ''} ${famOf(r)}`.toLowerCase().includes(q.trim().toLowerCase()))))
  const famCounts = useMemo(() => { const c: Record<string, number> = {}; for (const r of base) { const fm = famOf(r); c[fm] = (c[fm] ?? 0) + 1 } return c
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, filter, prio, q, ownerFilter])
  const trafficRankOf = (r: Row) => effOf(r) === 'joined' ? 4 : effOf(r) === 'not_relevant' ? 5 : TRAFFIC_RANK[trafficOf(fieldsOf(r))]
  const followKey = (r: Row) => { const f = fieldsOf(r); return f.follow_up_at || (f.follow_up_on ? `${f.follow_up_on}T09:00` : '9999') }
  // Sorted by follow-up date like משימות לטיפול: overdue -> today -> soon -> no date; not relevant last.
  const ownerRankOf = (r: Row) => (isRoy && ownerOf(r) !== 'alon' ? 0 : 1)
  const shown = base.filter((r) => openId ? r.id === openId : (family === 'all' || famOf(r) === family)).sort((a, b) =>
    ownerRankOf(a) - ownerRankOf(b)
    || trafficRankOf(a) - trafficRankOf(b)
    || followKey(a).localeCompare(followKey(b))
    || toneRank(a) - toneRank(b)
    || priorityScore(b) - priorityScore(a))
  return (
    <>
      {!openId && <div className="leads-head">
        <div className="leads-title-row">
          <h2>פיתוח עסקי</h2>
          <button type="button" className="lead-new-cube" aria-expanded={showAddForm} onClick={() => setShowAddForm(!showAddForm)}>
            <span aria-hidden="true">＋</span> גורם חדש
          </button>
        </div>
        <div className="lead-legend" aria-label="מה אומרים הצבעים">
          <span className="lead-legend-label">מה אומרים הצבעים</span>
          <span className="lead-legend-item"><span className="lead-legend-dot before" />ירוק בהיר · לפני שיחה / ליצור קשר</span>
          <span className="lead-legend-item"><span className="lead-legend-dot after" />ירוק כהה · אחרי שיחה / הסתיים – מתאים, למטה</span>
          <span className="lead-legend-item"><span className="lead-legend-dot irrelevant" />אדום · הסתיים – לא מתאים, למטה</span>
          <span className="lead-legend-item">רמזור המשך טיפול: <span className="biz-traffic-dot overdue" />באיחור <span className="biz-traffic-dot today" />היום <span className="biz-traffic-dot future" />קרוב <span className="biz-traffic-dot none" />בלי תאריך</span>
          <span className="biz-more-inline">
            {seedMsg && <span className="card-meta" role="status">{seedMsg}</span>}
            <button type="button" className="lead-expand" aria-expanded={showMore} onClick={() => setShowMore(!showMore)}>עוד אפשרויות {showMore ? '▴' : '▾'}</button>
          </span>
        </div>
        <div className="lead-bar">
          <input className="search" placeholder="חיפוש גורם: שם, טלפון, אזור או תוכן" aria-label="חיפוש פיתוח עסקי" value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="lead-chips" role="group" aria-label="סטטוס הגורמים">
            <button type="button" className={`chip ${filter === 'all' ? 'active' : ''}`} aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>הכול {counts.all}</button>
            {STATUSES.map((x) => (
              <button key={x.value} type="button" className={`chip ${filter === x.value ? 'active' : ''}`} aria-pressed={filter === x.value} onClick={() => setFilter(x.value)}>{x.label} {counts[x.value] ?? 0}</button>
            ))}
          </div>
        </div>
        <div className="biz-families" role="group" aria-label="משפחות פיתוח עסקי">
          <button type="button" className={`biz-family-chip ${family === 'all' ? 'active' : ''}`} aria-pressed={family === 'all'} onClick={() => { setFamily('all'); setOpenId(null) }}>הכול <b>{base.length}</b></button>
          {FAMILIES.filter((fm) => (famCounts[fm] ?? 0) > 0).map((fm) => (
            <button key={fm} type="button" className={`biz-family-chip ${family === fm ? 'active' : ''}`} aria-pressed={family === fm} onClick={() => { setFamily(fm); setOpenId(null) }}>{fm} <b>{famCounts[fm]}</b></button>
          ))}
        </div>
        <div className="biz-families">
          <OwnerFilterChips chipClass="biz-family-chip" value={ownerFilter} counts={ownerCounts(rows, ownerOf)}
            onChange={(v) => { setOwnerFilter(v); setOpenId(null) }} />
        </div>
        {showMore && (
          <div className="lead-bar">
            <select className="input" aria-label="סינון לפי עדיפות" value={prio} onChange={(e) => setPrio(e.target.value as 'all' | Priority)} style={{ maxWidth: 180 }}>
              <option value="all">כל העדיפויות</option><option value="high">עדיפות גבוהה</option><option value="medium">עדיפות בינונית</option><option value="low">עדיפות נמוכה</option>
            </select>
            <Button variant={callView ? 'primary' : 'secondary'} onClick={() => setCallView((v) => !v)}>סדר שיחות</Button>
            <Button variant="secondary" icon="plus" disabled={seeding} onClick={() => void seedAll()}>{seeding ? 'טוען…' : `טעינת רשימות קיימות (${BIZ_SEEDS.length})`}</Button>
          </div>
        )}
      </div>}
      {setupNeeded && (
        <Callout tone="warning" title="הערה">
          <p>חלק מהשדות יישמרו בהערות עד לעדכון מערכת קצר. אפשר לערוך הכול כרגיל.</p>
        </Callout>
      )}
      {error && <Callout tone="warning" title="משהו לא הצליח">{error}</Callout>}
      {!openId && showAddForm && (
      <Card flush>
        <CardHead title="גורם חדש"><span className="card-meta">שיחה או פגישה עם גורם רלוונטי. ממלאים מה שיש, לא חייבים הכול.</span></CardHead>
        <form onSubmit={add} style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: '14px 18px' }}>
          <FieldGrid f={form} onChange={setForm} isNew />
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}><DateStage f={form} onChange={setForm} /></div>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <Button type="submit" icon="plus" disabled={saving || !form.name.trim()}>שמירת גורם חדש</Button>
            <Button type="button" variant="secondary" onClick={() => setShowAddForm(false)}>סגירה בלי שמירה</Button>
          </div>
        </form>
      </Card>
      )}

      {!openId && callView && (
        <Card flush>
          <CardHead title="סדר שיחות"><span className="card-meta">30 ראשונים לפי סיכוי. דני שטיינמץ כבר נפגש, לא בתור השיחות.</span></CardHead>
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
        : shown.length === 0 ? <Empty text="אין גורמים שמתאימים לחיפוש או לסינון. גורם חדש מוסיפים בכפתור למעלה." />
        : (
          <div className="lead-list lead-list-compact">
            {shown.map((r, i) => {
              const fm = famOf(r)
              const rank = trafficRankOf(r)
              const prev = i > 0 ? trafficRankOf(shown[i - 1]) : null
              const head = rank === 4 ? 'הסתיים – מתאים' : rank === 5 ? 'הסתיים – לא מתאים' : TRAFFIC_HEAD[trafficOf(fieldsOf(r))]
              return (
                <Fragment key={r.id}>
                  {!openId && rank !== prev && <h3 className={`biz-family-head biz-traffic-head ${rank === 4 ? 'joined' : rank === 5 ? 'irrelevant' : trafficOf(fieldsOf(r))}`}>{head} <span>{shown.filter((x) => trafficRankOf(x) === rank).length}</span></h3>}
                  <BizCard row={r} family={fm} acts={activity[r.id] ?? []} activityMissing={activityMissing} open={openId === r.id} onToggle={() => toggleOpen(r.id)} onClose={closeOpen} onSave={saveCard} onDelete={remove} onSetOwner={setOwner} onAddActivity={addActivity} />
                </Fragment>
              )
            })}
          </div>
        )}
    </>
  )
}

/** All call fields, shared by the add form and each card's edit section. */
function FieldGrid({ f, onChange, onBlurSave, isNew }: {
  f: Fields; onChange: (f: Fields) => void; onBlurSave?: () => void; isNew?: boolean
}) {
  const set = (k: keyof Fields) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => onChange({ ...f, [k]: e.target.value })
  const setExtra = (k: ExtraKey) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => onChange({ ...f, extras: { ...f.extras, [k]: e.target.value } })
  const blur = () => onBlurSave?.()
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }} onBlur={blur}>
      <OwnerControl owner={f.owner} name={f.name || 'הגורם'} onChange={(owner) => onChange({ ...f, owner })} />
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
        {!isNew && <label className="card-meta">סוג גורם
          <select className="input" aria-label="סוג גורם" value={f.org_type} onChange={set('org_type')}>{[...ORG_TYPES, ...(ORG_TYPES.includes(f.org_type) ? [] : [f.org_type])].map((t) => <option key={t}>{t}</option>)}</select></label>}
        <label className="card-meta">אזור
          <input className="input" placeholder="אזור / עיר" aria-label="אזור" value={f.area} onChange={set('area')} /></label>
        <label className="card-meta">מי קהל היעד שלו
          <input className="input" placeholder="מי קהל היעד שלו" aria-label="קהל יעד" value={f.audience} onChange={set('audience')} /></label>
        <label className="card-meta">תאריך שיחה
          <input className="input" type="date" dir="ltr" aria-label="תאריך שיחה" value={f.contact_date} onChange={set('contact_date')} /></label>
      </div>
      {isNew && <DisciplinePicker value={f.org_type} onChange={(v) => onChange({ ...f, org_type: v })} />}
      <label className="card-meta">תוכן השיחה / תיאור — מלל חופשי, בלי הגבלת מקום
        <textarea className="lead-free" rows={4} placeholder="מה דובר, מה חשוב לזכור על הגורם" aria-label="תוכן השיחה" value={f.notes} onChange={set('notes')} /></label>
    </div>
  )
}

/** Bottom bar (Alon 31.12.2026 mockup): date + stage as one joined unit,
 *  one heading above, overdue as a small tag instead of a red box. */
function DateStage({ f, onChange }: { f: Fields; onChange: (f: Fields) => void }) {
  const stages = STATUSES.filter((x) => x.value !== 'joined' && x.value !== 'not_relevant')
  const opts = stages.some((x) => x.value === f.status) ? stages : [...stages, { value: f.status, label: statusLabel(f.status) }]
  const traffic = trafficOf(f)
  return (
    <div className="biz-bb-group">
      <span className="biz-bb-label">המשך טיפול — תאריך ושלב</span>
      <span className="biz-date-stage">
        <input className="biz-follow-input" type="datetime-local" dir="ltr" aria-label="תאריך ושעה להמשך טיפול" value={f.follow_up_at}
          onChange={(e) => onChange({ ...f, follow_up_at: e.target.value, follow_up_on: e.target.value.slice(0, 10) })} />
        {traffic === 'overdue' && <span className="biz-overdue-tag">באיחור</span>}
        {traffic === 'today' && <span className="biz-today-tag">היום</span>}
        <select className="biz-stage-select" aria-label="בחירת שלב" value={f.status} onChange={(e) => onChange({ ...f, status: e.target.value as EffStatus })}>
          {opts.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
        </select>
      </span>
    </div>
  )
}

/** Discipline cube (Alon 31.12.2026 approved mockup): small cube immediately
 *  left of the entity name on every bizdev card, showing which discipline
 *  they come from. Value lives in the existing org_type field; empty /
 *  מפנה / אחר shows לא ידוע (never guessed from the name). Click to edit:
 *  pick a discipline or free text, saves at once. */
const DISCIPLINES = ['עו״ד', 'עובד סוציאלי', 'גרונטולוג/ית', 'יועץ/ת גיל שלישי', 'רופא/ה', 'Family Office', 'ביטוח־פנסיה', 'דיור מוגן', 'קהילה ומועדונים', 'מעסיקים וארגונים', 'לא ידוע']
const DISC_FROM_ORG: Record<string, string> = {
  'עורכי דין': 'עו״ד', 'רופאים': 'רופא/ה', 'יועצי גיל שלישי': 'יועץ/ת גיל שלישי',
  'משרדי משפחות / נאמנות': 'Family Office', 'פמילי אופיס': 'Family Office',
  'ביטוח': 'ביטוח־פנסיה', 'בתי אבות / דיור מוגן': 'דיור מוגן', 'דיור מוגן': 'דיור מוגן',
  'קהילה ומועדונים': 'קהילה ומועדונים', 'קהילה': 'קהילה ומועדונים', 'קאנטרי': 'קהילה ומועדונים',
  'עו״ס': 'עובד סוציאלי', 'עו"ס': 'עובד סוציאלי', 'עובדים סוציאליים': 'עובד סוציאלי',
  'עובדת סוציאלית': 'עובד סוציאלי', 'עו״ס וגרונטולוגים': 'עובד סוציאלי', 'עו"ס וגרונטולוגים': 'עובד סוציאלי',
  'עירייה': 'קהילה ומועדונים', 'מעסיקים וארגונים': 'מעסיקים וארגונים', 'מעסיק': 'מעסיקים וארגונים',
}
const disciplineOf = (org: string) => {
  const t = (org || '').trim()
  if (!t || t === 'מפנה' || t === 'אחר' || t === 'אחרים') return 'לא ידוע'
  return DISC_FROM_ORG[t] ?? t
}
const DISC_CLASS: Record<string, string> = {
  'עו״ד': 'disc-law', 'עובד סוציאלי': 'disc-social', 'עו״ס': 'disc-social', 'גרונטולוג/ית': 'disc-social',
  'יועץ/ת גיל שלישי': 'disc-advice', 'רופא/ה': 'disc-health', 'Family Office': 'disc-fo',
  'ביטוח־פנסיה': 'disc-ins', 'דיור מוגן': 'disc-home', 'קהילה ומועדונים': 'disc-community',
  'מעסיקים וארגונים': 'disc-org', 'לא ידוע': 'disc-unknown',
}
/** New-entity discipline picker (Alon 31.12.2026 approved mockup): one-tap
 *  chips in the "גורם חדש" form + free text. Default is לא ידוע (stored as
 *  מפנה, like the cube) and never blocks saving. */
function DisciplinePicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const cur = disciplineOf(value)
  const [free, setFree] = useState(() => (DISCIPLINES.includes(cur) ? '' : cur))
  return (
    <div className="disc-picker" role="group" aria-label="מאיזו דיסציפלינה">
      <div className="disc-picker-title">מאיזו דיסציפלינה? <span>← חדש</span></div>
      <div className="disc-picker-chips">
        {DISCIPLINES.map((d) => (
          <button key={d} type="button" className={`disc-chip${cur === d ? ' selected' : ''}`} aria-pressed={cur === d}
            onClick={() => { setFree(''); onChange(d === 'לא ידוע' ? 'מפנה' : d) }}>{d}</button>
        ))}
      </div>
      <input className="input disc-picker-free" aria-label="דיסציפלינה אחרת, מלל חופשי" placeholder="אחר — מלל חופשי…"
        value={free} onChange={(e) => { setFree(e.target.value); onChange(e.target.value.trim() || 'מפנה') }} />
      <p className="disc-picker-note">לא נבחר? נשמר ״לא ידוע״ — לא חוסם שמירה.</p>
    </div>
  )
}

function DisciplineCube({ org, name, onPick }: { org: string; name: string; onPick: (v: string) => void }) {
  const cur = disciplineOf(org)
  const [editing, setEditing] = useState(false)
  const [pick, setPick] = useState(cur)
  const [free, setFree] = useState('')
  const openEdit = () => { setPick(DISCIPLINES.includes(cur) ? cur : 'אחר'); setFree(DISCIPLINES.includes(cur) ? '' : cur); setEditing(true) }
  const commit = () => {
    const v = pick === 'אחר' ? free.trim() : pick
    setEditing(false)
    if (v && v !== cur) onPick(v === 'לא ידוע' ? 'מפנה' : v)
  }
  if (!editing) return (
    <button type="button" className={`disc-cube ${DISC_CLASS[cur] ?? 'disc-custom'}`} title="תחום / דיסציפלינה — לחיצה לעריכה"
      aria-label={`תחום של ${name}: ${cur}. לחיצה לעריכה`} onClick={openEdit}>{cur} <span aria-hidden>▾</span></button>
  )
  return (
    <span className="disc-edit">
      <select className="disc-select" aria-label={`תחום של ${name}`} value={pick} onChange={(e) => setPick(e.target.value)} autoFocus>
        {DISCIPLINES.map((d) => <option key={d} value={d}>{d}</option>)}
        <option value="אחר">אחר (מלל חופשי)</option>
      </select>
      {pick === 'אחר' && <input className="disc-free" aria-label="תחום אחר" placeholder="תחום אחר" value={free} onChange={(e) => setFree(e.target.value)} />}
      <button type="button" className="disc-save" onClick={commit}>שמור</button>
      <button type="button" className="disc-cancel" onClick={() => setEditing(false)}>ביטול</button>
    </span>
  )
}

function BizCard({ row, family, acts, activityMissing, open, onToggle, onClose, onSave, onDelete, onSetOwner, onAddActivity }: {
  row: Row; family: Family; acts: Activity[]; activityMissing: boolean; open: boolean; onToggle: () => void; onClose: () => void
  onSave: (id: string, f: Fields) => Promise<boolean>; onDelete: (id: string) => void; onSetOwner: (id: string, owner: Owner) => void
  onAddActivity: (leadId: string, a: Omit<Activity, 'id' | 'lead_id'>) => Promise<boolean>
}) {
  const [f, setF] = useState<Fields>(() => fieldsOf(row))
  useEffect(() => { const o = ownerOf(row); setF((cur) => (cur.owner === o ? cur : { ...cur, owner: o })) }, [row.owner, row.roy])
  const expanded = open
  const [confirming, setConfirming] = useState(false)
  const [state, setState] = useState<'idle' | 'saving' | 'saved'>('idle')
  const wa = waNumber(f.phone || null)

  const save = async (next: Fields = f) => {
    if (!next.name.trim()) return
    setState('saving')
    setState(await onSave(row.id, next) ? 'saved' : 'idle')
  }

  const due = dueState(f.follow_up_on, f.status === 'sent' ? 'new' : f.status)
  const tone = toneOf(f.status, !!due)
  const traffic = trafficOf(f)
  const reason = f.extras.result || f.extras.objection
  const history = historyOf(row, f)
  if ((f.status === 'not_relevant' || f.status === 'joined') && !expanded) {
    const ok = f.status === 'joined'
    return (
      <article id={`lead-${row.id}`} className={`lead lead-card ${ok ? 'tone-after biz-joined-row' : 'tone-irrelevant'} lead-irrelevant-row`}>
        <span className={`lead-badge ${f.status}`}>{ok ? 'ספק' : 'לא רלוונטי'}</span>
        <strong className="lead-irrelevant-name">{f.name}</strong>
        <DisciplineCube org={f.org_type} name={f.name} onPick={(v) => { const next = { ...f, org_type: v }; setF(next); void save(next) }} />
        <span className="lead-irrelevant-reason">{ok && f.extras.vendor ? `הוכנס כספק ✓ · ${f.extras.vendor}` : history}{reason.trim() && !ok ? ` · ${reason.trim()}` : ''}</span>
        {f.phone && <a className="lead-irrelevant-phone" href={`tel:${f.phone.replace(/[^\d+]/g, '')}`}><Ltr>{f.phone}</Ltr></a>}
        <span className="lead-irrelevant-actions">
          <OwnerChip owner={f.owner} name={f.name} onCycle={() => { const o = nextOwner(f.owner); setF({ ...f, owner: o }); onSetOwner(row.id, o) }} />
          <button type="button" className="lead-expand entity-toggle" aria-expanded={expanded} onClick={onToggle}>הרחבה</button>
        </span>
      </article>
    )
  }
  return (
    <article id={`lead-${row.id}`} className={`lead lead-card compact-card biz-compact ${f.status} tone-${tone}`}>
      <div className="lead-card-head biz-card-head">
        <strong className="lead-name">{f.name}</strong>
        <DisciplineCube org={f.org_type} name={f.name} onPick={(v) => { const next = { ...f, org_type: v }; setF(next); void save(next) }} />
        <OwnerChip owner={f.owner} name={f.name} onCycle={() => { const o = nextOwner(f.owner); setF({ ...f, owner: o }); onSetOwner(row.id, o) }} />
        <span className={`stage-unit u-${traffic==='overdue'?'red':traffic==='today'?'orange':traffic==='future'?'green':'gray'}`} dir="rtl">
          <span>{f.follow_up_at || f.follow_up_on ? fmtWhen(f.follow_up_at || `${f.follow_up_on}T09:00`) : 'בלי תאריך'}{traffic === 'overdue' ? ' · באיחור' : traffic === 'today' ? ' · היום' : ''}</span><span>|</span><strong>{statusLabel(f.status)}</strong><span className="stage-dot"/>
        </span>
      </div>
      <div className="lead-card-row">
        <button type="button" className={`lead-expand entity-toggle${open ? ' is-open' : ''}`} aria-expanded={open} onClick={onToggle}>{open ? 'סגור' : 'הרחבה'}</button>
        <span className="lead-pills">
          {f.phone && <a className="lead-pill" href={`tel:${f.phone.replace(/[^\d+]/g, '')}`}><Ltr>{f.phone}</Ltr></a>}
          {wa && <a className="lead-pill wa" href={`https://wa.me/${wa}`} target="_blank" rel="noreferrer">WhatsApp</a>}
          {f.email && <a className="lead-pill" href={`mailto:${f.email}`}><Ltr>{f.email}</Ltr></a>}
          {open && f.extras.website && <a className="lead-pill" href={f.extras.website.startsWith('http') ? f.extras.website : `https://${f.extras.website}`} target="_blank" rel="noreferrer">אתר</a>}
        </span>
      </div>
      {open && (
        <>
          <div className="biz-background"><b>רקע:</b> {[f.notes, f.area && `אזור עבודה: ${f.area}`, family].filter(Boolean).join(' · ') || '—'}</div>
          <section className="lead-process"><h3>תהליך פיתוח עסקי</h3>
            <div className="lead-stepper">{(['new','sent','scheduled'] as EffStatus[]).map((st,i)=>{const order:EffStatus[]=['new','sent','talked','scheduled','joined'];const cur=order.indexOf(f.status);const idx=order.indexOf(st);return <button key={st} type="button" className={`lead-step ${idx<cur?'done':f.status===st?'current':''}`} onClick={()=>{const next={...f,status:st};setF(next);void save(next)}}><span className="lead-step-circle">{idx<cur?'✓':i+1}</span><span>{statusLabel(st)}</span>{f.status===st&&<small>{f.follow_up_at||f.follow_up_on?fmtWhen(f.follow_up_at||`${f.follow_up_on}T09:00`):'בלי תאריך'}</small>}</button>})}
            <span className={`lead-step ${f.status==='joined'?'current':''}`}><span className="lead-step-circle">★</span><span>ספק</span></span>
            <span className={`lead-step ${f.status==='not_relevant'?'current':''}`}><span className="lead-step-circle">✕</span><span>לא רלוונטי</span></span></div>
            <p className="card-meta">חדש ← שלחנו הודעה ← קבענו פגישה (עם תאריך) ← ספק או לא רלוונטי. ההיסטוריה בציר הזמן למטה.</p></section>
          <Timeline row={row} f={f} acts={acts} activityMissing={activityMissing}
            onAdd={async (a) => {
              const ok = await onAddActivity(row.id, a)
              if (!ok) return false
              // Keep the card in sync with what just happened.
              if (a.kind === 'email_sent') {
                const day = addDays(a.happened_at.slice(0, 10), 7)
                const next = { ...f, status: 'sent' as EffStatus, follow_up_at: `${day}T09:00`, follow_up_on: day, next_step: f.next_step || 'לשלוח מייל נוסף' }
                setF(next); await save(next)
              } else if (a.kind === 'scheduled' && a.scheduled_for) {
                const local = toLocalInput(new Date(a.scheduled_for))
                const next = { ...f, follow_up_at: local, follow_up_on: local.slice(0, 10), next_step: a.title || f.next_step }
                setF(next); await save(next)
              }
              return true
            }} />
          <FieldGrid f={f} onChange={(next) => { setF(next); setState('idle') }} onBlurSave={() => void save()} />
          <div className="biz-bottombar">
            <div className="biz-bb-group biz-bb-actions">
              <span className="biz-bb-label" aria-hidden="true">&nbsp;</span>
              <span className="biz-bb-row">
                <Button className="biz-bb-btn" onClick={() => void save()}>שמירת עריכה</Button>
                {due && <a className="biz-bb-wa" href={waReminderHref({ kind: 'פיתוח עסקי', name: f.name, phone: f.phone, followUpOn: f.follow_up_on, nextStep: f.next_step })} target="_blank" rel="noreferrer">תזכורת WhatsApp</a>}
              </span>
              <span className="biz-bb-note">{state === 'saving' ? 'שומר…' : state === 'saved' ? 'נשמר ✓' : 'נשמר גם ביציאה מהשדה'}</span>
            </div>
            <DateStage f={f} onChange={(next) => { setF(next); void save(next) }} />
            <FinishSection f={f} onChange={(next) => { setF(next); void save(next) }} />
          </div>
          <div className="biz-delete-row">
            {confirming ? (
              <span className="lead-confirm">
                <Button size="sm" variant="danger" onClick={() => onDelete(row.id)}>מחיקה</Button>
                <Button size="sm" variant="quiet" onClick={() => setConfirming(false)}>ביטול</Button>
              </span>
            ) : (
              <button type="button" className="biz-delete-link" aria-label={`מחיקת ${f.name}`} onClick={() => setConfirming(true)}>מחיקת כרטיס</button>
            )}
          </div>
          <CloseToList onClose={onClose} />
        </>
      )}
    </article>
  )
}

/** Timeline on the open card: fills itself from sending, replies and stage
 *  changes. No manual "add event" (Alon 31.12.2026). */
function Timeline({ row, f, acts, activityMissing, onAdd }: {
  row: Row; f: Fields; acts: Activity[]; activityMissing: boolean
  onAdd: (a: Omit<Activity, 'id' | 'lead_id'>) => Promise<boolean>
}) {
  const [openBody, setOpenBody] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const sent = sentInfo(row.notes ?? '')
  const derived: Activity[] = acts.length === 0 && sent
    ? [{ id: 'derived-sent', lead_id: row.id, kind: bounced(row.notes ?? '') ? 'bounce' : 'email_sent', happened_at: `${sent.day}T${sent.time || '09:00'}:00`, title: null, body: null, to_email: f.email || null }]
    : []
  const events = [...derived, ...acts]
  const hasReply = acts.some((a) => a.kind === 'reply_received') || replied(row.notes ?? '')
  const weReplied = acts.some((a) => a.kind === 'we_replied')
  return (
    <section className="biz-timeline" aria-label="ציר זמן">
      <h4 className="biz-timeline-head">ציר זמן</h4>
      {events.length === 0 && <p className="card-meta">עדיין לא נרשם כאן כלום. כשנשלח מייל או מתקבלת תשובה, זה יופיע כאן.</p>}
      <ol className="biz-timeline-list">
        {events.map((a) => (
          <li key={a.id} className={`biz-event ${a.kind}`}>
            <span className="biz-event-label">{ACT_LABEL[a.kind]}</span>
            <span className="biz-event-when">{fmtWhen(a.happened_at)}</span>
            {a.to_email && <span className="card-meta">אל: <Ltr>{a.to_email}</Ltr></span>}
            {a.from_email && <span className="card-meta">מאת: <Ltr>{a.from_email}</Ltr></span>}
            {a.title && <span className="biz-event-title">{a.kind === 'scheduled' && a.scheduled_for ? `${a.title} · ${fmtWhen(a.scheduled_for)}` : a.title}</span>}
            {a.body && (
              <>
                <button type="button" className="lead-expand" aria-expanded={openBody === a.id} onClick={() => setOpenBody(openBody === a.id ? null : a.id)}>
                  {a.kind === 'email_sent' ? 'פתח את המייל שנשלח' : a.kind === 'reply_received' ? 'פתח את התשובה' : 'פתח'} {openBody === a.id ? '▴' : '▾'}
                </button>
                {openBody === a.id && <div className="biz-event-body">{a.body}</div>}
              </>
            )}
          </li>
        ))}
        {events.length > 0 && !hasReply && f.status === 'sent' && (
          <li className="biz-event waiting"><span className="biz-event-label">תשובה</span><span className="biz-event-when">עדיין לא התקבלה, ממתינים</span></li>
        )}
        {hasReply && !weReplied && (
          <li className="biz-event waiting">
            <span className="biz-event-label">ענינו?</span><span className="biz-event-when">עדיין לא</span>
            {!activityMissing && <button type="button" className="lead-expand" disabled={busy} onClick={() => { setBusy(true); void onAdd({ kind: 'we_replied', happened_at: new Date().toISOString(), title: null, body: null }).then(() => setBusy(false)) }}>סמן שענינו</button>}
          </li>
        )}
      </ol>
      {activityMissing && <p className="card-meta">ציר הזמן המלא יופעל אחרי עדכון מערכת קצר. בינתיים הכרטיס עובד כרגיל.</p>}
    </section>
  )
}

/** סיום תהליך (Alon 29.12.2026): מתאים -> שורה צרה ירוק כהה למטה + הכנסה כספק;
 *  לא מתאים -> שורה צרה אדומה למטה עם סיבה. אפשר להחזיר לתהליך. */
function FinishSection({ f, onChange }: { f: Fields; onChange: (f: Fields) => void }) {
  const inferred = inferVendorCategory(`${f.org_type} ${f.notes} ${f.name}`)
  const [cat, setCat] = useState<VendorCategory>(inferred.category)
  const [sub, setSub] = useState(inferred.subTrade || 'אחר')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const finished = f.status === 'joined' || f.status === 'not_relevant'
  const finish = (ok: boolean) => onChange({
    ...f, status: ok ? 'joined' : 'not_relevant',
    follow_up_at: '', follow_up_on: '', next_step: ok ? 'ספק' : f.next_step,
    extras: { ...f.extras, stage: '' },
  })
  const reopen = () => onChange({ ...f, status: 'talked', next_step: '' })
  const addVendor = async () => {
    if (busy || f.extras.vendor) return
    setBusy(true); setMsg(null)
    // No duplicates: same name, email or phone already a supplier -> just mark.
    const { data: existing } = await supabase.from('vendors').select('id,name,email,phone')
    const digits = (x: string | null) => (x ?? '').replace(/\D/g, '')
    const dup = (existing ?? []).find((v: { name: string; email: string | null; phone: string | null }) =>
      v.name.trim() === f.name.trim()
      || (!!f.email && (v.email ?? '').toLowerCase() === f.email.trim().toLowerCase())
      || (!!digits(f.phone) && digits(v.phone) === digits(f.phone)))
    if (!dup) {
      const base = {
        name: f.name.trim(), trade: f.org_type && f.org_type !== 'מפנה' ? f.org_type : vendorCategoryLabel(cat),
        contact_name: f.extras.contact_person.trim() || null, phone: f.phone.trim() || null,
        email: f.email.trim() || null,
        website: f.extras.website.trim() ? (/^https?:\/\//i.test(f.extras.website.trim()) ? f.extras.website.trim() : `https://${f.extras.website.trim()}`) : null,
        notes: [f.area && `אזור: ${f.area}`, f.notes].filter(Boolean).join(' · ') || null,
      }
      const extra = { category: cat, sub_trade: cat === 'home' ? sub : null, owner: f.owner, recommended: false }
      let r = await supabase.from('vendors').insert({ ...base, ...extra }).select('id').single()
      if (r.error && (r.error.code === 'PGRST204' || r.error.code === '42703')) {
        r = await supabase.from('vendors').insert(base).select('id').single()
      }
      if (r.error) { setBusy(false); setMsg('לא הצלחנו להכניס כספק. אפשר לנסות שוב.'); return }
    }
    setBusy(false)
    onChange({ ...f, extras: { ...f.extras, vendor: vendorCategoryLabel(cat) + (cat === 'home' ? ` · ${sub}` : '') } })
    setMsg(dup ? 'כבר קיים כספק, סומן ✓' : 'הוכנס כספק ✓')
  }
  return (
    <section className="biz-bb-group biz-finish" aria-label="סיום תהליך">
      <span className="biz-bb-label">סיום תהליך</span>
      {!finished && (
        <div className="biz-bb-row">
          <button type="button" className="biz-bb-btn biz-fit" onClick={() => finish(true)}>✓ מתאים</button>
          <button type="button" className="biz-bb-btn biz-unfit" onClick={() => finish(false)}>לא מתאים</button>
        </div>
      )}
      {f.status === 'not_relevant' && (
        <div className="biz-finish-row">
          <span className="card-meta">לא רלוונטי{reasonText(f) ? ` · ${reasonText(f)}` : ' · אפשר לכתוב סיבה בתוצאה/חסם למטה'}</span>
          <Button size="sm" variant="secondary" onClick={reopen}>החזרה לתהליך</Button>
        </div>
      )}
      {f.status === 'joined' && (
        <>
          <div className="biz-finish-row">
            <span className="card-meta">ספק{f.extras.vendor ? ` · הוכנס כספק ✓ (${f.extras.vendor})` : ''}</span>
            <Button size="sm" variant="secondary" onClick={reopen}>החזרה לתהליך</Button>
          </div>
          {!f.extras.vendor && (
            <div className="biz-finish-row">
              <label className="card-meta">קטגוריית ספק
                <select className="input" aria-label="קטגוריית ספק" value={cat} onChange={(e) => setCat(e.target.value as VendorCategory)}>
                  {VENDOR_CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                </select></label>
              {cat === 'home' && (
                <label className="card-meta">תת־מקצוע
                  <select className="input" aria-label="תת־מקצוע באחזקת הבית" value={sub} onChange={(e) => setSub(e.target.value)}>
                    {HOME_SUB_TRADES.map((x) => <option key={x} value={x}>{x}</option>)}
                  </select></label>
              )}
              <Button size="sm" disabled={busy} onClick={() => void addVendor()}>{busy ? 'מכניס…' : 'הכנס כספק'}</Button>
            </div>
          )}
        </>
      )}
      {msg && <p className="card-meta" role="status">{msg}</p>}
    </section>
  )
}
const reasonText = (f: Fields) => (f.extras.result || f.extras.objection).trim()
