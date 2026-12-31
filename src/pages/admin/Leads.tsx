import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Button, Callout, Card, CardHead, Empty, Icon, Ltr } from '../../components/ui'
import { supabase } from '../../lib/supabase'
import { channelOf } from '../../lib/source'
import { useStore } from '../../store/AppStore'
import { useAuth } from '../../store/AuthStore'
import { OwnerChip, OwnerControl, OwnerFilterChips, nextOwner, ownerCounts, ownerOf, type Owner, type OwnerFilter } from '../../components/OwnerAssign'
import { dueInputStyle, dueLabel, duePillStyle, dueRank, dueState, ensureFollowUpTodos, waReminderHref } from '../../lib/followUp'

type Status = 'new' | 'talked' | 'scheduled' | 'joined' | 'not_relevant'
type Stage='new'|'scheduled_call'|'talked'|'scheduled_meeting'|'met'|'companion_intro'|'joined'
const STAGES:{value:Stage;label:string;future?:boolean}[]=[{value:'new',label:'חדש'},{value:'scheduled_call',label:'קבענו לדבר',future:true},{value:'talked',label:'דיברנו'},{value:'scheduled_meeting',label:'קבענו להפגש',future:true},{value:'met',label:'נפגשנו'},{value:'companion_intro',label:'פגישת הכרות מלווה',future:true},{value:'joined',label:'לקוח'}]
const stageStatus=(st:Stage):Status=>st==='new'?'new':st==='talked'||st==='met'?'talked':st==='joined'?'joined':'scheduled'
const stageOf=(l:{status:Status;stage?:Stage}):Stage=>l.stage??(l.status==='scheduled'?'scheduled_call':l.status==='talked'?'talked':l.status==='joined'?'joined':'new')
type Kind = 'client' | 'partner'

/** Opening-call fields. Names match the new-client form / intake questionnaire where possible,
 *  so opening a client file prefills instead of re-typing (see openClient below). */
const EXTRA = [
  { key: 'contact_name', label: 'שם הפונה', ph: 'מי פנה אלינו' },
  { key: 'contact_relation', label: 'קרבה להורה', ph: 'בן / בת / בן זוג / אחר' },
  { key: 'area', label: 'מקום מגורים / עיר', ph: 'עיר ושכונה' },
  { key: 'term', label: 'קבוע או קצר טווח', ph: '', options: ['קבוע', 'קצר טווח'] },
  { key: 'budget_ok', label: 'התקציב מתאים?', ph: '', options: ['מתאים', 'לא מתאים'] },
  { key: 'language', label: 'שפה', ph: 'עברית / רוסית / אנגלית…' },
  { key: 'mobility', label: 'מוגבלויות / ניידות', ph: 'הולך לבד / מקל / הליכון / מדרגות' },
  { key: 'senses_memory', label: 'שמיעה / ראייה / זיכרון', ph: 'ברמה כללית בלבד' },
  { key: 'why_now', label: 'מה השתנה / למה פנו עכשיו', ph: 'מה גרם לפנייה דווקא עכשיו' },
  { key: 'needs', label: 'מה צריך מהמלווה', ph: 'חברה, קניות, ליווי לרופא, סדר בבית…' },
  { key: 'frequency', label: 'תדירות רצויה', ph: 'כמה ביקורים בשבוע, אורך, ימים' },
  { key: 'parent_consents', label: 'ההורה יודע ומסכים?', ph: 'יודע ומסכים / יודע, מהסס / עוד לא יודע' },
  { key: 'payer', label: 'מי משלם', ph: 'הבן / הבת / ההורה / מתחלקים' },
  { key: 'plan_fit', label: 'מסלול מתאים', ph: 'הכרות ₪1,000 / Business / Platinum…' },
  { key: 'start_when', label: 'מתי להתחיל', ph: 'מיד / תאריך / אחרי אירוע' },
  { key: 'next_step', label: 'מה הצעד הבא', ph: 'ראיון בבית, שליחת הצעה…' },
] as const
type ExtraKey = (typeof EXTRA)[number]['key']
type Extras = Record<ExtraKey, string>
const emptyExtras = (): Extras => Object.fromEntries(EXTRA.map((f) => [f.key, ''])) as Extras
/** Columns added by migration 0053; until it runs they are kept as labelled lines in notes. */
const NEW_KEYS: ExtraKey[] = ['term', 'budget_ok']
/** Old labels that may still appear in packed notes. */
const OLD_LABELS: Record<string, ExtraKey> = { 'תקציב / מסלול מתאים': 'plan_fit' }
const packNotes = (x: Extras, base: string, keys: ExtraKey[]) =>
  [base, ...EXTRA.filter((f) => keys.includes(f.key) && x[f.key].trim()).map((f) => `${f.label}: ${x[f.key].trim()}`)].filter(Boolean).join('\n')
