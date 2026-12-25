import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Card, Icon, RowActions } from '../../components/ui'
import { supabase } from '../../lib/supabase'
import { MATERIALS, type Material } from '../../data/materials'
import { useStore } from '../../store/AppStore'

const url = (path: string) => `${import.meta.env.BASE_URL}materials/${path}`

type CompanyDoc = { id: string; title: string; storage_path: string }

/** Contracts and forms for internal use. They sit in a private bucket and open through a two-minute link: never a public address. */
function ContractsLibrary() {
  const { notify } = useStore()
  const [docs, setDocs] = useState<CompanyDoc[] | null>(null)
  const [setup, setSetup] = useState(false)
  const [busy, setBusy] = useState(false)
  const load = async () => {
    const { data, error } = await supabase.from('company_documents').select('id, title, storage_path').order('title')
    if (error) { setSetup(true); return }
    setSetup(false); setDocs((data ?? []) as CompanyDoc[])
  }
  useEffect(() => { void load() }, [])

  const upload = async (files: FileList | null) => {
    if (!files?.length) return
    setBusy(true)
    let ok = 0
    for (const file of Array.from(files)) {
      if (file.size > 15_000_000) { notify(`${file.name}: הקובץ גדול מ-15MB`); continue }
      const ext = (file.name.match(/\.(\w{2,5})$/)?.[1] ?? 'bin').toLowerCase()
      const key = `${crypto.randomUUID()}.${ext}` // storage keys must be plain ASCII; the Hebrew title lives in the table
      const up = await supabase.storage.from('company-documents').upload(key, file, { contentType: file.type || undefined })
      if (up.error) { console.error('contract upload failed', up.error); notify(`לא הצלחנו להעלות: ${file.name}`); continue }
      const { error } = await supabase.from('company_documents').insert({ title: file.name.replace(/\.\w{2,5}$/, ''), storage_path: key })
      if (error) { console.error('contract save failed', error); notify(`הקובץ הועלה אבל לא נשמר: ${file.name}`); continue }
      ok++
    }
    setBusy(false)
    if (ok) { notify(ok === 1 ? 'הקובץ הועלה' : `${ok} קבצים הועלו`); void load() }
  }
  const open = async (d: CompanyDoc) => {
    const { data, error } = await supabase.storage.from('company-documents').createSignedUrl(d.storage_path, 120)
    if (error || !data) { notify('לא הצלחנו לפתוח את הקובץ'); return }
    window.open(data.signedUrl, '_blank', 'noopener')
  }
  const remove = async (d: CompanyDoc) => {
    await supabase.storage.from('company-documents').remove([d.storage_path])
    const { error } = await supabase.from('company_documents').delete().eq('id', d.id)
    if (error) { notify('לא הצלחנו למחוק'); return }
    void load()
  }

  return (
    <section className="stack">
      <h2 className="mat-group">הסכמים וחוזים</h2>
      {setup && <Card><p className="muted">הספרייה עדיין לא הופעלה.</p></Card>}
      {!setup && (
        <Card>
          <div className="row" style={{ justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', marginBottom: 10 }}>
            <p className="muted" style={{ lineHeight: 1.6, maxWidth: 560 }}>לשימוש פנימי בלבד. הקבצים שמורים באחסון פרטי, נפתחים בקישור זמני ואינם נגישים לאף אחד מחוץ למנהלים.</p>
            <label className="btn secondary sm" style={{ cursor: 'pointer' }}><Icon name="plus" size={16} />{busy ? 'מעלה…' : 'העלאת קבצים'}
              <input type="file" multiple accept="application/pdf,.doc,.docx,image/*" hidden disabled={busy} onChange={(e) => { void upload(e.target.files); e.target.value = '' }} />
            </label>
          </div>
          <div className="stack" style={{ gap: 8 }}>
            {(docs ?? []).map((d) => (
              <div key={d.id} className="item-box row" style={{ gap: 8, padding: '9px 11px', fontSize: 14, justifyContent: 'space-between' }}>
                <button type="button" className="row" style={{ gap: 8, background: 'none', border: 0, cursor: 'pointer', font: 'inherit', color: 'inherit', textAlign: 'start' }} onClick={() => void open(d)}>
                  <Icon name="document" size={17} />{d.title}
                </button>
                <RowActions what={d.title} onEdit={() => void open(d)} onDelete={() => void remove(d)} />
              </div>
            ))}
            {docs && docs.length === 0 && <div className="dashed" style={{ padding: '9px 11px', fontSize: 14 }}>עוד לא הועלו קבצים.</div>}
          </div>
        </Card>
      )}
    </section>
  )
}


type CategoryId = 'all' | 'client' | 'companion' | 'referrers' | 'organizations' | 'english' | 'social' | 'videos'
const CATEGORIES: { id: CategoryId; label: string }[] = [
  { id: 'all', label: 'הכול' },
  { id: 'client', label: 'ללקוח' },
  { id: 'companion', label: 'סטודנטית ומלווה' },
  { id: 'referrers', label: 'מפנים' },
  { id: 'organizations', label: 'ארגונים' },
  { id: 'english', label: 'אנגלית' },
  { id: 'social', label: 'רשתות' },
  { id: 'videos', label: 'סרטים' },
]

const primaryCategory = (m: Material): Exclude<CategoryId, 'all' | 'videos'> => {
  if (m.area === 'social') return 'social'
  if (m.id.startsWith('companions')) return 'companion'
  if (m.id.endsWith('-en')) return 'english'
  if (m.id === 'hr-brochure') return 'organizations'
  if (m.id === 'site-link' || m.id === 'new-client-questionnaire') return 'referrers'
  return 'client'
}
const inCategory = (m: Material, cat: CategoryId) => {
  if (cat === 'all') return true
  if (cat === 'videos') return false
  if (primaryCategory(m) === cat) return true
  if (cat === 'referrers') return ['families-brochure', 'abroad-brochure', 'seniors-brochure', 'flyer-a5-updated', 'hr-brochure', 'families-brochure-en', 'seniors-brochure-en'].includes(m.id)
  if (cat === 'organizations') return ['site-link', 'families-brochure'].includes(m.id)
  if (cat === 'social') return m.id === 'companions-social-png' || m.id === 'companions-social-pdf'
  return false
}

type MarketingVideo = { id: string; title: string; text: string; file: string; poster: string }
const VIDEOS: MarketingVideo[] = [
  { id: 'dana-plumber', title: 'דנה והאינסטלטור', text: 'אנחנו תמיד איתכם. נגן, הורד, שלח.', file: 'videos/dana-plumber.mp4', poster: 'videos/dana-plumber.jpg' },
  { id: 'reel-6', title: 'סרטון שש', text: 'נגן, הורד, שלח.', file: 'videos/reel-6.mp4', poster: 'videos/reel-6.jpg' },
]

const WHATSAPP_LINK = 'https://wa.me/972549995858'
const WHATSAPP_CAPTION = `היי, זה הקישור לוואטסאפ של Family Care. אפשר לכתוב לנו כאן ונדבר:\n${WHATSAPP_LINK}`

export default function Materials() {
  const { notify } = useStore()
  const [cat, setCat] = useState<CategoryId>('all')
  const [selected, setSelected] = useState<Material | null>(null)
  const [selectedVideo, setSelectedVideo] = useState<MarketingVideo | null>(null)

  const copyText = async (text: string, message = 'הקישור הועתק') => {
    try { await navigator.clipboard.writeText(text); notify(message) } catch { notify(text) }
  }
  const fileHref = (file: string) => new URL(url(file), window.location.origin).href
  const shareHref = (m: Material) => new URL(`${import.meta.env.BASE_URL}s/${m.share ?? m.id}/`, window.location.origin).href
  const countFor = (id: CategoryId) => id === 'videos' ? VIDEOS.length : MATERIALS.filter((m) => inCategory(m, id)).length

  const materialCard = (m: Material) => (
    <article key={m.id} className="mat-card mat-card-small">
      <button type="button" className="mat-open" onClick={() => setSelected(m)} aria-label={`פתיחה גדולה: ${m.title}`}>
        <span className="mat-thumb"><img src={url(`thumbs/${m.thumb}`)} alt="" loading="lazy" /><span className="mat-kind">{m.kind}</span></span>
        <h3>{m.title}</h3>
        <p>{m.text}</p>
        <span className="mat-open-hint">לחיצה פותחת גדול</span>
      </button>
    </article>
  )

  const sections: { id: CategoryId; title: string }[] = cat === 'all'
    ? [
        { id: 'videos', title: 'סרטי שיווק' },
        { id: 'client', title: 'ללקוח' },
        { id: 'companion', title: 'סטודנטית ומלווה' },
        { id: 'referrers', title: 'מפנים' },
        { id: 'organizations', title: 'ארגונים' },
        { id: 'english', title: 'אנגלית' },
        { id: 'social', title: 'רשתות' },
      ]
    : [{ id: cat, title: cat === 'videos' ? 'סרטי שיווק' : CATEGORIES.find((c) => c.id === cat)?.label ?? '' }]

  return (
    <>
      <div className="mkt-head">
        <h2>שיווק</h2>
        <p>הכול במקום אחד, בלי גלילה ארוכה. לחיצה פותחת גדול.</p>
      </div>

      <section className="mkt-whatsapp" aria-label="קישור וואטסאפ של האתר">
        <div className="mkt-whatsapp-text">
          <strong>קישור וואטסאפ של האתר, להעברה ללקוחות</strong>
          <a href={WHATSAPP_LINK} target="_blank" rel="noreferrer" dir="ltr">{WHATSAPP_LINK}</a>
          <span>הכיתובית להעברה: היי, זה הקישור לוואטסאפ של Family Care. אפשר לכתוב לנו כאן ונדבר.</span>
        </div>
        <div className="mat-actions">
          <button type="button" className="btn sm" onClick={() => void copyText(WHATSAPP_LINK, 'קישור הוואטסאפ הועתק')}>העתקת הקישור</button>
          <button type="button" className="btn secondary sm" onClick={() => void copyText(WHATSAPP_CAPTION, 'הקישור עם הכיתובית הועתק')}>העתקה עם כיתובית</button>
          <a className="btn secondary sm" href={`https://wa.me/?text=${encodeURIComponent(WHATSAPP_CAPTION)}`} target="_blank" rel="noreferrer">העברה בוואטסאפ</a>
        </div>
      </section>

      <nav className="mkt-chips" aria-label="סינון שיווק">
        {CATEGORIES.map((c) => (
          <button key={c.id} type="button" className={`mkt-chip ${cat === c.id ? 'on' : ''}`} onClick={() => setCat(c.id)}>
            {c.label} <span>{countFor(c.id)}</span>
          </button>
        ))}
      </nav>

      {sections.map((section) => {
        const items = section.id === 'videos' ? [] : MATERIALS.filter((m) => cat === 'all' ? primaryCategory(m) === section.id : inCategory(m, section.id))
        if (section.id !== 'videos' && items.length === 0) return null
        return (
          <section key={section.id} className="stack">
            <div className="row" style={{ justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
              <h2 className="mat-group">{section.title}</h2>
              {section.id === 'social' && <a className="btn secondary sm" href={url('social-images.zip')} download>הורדת כל התמונות (ZIP)</a>}
            </div>
            {section.id === 'videos' ? (
              <div className="mat-grid">
                {VIDEOS.map((v) => (
                  <article key={v.id} className="mat-card mat-card-small">
                    <button type="button" className="mat-open" onClick={() => setSelectedVideo(v)} aria-label={`נגן: ${v.title}`}>
                      <span className="mat-thumb mat-thumb-video"><img src={`${import.meta.env.BASE_URL}${v.poster}`} alt="" loading="lazy" /><span className="mat-play" aria-hidden="true">▶</span></span>
                      <h3>{v.title}</h3>
                      <p>{v.text}</p>
                    </button>
                    <div className="mat-actions">
                      <button type="button" className="btn sm" onClick={() => setSelectedVideo(v)}>נגן</button>
                      <a className="btn secondary sm" href={`${import.meta.env.BASE_URL}${v.file}`} download>הורד</a>
                      <a className="btn secondary sm" href={`https://wa.me/?text=${encodeURIComponent(fileHref(v.file))}`} target="_blank" rel="noreferrer">שלח</a>
                    </div>
                  </article>
                ))}
                <article className="mat-card mat-card-small mat-card-soon">
                  <div className="mat-open" aria-label="סרטון חדש בהכנה">
                    <span className="mat-thumb mat-thumb-soon"><span>סרטון חדש</span></span>
                    <h3>סרטון חדש</h3>
                    <p>בהכנה</p>
                  </div>
                </article>
              </div>
            ) : (
              <div className="mat-grid">{items.map(materialCard)}</div>
            )}
          </section>
        )
      })}

      <div className="mkt-note">
        <strong>בלחיצה נפתח גדול לקריאה, עם הורדה, שליחה בוואטסאפ והעתקת קישור.</strong>
        <span>הקטגוריות למעלה מסננות, אז לא גוללים את כל החומרים.</span>
      </div>

      <ContractsLibrary />

      {selected && (
        <div className="mkt-modal-backdrop" role="presentation" onClick={() => setSelected(null)}>
          <div className="mkt-modal" role="dialog" aria-modal="true" aria-label={selected.title} onClick={(e) => e.stopPropagation()}>
            <div className="row" style={{ justifyContent: 'space-between', gap: 12, alignItems: 'flex-start' }}>
              <div><h3>{selected.title}</h3><p className="muted">{selected.text}</p></div>
              <button type="button" className="btn secondary sm" onClick={() => setSelected(null)}>סגירה</button>
            </div>
            {selected.kind === 'PDF' && <iframe className="mkt-preview" src={url(selected.file)} title={selected.title} />}
            {(selected.kind === 'PNG' || selected.kind === 'JPG') && <img className="mkt-preview-img" src={url(selected.file)} alt={selected.title} />}
            {selected.kind === 'LINK' && <img className="mkt-preview-img" src={url(`thumbs/${selected.thumb}`)} alt={selected.title} />}
            <div className="mat-actions">
              {selected.web && <Link className="btn sm" to={selected.web}>מילוי ברשת</Link>}
              <a className="btn sm" href={selected.link ?? url(selected.file)} target="_blank" rel="noreferrer">{selected.link ? 'פתיחת האתר' : 'פתיחה מלאה'}</a>
              {!selected.link && <a className="btn secondary sm" href={url(selected.file)} download>הורדה</a>}
              {!selected.noShare ? (
                <>
                  <a className="btn sm" href={`https://wa.me/?text=${encodeURIComponent(shareHref(selected))}`} target="_blank" rel="noreferrer">שליחה בוואטסאפ</a>
                  <button type="button" className="btn secondary sm" onClick={() => void copyText(shareHref(selected))}>העתקת קישור לוואטסאפ</button>
                  <a className="btn secondary sm" href={`${import.meta.env.BASE_URL}s/${selected.share ?? selected.id}/card.jpg`} download={`family-care-${selected.share ?? selected.id}.jpg`}>הורדת הגלויה</a>
                </>
              ) : (
                <button type="button" className="btn secondary sm" onClick={() => void copyText(fileHref(selected.file))}>העתקת קישור</button>
              )}
            </div>
          </div>
        </div>
      )}

      {selectedVideo && (
        <div className="mkt-modal-backdrop" role="presentation" onClick={() => setSelectedVideo(null)}>
          <div className="mkt-modal mkt-modal-video" role="dialog" aria-modal="true" aria-label={selectedVideo.title} onClick={(e) => e.stopPropagation()}>
            <div className="row" style={{ justifyContent: 'space-between', gap: 12, alignItems: 'flex-start' }}>
              <div><h3>{selectedVideo.title}</h3><p className="muted">{selectedVideo.text}</p></div>
              <button type="button" className="btn secondary sm" onClick={() => setSelectedVideo(null)}>סגירה</button>
            </div>
            <video className="mkt-video" src={`${import.meta.env.BASE_URL}${selectedVideo.file}`} poster={`${import.meta.env.BASE_URL}${selectedVideo.poster}`} controls autoPlay playsInline />
            <div className="mat-actions">
              <a className="btn sm" href={`${import.meta.env.BASE_URL}${selectedVideo.file}`} download>הורד סרטון</a>
              <a className="btn secondary sm" href={`https://wa.me/?text=${encodeURIComponent(fileHref(selectedVideo.file))}`} target="_blank" rel="noreferrer">שלח בוואטסאפ</a>
              <button type="button" className="btn secondary sm" onClick={() => void copyText(fileHref(selectedVideo.file), 'קישור הסרטון הועתק')}>העתקת קישור</button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