/** What to write for the opening-call fields and the free text, according to which columns exist. */
function leadPayload(x: Extras, base: string, colsMissing: boolean, newMissing: boolean) {
  const packed = colsMissing ? EXTRA.map((f) => f.key) : newMissing ? NEW_KEYS : []
  return {
    notes: packNotes(x, base.trim(), packed),
    ...Object.fromEntries(EXTRA.filter((f) => !packed.includes(f.key)).map((f) => [f.key, x[f.key].trim() || null])),
  }
}

type Lead = { id: string; name: string; phone: string | null; email: string | null; source: string; status: Status; notes: string; createdAt: string; updatedAt: string; utmSource: string | null; utmCampaign: string | null; heardFrom: string | null; referrer: string | null; kind: Kind; followUpOn: string | null; followUpAt?: string | null; stage?: Stage; lostReason: string; owner: Owner; extras: Extras }
type Patch = Partial<{ status: Status; follow_up_on: string | null; follow_up_at: string | null; lost_reason: string | null; stage: Stage }>

const STATUSES: { value: Status; label: string }[] = [
  { value: 'new', label: 'חדש' },
  { value: 'scheduled', label: 'קבענו לדבר / להפגש' },
  { value: 'talked', label: 'דיברנו / נפגשנו' },
  { value: 'joined', label: 'לקוח' },
  { value: 'not_relevant', label: 'לא רלוונטי' },
]

type Row = { id: string; name: string; phone: string | null; email?: string | null; source?: string; status: Status; notes: string; created_at: string; updated_at: string; utm_source?: string | null; utm_campaign?: string | null; heard_from?: string | null; referrer?: string | null; kind?: Kind; follow_up_on?: string | null; follow_up_at?: string | null; lost_reason?: string | null; roy?: boolean | null; owner?: string | null } & Partial<Record<ExtraKey, string | null>>
const fromRow = (r: Row): Lead => {
  // Extras may be packed as labelled lines in notes (before migration 0050 runs):
  // parse them back into fields and keep only the free conversation text in notes.
  const extras = emptyExtras()
  const kept: string[] = []
  for (const line of (r.notes ?? '').split('\n')) {
    const m = line.match(/^([^:]{2,45}):\s*(.+)$/)
    const field = m ? EXTRA.find((f) => f.label === m[1].trim() || f.key === OLD_LABELS[m[1].trim()]) : undefined
    if (field && m) { extras[field.key] = m[2].trim(); continue }
    kept.push(line)
  }
  for (const f of EXTRA) if (r[f.key]) extras[f.key] = r[f.key] as string
  return {
    id: r.id, name: r.name, phone: r.phone, email: r.email ?? null, source: r.source ?? 'manual', status: r.status, notes: kept.join('\n').trim(),
    createdAt: r.created_at, updatedAt: r.updated_at, utmSource: r.utm_source ?? null, utmCampaign: r.utm_campaign ?? null,
    heardFrom: r.heard_from ?? null, referrer: r.referrer ?? null, kind: r.kind ?? 'client', followUpOn: r.follow_up_on ?? null, followUpAt: r.follow_up_at ?? null, lostReason: r.lost_reason ?? '', owner: ownerOf(r),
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
    <div className="lead-known-grid">
      {EXTRA.map((f) => (
        <label key={f.key} className="lead-known">{f.label}
          {'options' in f ? (
            <select aria-label={f.label} value={values[f.key]} onChange={(e) => onChange(f.key, e.target.value)} onBlur={() => onBlurSave?.()}>
              <option value="">עוד לא ידוע</option>
              {f.options.map((o) => <option key={o} value={o}>{o}</option>)}
            </select>
          ) : <input placeholder={f.ph} aria-label={f.label} value={values[f.key]} onChange={(e) => onChange(f.key, e.target.value)} onBlur={() => onBlurSave?.()} />}
        </label>
      ))}
    </div>
  )
}

const statusLabel = (st: Status) => STATUSES.find((x) => x.value === st)?.label ?? st
/** Alon 25.12: light green frame before the call, dark green after the first call,
 *  red + narrow row at the bottom for not-relevant. A due follow-up means it is
 *  time to talk again, so it goes back to the light "before" group on top. */
type Tone = 'before' | 'after' | 'irrelevant'
const toneOf = (l: Lead): Tone =>
  l.status === 'not_relevant' ? 'irrelevant'
  : (l.status === 'talked' || l.status === 'joined') && !dueState(l.followUpOn, l.status) ? 'after'
  : 'before'
const toneRank = (l: Lead) => (toneOf(l) === 'before' ? 0 : toneOf(l) === 'after' ? 1 : 2)
const TONE_HEADS: Record<Tone, string> = { before: 'לפני שיחה — לדבר', after: 'אחרי שיחה ראשונה', irrelevant: 'לא רלוונטי' }
const isWhatsApp = (l: Lead) => /whatsapp/i.test(`${l.source} ${l.notes}`)
const subtitleOf = (l: Lead) => l.notes.split('\n').map((x) => x.replace(/^מקור:\s*WhatsApp\.?\s*/i, '').trim()).find(Boolean) ?? ''
const fmtDay = (iso: string | null) => iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}` : ''
const fmtFull=(iso:string|null|undefined)=>{if(!iso)return 'בלי תאריך מעקב';const d=new Date(iso.length===10?iso+'T09:00:00':iso);return d.toLocaleString('he-IL',{weekday:'long',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'})}
function StageUnit({lead}:{lead:Lead}){const st=STAGES.find(x=>x.value===stageOf(lead))!;const iso=lead.followUpAt||lead.followUpOn;const due=dueState(lead.followUpOn,lead.status);const tone=!iso?'gray':due==='overdue'?'red':due?'orange':'green';return <span className={`stage-unit u-${tone}`} dir="rtl"><span>{fmtFull(iso)}{due==='overdue'?' · באיחור':due?' · היום':''}</span><span>|</span><strong>{st.label}</strong><span className="stage-dot"/></span>}

function LeadCard({ lead, autoOpen, onUpdate, onSetOwner, onOpenClient, onTransferStaff, onNotes, onExtras, onIdentity, onDelete }: {
  lead: Lead; autoOpen?: boolean; onUpdate: (id: string, p: Patch) => void; onOpenClient: ((l: Lead) => void) | null; onTransferStaff: ((l: Lead) => void) | null
  onNotes: (id: string, text: string, x: Extras) => Promise<void>; onExtras: (id: string, x: Extras, baseNotes: string) => Promise<void>
  onIdentity: (id: string, name: string, phone: string) => Promise<void>; onDelete: (id: string) => void; onSetOwner: (id: string, owner: Owner) => void
}) {
  const [name, setName] = useState(lead.name)
  const [phone, setPhone] = useState(lead.phone ?? '')
  const [notes, setNotes] = useState(lead.notes)
  const [extras, setExtras] = useState<Extras>(lead.extras)
  const [state, setState] = useState<'idle' | 'saving' | 'saved'>('idle')
  const [confirming, setConfirming] = useState(false)
  // "לא רלוונטי" cards collapse to one line; expand to see/edit everything.
  const [expanded, setExpanded] = useState(!!autoOpen)
  const cardRef = useRef<HTMLElement>(null)
  useEffect(() => { if (autoOpen) { setExpanded(true); const timers = [100, 500, 1200].map((ms) => setTimeout(() => cardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), ms)); return () => timers.forEach(clearTimeout) } }, [autoOpen])
  const [showFollow, setShowFollow] = useState(false)
  const [showHistory,setShowHistory]=useState(false); const [history,setHistory]=useState<any[]>([]); const [pending,setPending]=useState<Stage|null>(null)
  const notesRef = useRef<HTMLTextAreaElement>(null)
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
  // Free text grows with the conversation, no length limit.
  useEffect(() => { const t = notesRef.current; if (t) { t.style.height = 'auto'; t.style.height = `${Math.max(110, t.scrollHeight)}px` } }, [notes, expanded])
  const saveAll = async () => {
    setState('saving')
    if (name.trim() && (name.trim() !== lead.name || phone !== (lead.phone ?? ''))) await onIdentity(lead.id, name.trim(), phone)
    await onExtras(lead.id, extras, notes)
    dirty.current = false; latest.current = notes
    await onNotes(lead.id, notes, extras)
    setState('saved')
  }
  const curStage=stageOf(lead); const curIdx=STAGES.findIndex(x=>x.value===curStage)
  const applyStage=(st:Stage)=>{setPending(null);onUpdate(lead.id,{stage:st,status:stageStatus(st)});if(st==='joined')onOpenClient?.({...lead,extras})}
  const chooseStage=(st:Stage)=>{const i=STAGES.findIndex(x=>x.value===st); if(st==='joined'||i>curIdx+1)setPending(st); else applyStage(st)}
  const loadHistory=async()=>{setShowHistory(!showHistory); if(!showHistory){const {data}=await supabase.from('lead_activity').select('*').eq('lead_id',lead.id).order('happened_at',{ascending:false});setHistory(data??[])}}

  const change = (v: string) => {
    setNotes(v); latest.current = v; dirty.current = true; setState('idle')
    clearTimeout(timer.current)
    timer.current = setTimeout(() => void flush(), 900)
  }

  const due = dueState(lead.followUpOn, lead.status)
  const wa = waNumber(lead.phone)
  const sub = subtitleOf(lead)
  const tone = toneOf(lead)
  // Not relevant: one narrow red row (name + reason), expand to see/edit everything.
  if (tone === 'irrelevant' && !expanded) {
    return (
      <article ref={cardRef} id={`lead-${lead.id}`} className="lead lead-card tone-irrelevant lead-irrelevant-row">
        <span className="lead-badge not_relevant">לא רלוונטי</span>
        <strong className="lead-irrelevant-name">{lead.name}</strong>
        <span className="lead-irrelevant-reason">{lead.lostReason.trim() || 'בלי סיבה'}</span>
        {lead.phone && <a className="lead-irrelevant-phone" href={`tel:${lead.phone.replace(/[^\d+]/g, '')}`}><Ltr>{lead.phone}</Ltr></a>}
        <span className="lead-irrelevant-actions">
          <OwnerChip owner={lead.owner} name={lead.name} onCycle={() => onSetOwner(lead.id, nextOwner(lead.owner))} />
          <button type="button" className="lead-expand" aria-expanded={expanded} onClick={() => setExpanded(true)}>הרחב ▾</button>
        </span>
      </article>
    )
  }
  return (
    <article ref={cardRef} id={`lead-${lead.id}`} className={`lead lead-card compact-card ${lead.status} tone-${tone}`}>
      <div className="lead-card-head">
        <span className="lead-badge-row">
          <span className={`lead-badge ${lead.status}`}>{statusLabel(lead.status)}{isWhatsApp(lead) ? ' · WhatsApp' : ''}</span>
          <OwnerChip owner={lead.owner} name={lead.name} onCycle={() => onSetOwner(lead.id, nextOwner(lead.owner))} />
        </span>
        <strong className="lead-name">{lead.name}</strong>
        {sub && <span className="lead-sub">{sub}</span>}
        <dl className="lead-facts">
          {([
            ['עיר ההורה', lead.extras.area],
            ['מי פנה', [lead.extras.contact_name, lead.extras.contact_relation].filter(Boolean).join(', ')],
            ['טווח', lead.extras.term],
            ['תקציב', lead.extras.budget_ok],
            ['נקבעה שיחה', lead.followUpOn ? `כן, ${fmtDay(lead.followUpOn)}` : lead.status === 'scheduled' ? 'כן' : 'לא'],
            ['הצעד הבא', lead.extras.next_step],
          ] as const).filter(([k, v]) => v && !(k === 'נקבעה שיחה' && v === 'לא')).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
        </dl>
      </div>
      <div className="lead-card-row">
        <button type="button" className="lead-expand" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {lead.followUpOn ? `שיחה ${due ? 'היום' : ''} ${fmtDay(lead.followUpOn)}` : 'שיחה'} · {expanded ? 'סגור ▴' : 'הרחב ▾'}
        </button>
        {due && <span style={duePillStyle}>{dueLabel(due)}</span>}<StageUnit lead={lead}/>
        <span className="lead-pills">
          {lead.phone && <a className="lead-pill" href={`tel:${lead.phone.replace(/[^\d+]/g, '')}`}><Ltr>{lead.phone}</Ltr></a>}
          {wa && <a className="lead-pill wa" href={`https://wa.me/${wa}`} target="_blank" rel="noreferrer">WhatsApp {lead.phone}</a>}
        </span>
      </div>
      {expanded && (
        <>
          <OwnerControl owner={lead.owner} name={lead.name} onChange={(o) => onSetOwner(lead.id, o)} />
          <h3 className="lead-section">פרטים שכבר ידועים</h3>
          <div className="lead-known-grid">
            <label className="lead-known">שם ההורה
              <input aria-label="שם ההורה" value={name} onChange={(e) => setName(e.target.value)} /></label>
            <label className="lead-known">טלפון
              <input aria-label="טלפון" inputMode="tel" dir="ltr" value={phone} onChange={(e) => setPhone(e.target.value)} /></label>
          </div>
          <ExtraFields values={extras} onChange={(k, v) => setExtras((x) => ({ ...x, [k]: v }))} />
          <h3 className="lead-section">מהשיחה עכשיו</h3>
          <p className="card-meta">מלל חופשי, בלי הגבלת מקום — ככה זה בשיחות. מקלידים כאן הכול, ובשמירה זה נשמר לתוכן השיחה. את הפרטים המסודרים ממלאים בשדות למעלה, בלי לכתוב פעמיים.</p>
          <textarea ref={notesRef} className="lead-free" placeholder="לדוגמה: הבת גרה ברמת השרון, האם בת 82 גרה לבד בהרצליה, רוצים פעמיים בשבוע, האם מסכימה, מחיר נתאם בפגישה…" aria-label={`מלל חופשי מהשיחה עם ${lead.name}`} value={notes} onChange={(e) => change(e.target.value)} onBlur={() => void flush()} />
          <div className="lead-card-actions">
            <Button onClick={() => void saveAll()}>שמור עדכון</Button>
            <span className="date-status-unit">
              <button type="button" className="lead-pill big" aria-expanded={showFollow} onClick={() => setShowFollow(!showFollow)}>תאריך ▾</button>
              <select className="input lead-status" aria-label={`סטטוס של ${lead.name}`} value={lead.status} onChange={(e) => {
                const status = e.target.value as Status
                onUpdate(lead.id, { status })
                if (status === 'joined') onOpenClient?.({ ...lead, extras })
              }}>
                {STATUSES.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
              </select>
            </span>
            <StageUnit lead={lead}/>
            {onTransferStaff && <button type="button" className="lead-pill big transfer-far-left" onClick={() => onTransferStaff({ ...lead, name: name.trim() || lead.name, phone: phone.trim() || lead.phone, notes, extras })}>העברה למלווים</button>}
            <span className="card-meta">{state === 'saving' ? 'שומר…' : state === 'saved' ? 'נשמר ✓' : ago(lead.updatedAt)}</span>
          </div>
          {showFollow && (
            <label className="lead-extra"><span>תאריך מעקב</span>
              <input className="input stage-date-input" type="datetime-local" dir="ltr" style={due ? dueInputStyle : undefined} value={(lead.followUpAt??'').slice(0,16)} onChange={(e) => {const v=e.target.value; onUpdate(lead.id,{follow_up_at:v?new Date(v).toISOString():null,follow_up_on:v?v.slice(0,10):null})}} />
              <span className="stage-chips">{[['היום',0],['מחר',1],['בעוד שבוע',7]].map(([label,days])=><button key={label} type="button" className="lead-pill" onClick={()=>{const d=new Date();d.setDate(d.getDate()+Number(days));d.setHours(9,0,0,0);onUpdate(lead.id,{follow_up_at:d.toISOString(),follow_up_on:d.toISOString().slice(0,10)})}}>{label}</button>)}</span>
              {due && <a className="btn secondary sm" href={waReminderHref({ kind: 'לקוח חדש', name: lead.name, phone: lead.phone, followUpOn: lead.followUpOn, nextStep: extras.next_step })} target="_blank" rel="noreferrer">תזכורת WhatsApp</a>}
            </label>
          )}
          <section className="lead-process"><h3>תהליך לקוח</h3>
            <div className="lead-stepper">{STAGES.map((st,i)=><button key={st.value} type="button" className={`lead-step ${i<curIdx?'done':i===curIdx?'current':''} ${st.value==='joined'?'client':''}`} onClick={()=>chooseStage(st.value)}><span className="lead-step-circle">{i<curIdx?'✓':st.value==='joined'?'★':i+1}</span><span>{st.label}</span>{i===curIdx&&<small>{fmtFull(lead.followUpAt||lead.followUpOn)}</small>}</button>)}</div>
            <div className="lead-process-actions">{curIdx<STAGES.length-1&&<Button onClick={()=>chooseStage(STAGES[curIdx+1].value)}>השלב הבא: {STAGES[curIdx+1].label} ←</Button>}{curIdx>0&&<button type="button" className="lead-pill" onClick={()=>applyStage(STAGES[curIdx-1].value)}>חזרה לשלב קודם ({STAGES[curIdx-1].label})</button>}<button type="button" className="lead-pill" onClick={()=>void loadHistory()}>היסטוריית התהליך {showHistory?'▴':'▾'}</button><button type="button" className="lead-pill danger-pill" onClick={()=>onUpdate(lead.id,{status:'not_relevant'})}>לא מתאים</button></div>
            {pending&&<div className="lead-confirm-box"><strong>{pending==='joined'?`להעביר את ${lead.name} ללקוח?`:`לדלג לשלב ${STAGES.find(x=>x.value===pending)?.label}?`}</strong><p>{pending==='joined'?'ייפתח תיק לקוח עם הפרטים וההיסטוריה. הליד לא נמחק.':'הדילוג יירשם בהיסטוריה.'}</p><Button onClick={()=>applyStage(pending)}>כן, אישור</Button> <Button variant="secondary" onClick={()=>setPending(null)}>ביטול</Button></div>}
            {showHistory&&<div className="lead-history">{history.length?history.map((h:any)=><div key={h.id} className="lead-history-item"><strong>{h.title}</strong><span>{fmtFull(h.happened_at)}</span>{h.body&&<p>{h.body}</p>}</div>):<p>עוד אין היסטוריית תהליך. שינוי השלב הבא יירשם כאן.</p>}</div>}
          </section>
          <div className="lead-card-foot">
            {lead.email && <Ltr>{lead.email}</Ltr>}
            {lead.status === 'joined' && (onOpenClient
              ? <Button size="sm" variant="secondary" icon="plus" onClick={() => onOpenClient({ ...lead, extras })}>פתיחת תיק לקוח</Button>
              : <span className="card-meta">את תיק הלקוח פותחים המנהלים.</span>)}
            {confirming ? (
              <span className="lead-confirm">
                <Button size="sm" variant="danger" onClick={() => onDelete(lead.id)}>מחיקה</Button>
                <Button size="sm" variant="quiet" onClick={() => setConfirming(false)}>ביטול</Button>
              </span>
            ) : (
              <button type="button" className="icon-btn danger" aria-label={`מחיקת ${lead.name}`} title="מחיקה" onClick={() => setConfirming(true)}><Icon name="trash" size={18} /></button>
            )}
          </div>
          {lead.status === 'not_relevant' && (
            <label className="lead-extra"><span>מה הסיבה?</span>
              <input className="input" defaultValue={lead.lostReason} onBlur={(e) => { const v = e.target.value.trim(); if (v !== lead.lostReason) onUpdate(lead.id, { lost_reason: v || null }) }} />
            </label>
          )}
        </>
      )}
    </article>
  )
}

export default function Leads() {
  const { openForm } = useStore()
  const { role, isRoy } = useAuth()
  const [leads, setLeads] = useState<Lead[]>([])
  const [loading, setLoading] = useState(true)
  const [setupNeeded, setSetupNeeded] = useState(false)
  const [colsMissing, setColsMissing] = useState(false)
  const [newMissing, setNewMissing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState<'all' | Status>('all')
  const [ownerFilter, setOwnerFilter] = useState<OwnerFilter>('all')
  const [ownerMissing, setOwnerMissing] = useState(false)
  const [royMissing, setRoyMissing] = useState(false)
  const [q, setQ] = useState('')
  const [params] = useSearchParams()
  const openLeadId = params.get('lead')
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [status, setStatus] = useState<Status>('new')
  const [followUp, setFollowUp] = useState('')
  const [notes, setNotes] = useState('')
  const [extras, setExtras] = useState<Extras>(emptyExtras)
  const [adding, setAdding] = useState(false)
  const [showAddForm, setShowAddForm] = useState(false)

  useEffect(() => {
    let alive = true
    void (async () => {
      const { data, error: e } = await supabase.from('leads').select('*').order('created_at', { ascending: false })
      if (!alive) return
      if (e) { if (isMissingTable(e)) setSetupNeeded(true); else setError('לא הצלחנו לטעון את הלידים. אפשר לרענן ולנסות שוב.') }
      else {
        const list = (data ?? []) as Row[]
        const mapped=list.map(fromRow); setLeads(mapped)
        void supabase.from('lead_activity').select('lead_id,title,happened_at').eq('kind','stage_change').order('happened_at',{ascending:false}).then(({data})=>{if(!data||!alive)return;const seen=new Map<string,Stage>();for(const a of data as any[]){if(seen.has(a.lead_id))continue;const st=STAGES.find(x=>x.label===a.title);if(st)seen.set(a.lead_id,st.value)}setLeads(cur=>cur.map(l=>seen.has(l.id)?{...l,stage:seen.get(l.id)}:l))})
        // Opening-call columns (migration 0050) may not exist yet; then extras are packed into notes.
        if (list.length > 0 && !('contact_name' in list[0])) setColsMissing(true)
        if (list.length === 0) {
          const probe = await supabase.from('leads').select('contact_name').limit(1)
          if (probe.error) setColsMissing(true)
        }
        if (list.length > 0 ? !('term' in list[0]) : !!(await supabase.from('leads').select('term').limit(1)).error) setNewMissing(true)
        // Owner assignment (0058) / old roy flag (0054) may not exist yet: the chip
        // still shows, saving falls back to whichever column exists.
        if (list.length > 0 ? !('owner' in list[0]) : !!(await supabase.from('leads').select('owner').limit(1)).error) setOwnerMissing(true)
        if (list.length > 0 ? !('roy' in list[0]) : !!(await supabase.from('leads').select('roy').limit(1)).error) setRoyMissing(true)
      }
      setLoading(false)
    })()
    return () => { alive = false }
  }, [])

  const add = async (ev: React.FormEvent) => {
    ev.preventDefault()
    if (!name.trim() || !phone.trim()) return
    setAdding(true); setError(null)
    const base = { name: name.trim(), phone: phone.trim(), kind: 'client', status, follow_up_on: followUp || null }
    const payload = { ...base, ...leadPayload(extras, notes, colsMissing, newMissing) }
    const { data, error: e } = await supabase.from('leads').insert(payload).select('*').single()
    setAdding(false)
    if (e || !data) { setError('לא הצלחנו להוסיף. אפשר לנסות שוב.'); return }
    const lead = fromRow(data as Row)
    lead.extras = extras
    setLeads((cur) => [lead, ...cur])
    setName(''); setPhone(''); setNotes(''); setExtras(emptyExtras()); setStatus('new'); setFollowUp(''); setShowAddForm(false)
  }

  const update = useCallback(async (id: string, p: Patch) => {
    const prev = leads
    setLeads((cur) => cur.map((l) => (l.id === id ? {
      ...l, status: p.status ?? l.status,
      followUpOn: p.follow_up_on !== undefined ? p.follow_up_on : l.followUpOn,
      followUpAt: p.follow_up_at !== undefined ? p.follow_up_at : l.followUpAt,
      stage: p.stage ?? l.stage,
      lostReason: p.lost_reason !== undefined ? p.lost_reason ?? '' : l.lostReason,
      updatedAt: new Date().toISOString(),
    } : l)))
    const {stage,...dbPatch}=p
    const { error: e } = await supabase.from('leads').update(dbPatch).eq('id', id)
    if(!e&&stage){const lead=leads.find(l=>l.id===id);await supabase.from('lead_activity').insert({lead_id:id,kind:'stage_change',title:STAGES.find(x=>x.value===stage)?.label??stage,body:`שלב: ${STAGES.find(x=>x.value===stage)?.label} · מעקב: ${fmtFull(p.follow_up_at??lead?.followUpAt??lead?.followUpOn)}`,happened_at:new Date().toISOString(),external_id:`stage:${id}:${stage}:${Date.now()}`})}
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
      typical_week: [x.needs && `מה צריך מהמלווה: ${x.needs}`, x.language && `שפה: ${x.language}`, x.senses_memory && `שמיעה/ראייה/זיכרון: ${x.senses_memory}`, x.payer && `מי משלם: ${x.payer}`, x.term && `טווח: ${x.term}`, x.budget_ok && `תקציב: ${x.budget_ok}`, l.notes].filter(Boolean).join('\n'),
    }
    openForm('client', {
      orderer: x.contact_name || l.name, ordererPhone: l.phone ?? '', clientName: l.name,
      address: x.area, mobilityNotes: x.mobility, cognitiveNotes: x.senses_memory, planId: plan,
      intake: JSON.stringify(intake),
    })
  }, [openForm])

  /** A lead who turns out to want to be a companion: open the staff form prefilled, field by field. */
  const transferStaff = useCallback((l: Lead) => {
    const x = l.extras
    const summary = [
      'הועבר מלקוחות חדשים / לידים — מתעניין/ת להיות מלווה.',
      x.area && `מקום מגורים: ${x.area}`,
      x.language && `שפה: ${x.language}`,
      x.why_now && `למה פנו: ${x.why_now}`,
      x.needs && `מה עלה בשיחה: ${x.needs}`,
      x.frequency && `תדירות / זמינות: ${x.frequency}`,
      x.next_step && `צעד הבא: ${x.next_step}`,
      l.notes,
    ].filter(Boolean).join('\n')
    openForm('staff', {
      name: x.contact_name.trim() || l.name, phone: l.phone ?? '', languages: x.language,
      email: l.email ?? '', area: x.area, notes: summary,
    })
  }, [openForm])

  const saveNotes = useCallback(async (id: string, text: string, x: Extras) => {
    const { error: e } = await supabase.from('leads').update({ notes: leadPayload(x, text, colsMissing, newMissing).notes }).eq('id', id)
    if (e) setError('לא הצלחנו לשמור את תוכן השיחה.')
    else setLeads((cur) => cur.map((l) => (l.id === id ? { ...l, notes: text, extras: x, updatedAt: new Date().toISOString() } : l)))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [colsMissing, newMissing])

  const saveExtras = useCallback(async (id: string, x: Extras, baseNotes: string) => {
    setLeads((cur) => cur.map((l) => (l.id === id ? { ...l, extras: x, updatedAt: new Date().toISOString() } : l)))
    const payload = leadPayload(x, baseNotes, colsMissing, newMissing)
    const { error: e } = await supabase.from('leads').update(payload).eq('id', id)
    if (e) setError('לא הצלחנו לשמור את פרטי השיחה.')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [colsMissing, newMissing])

  const saveIdentity = useCallback(async (id: string, name: string, phone: string) => {
    const { error: e } = await supabase.from('leads').update({ name, phone: phone.trim() || null }).eq('id', id)
    if (e) setError('לא הצלחנו לשמור את השם או הטלפון.')
    else setLeads((cur) => cur.map((l) => (l.id === id ? { ...l, name, phone: phone.trim() || null, updatedAt: new Date().toISOString() } : l)))
  }, [])

  const setOwner = useCallback(async (id: string, owner: Owner) => {
    if (ownerMissing && royMissing) { setError('שיוך מטפל יעבוד אחרי עדכון מערכת קצר.'); return }
    const prev = leads
    setLeads((cur) => cur.map((l) => (l.id === id ? { ...l, owner } : l)))
    // Keep the old roy flag in sync until everything reads owner (0058).
    const payload = { ...(ownerMissing ? {} : { owner }), ...(royMissing ? {} : { roy: owner !== 'alon' }) }
    const { error: e } = await supabase.from('leads').update(payload).eq('id', id)
    if (e) { setLeads(prev); setError('לא הצלחנו לשייך מטפל. אפשר לנסות שוב.') }
  }, [leads, ownerMissing, royMissing])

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

  const dueLeads = ofKind.filter((l) => l.followUpOn && l.status !== 'joined' && l.status !== 'not_relevant')
  useEffect(() => {
    void ensureFollowUpTodos('לקוח חדש', '/admin/leads', dueLeads.map((l) => ({ id: l.id, name: l.name, phone: l.phone, followUpOn: l.followUpOn as string, nextStep: l.extras.next_step })), ofKind.filter((l) => l.status === 'joined' || l.status === 'not_relevant').map((l) => ({ id: l.id, name: l.name })))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dueLeads.map((l) => `${l.id}${l.followUpOn}`).join(','), ofKind.map((l) => `${l.id}${l.status}`).join(',')])
  const ownerRank = (l: Lead) => (isRoy && l.owner !== 'alon' ? 0 : 1)
  const shown = [...ofKind].sort((a, b) => ownerRank(a) - ownerRank(b) || toneRank(a) - toneRank(b) || dueRank(a.followUpOn, a.status) - dueRank(b.followUpOn, b.status) || (a.followUpOn ?? '9999').localeCompare(b.followUpOn ?? '9999')).filter((l) => l.id === openLeadId || ((ownerFilter === 'all' || l.owner === ownerFilter) && (filter === 'all' || l.status === filter) && (!q.trim() || `${l.name} ${l.phone ?? ''} ${l.email ?? ''} ${l.notes} ${l.lostReason} ${Object.values(l.extras).join(' ')}`.toLowerCase().includes(q.trim().toLowerCase()))))

  if (setupNeeded) {
    return (
      <Callout tone="warning" title="הערה">
        רשימת הלקוחות החדשים עוד לא מוכנה במערכת. צריך עדכון מערכת קצר, ואז מרעננים את העמוד.
      </Callout>
    )
  }

  return (
    <>
      <div className="leads-head">
        <div className="leads-title-row">
          <h2>לקוחות חדשים</h2>
          <button type="button" className="lead-new-cube" aria-expanded={showAddForm} onClick={() => setShowAddForm(!showAddForm)}>
            <span aria-hidden="true">＋</span> לקוח חדש
          </button>
        </div>
        <div className="lead-legend" aria-label="מה אומרים הצבעים">
          <span className="lead-legend-label">מה אומרים הצבעים</span>
          <span className="lead-legend-item"><span className="lead-legend-dot before" />ירוק בהיר · לפני שיחה</span>
          <span className="lead-legend-item"><span className="lead-legend-dot after" />ירוק כהה · אחרי שיחה ראשונה</span>
          <span className="lead-legend-item"><span className="lead-legend-dot irrelevant" />אדום · לא רלוונטי, למטה</span>
        </div>
        <div className="lead-bar">
          <input className="search" placeholder="חיפוש לקוח: שם, טלפון, עיר או הערות" aria-label="חיפוש לקוח" value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="lead-chips" role="group" aria-label="סטטוס הלקוחות">
            <button type="button" className={`chip ${filter === 'all' ? 'active' : ''}`} aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>הכול {counts.all}</button>
            {STATUSES.map((s) => (
              <button key={s.value} type="button" className={`chip ${filter === s.value ? 'active' : ''}`} aria-pressed={filter === s.value} onClick={() => setFilter(s.value)}>{s.label} {counts[s.value] ?? 0}</button>
            ))}
          </div>
          <OwnerFilterChips value={ownerFilter} counts={ownerCounts(ofKind, (l) => l.owner)} onChange={setOwnerFilter} />
        </div>
      </div>
      {colsMissing && (
        <Callout tone="warning" title="הערה">
          <p>חלק מהשדות יישמרו בהערות עד לעדכון מערכת קצר.</p>
        </Callout>
      )}
      {showAddForm && (
      <Card flush>
        <CardHead title="לקוח חדש">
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
          <textarea className="lead-free" rows={4} placeholder="מלל חופשי מהשיחה, בלי הגבלת מקום" aria-label="מלל חופשי מהשיחה" value={notes} onChange={(e) => setNotes(e.target.value)} />
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <Button type="submit" icon="plus" disabled={adding || !name.trim() || !phone.trim()}>שמירת לקוח חדש</Button>
            <Button type="button" variant="secondary" onClick={() => setShowAddForm(false)}>סגירה בלי שמירה</Button>
          </div>
        </form>
      </Card>
      )}

      {error && <Callout tone="warning" title="משהו לא הצליח">{error}</Callout>}

      {loading ? <p className="muted" role="status">טוענת…</p>
        : shown.length === 0 ? <Empty text={ofKind.length === 0 ? 'עוד אין כאן רשומות. לוחצים על כפתור לקוח חדש למעלה, עם שם וטלפון.' : 'אין לקוחות חדשים שמתאימים לחיפוש או לסינון.'} />
        : <div className="lead-list lead-list-compact">{shown.map((l, i) => (
            <Fragment key={l.id}>
              {(i === 0 || toneOf(shown[i - 1]) !== toneOf(l)) && <h3 key={`head-${toneOf(l)}`} className={`lead-group-head tone-${toneOf(l)}`}>{TONE_HEADS[toneOf(l)]} · {shown.filter((x) => toneOf(x) === toneOf(l)).length}</h3>}
              <LeadCard key={l.id} lead={l} autoOpen={openLeadId === l.id} onUpdate={update} onSetOwner={setOwner} onOpenClient={role === 'admin' ? openClient : null} onTransferStaff={role === 'admin' ? transferStaff : null} onNotes={saveNotes} onExtras={saveExtras} onIdentity={saveIdentity} onDelete={remove} />
            </Fragment>
          ))}</div>}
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

    </>
  )
}
