import { Link } from 'react-router-dom'
import { useMemo, useState } from 'react'
import { Badge, Button, Callout, Card, RowActions, StatCard, money } from '../../components/ui'
import { OwnerChip, OwnerControl, OwnerFilterChips, nextOwner, ownerCounts, type Owner, type OwnerFilter } from '../../components/OwnerAssign'
import { HOME_SUB_TRADES, VENDOR_CATEGORIES, vendorCategoryLabel, type Vendor, type VendorCategory } from '../../data/model'
import { supabase } from '../../lib/supabase'
import { useStore } from '../../store/AppStore'
import { useAuth } from '../../store/AuthStore'

/** ספקים לפי קטגוריות (Alon 29.12.2026): category filters with counts like
 *  bizdev families, home sub-trades, owner filter, recommended (★) first,
 *  then rating, frozen (expired licence/insurance) last in red. */
export default function Vendors() {
  const { vendors, openForm, askDelete, notify, reload } = useStore()
  const { isRoy } = useAuth()
  const [q, setQ] = useState('')
  const [cat, setCat] = useState<'all' | VendorCategory>('all')
  const [sub, setSub] = useState('all')
  const [ownerFilter, setOwnerFilter] = useState<OwnerFilter>('all')
  const [openId, setOpenId] = useState<string | null>(null)
  const [over, setOver] = useState<Record<string, Partial<Vendor>>>({})
  const rows0 = useMemo(() => vendors.map((v) => ({ ...v, ...over[v.id] })), [vendors, over])

  const frozen = rows0.filter((v) => v.licBad).length
  const rated = rows0.map((v) => Number(v.rating)).filter((n) => !Number.isNaN(n))
  const avg = rated.length ? (rated.reduce((a, b) => a + b, 0) / rated.length).toFixed(1) : '—'
  const catCount = (c: VendorCategory) => rows0.filter((v) => v.category === c).length
  const homeRows = rows0.filter((v) => v.category === 'home')
  const subCount = (s: string) => homeRows.filter((v) => (v.subTrade || 'אחר') === s).length

  const patch = async (v: Vendor, p: Partial<Vendor>, db: Record<string, unknown>, failMsg: string) => {
    setOver((cur) => ({ ...cur, [v.id]: { ...cur[v.id], ...p } }))
    const { error } = await supabase.from('vendors').update(db).eq('id', v.id)
    if (error) {
      setOver((cur) => { const n = { ...cur }; delete n[v.id]; return n })
      notify(failMsg)
    } else reload()
  }
  const setOwner = (v: Vendor, owner: Owner) => patch(v, { owner }, { owner }, 'שיוך מטפל יעבוד אחרי עדכון מערכת קצר.')
  const setRecommended = (v: Vendor) => patch(v, { recommended: !v.recommended }, { recommended: !v.recommended }, 'סימון מומלץ יעבוד אחרי עדכון מערכת קצר.')

  const ratingNum = (v: Vendor) => { const n = Number(v.rating); return Number.isNaN(n) ? -1 : n }
  const rows = rows0
    .filter((v) => (cat === 'all' || v.category === cat)
      && (cat !== 'home' || sub === 'all' || (v.subTrade || 'אחר') === sub)
      && (ownerFilter === 'all' || v.owner === ownerFilter)
      && (!q.trim() || [v.name, v.field, v.area, vendorCategoryLabel(v.category), v.subTrade].some((s) => s.includes(q.trim()))))
    .sort((a, b) => Number(a.licBad) - Number(b.licBad)
      || (isRoy ? Number(a.owner === 'alon') - Number(b.owner === 'alon') : 0)
      || Number(b.recommended) - Number(a.recommended)
      || ratingNum(b) - ratingNum(a)
      || a.name.localeCompare(b.name, 'he'))

  const wa = (phone: string) => `https://wa.me/${phone.replace(/\D/g, '').replace(/^0/, '972')}`

  return (
    <>
      <div className="grid cols-3">
        <StatCard label="ספקים מאושרים" figure={rows0.length} note={`ב-${new Set(rows0.map((v) => v.category)).size} קטגוריות`} />
        <StatCard label="רישיון או ביטוח שפג" figure={frozen} note="מוקפאים עד חידוש" color="var(--danger)" />
        <StatCard label="דירוג ממוצע" figure={avg} note={`מ-${rated.length} ספקים עם דירוג`} />
      </div>

      {frozen > 0 && (
        <Callout tone="warning" title="בקרת רישיונות">
          {rows0.filter((v) => v.licBad).map((v) => `${v.name} (${v.lic})`).join(' · ')} — מוקפאים ולא נשלחים ללקוחות עד חידוש.
        </Callout>
      )}

      <div className="biz-families" role="group" aria-label="סינון לפי קטגוריה">
        <button type="button" className={`biz-family-chip${cat === 'all' ? ' active' : ''}`} aria-pressed={cat === 'all'} onClick={() => { setCat('all'); setSub('all') }}>
          הכול <b>{rows0.length}</b>
        </button>
        {VENDOR_CATEGORIES.map((c) => (
          <button key={c.value} type="button" className={`biz-family-chip${cat === c.value ? ' active' : ''}`} aria-pressed={cat === c.value}
            onClick={() => { setCat(c.value); setSub('all') }}>
            {c.label} <b>{catCount(c.value)}</b>
          </button>
        ))}
      </div>

      {cat === 'home' && (
        <div className="biz-families" role="group" aria-label="סינון לפי תת־מקצוע באחזקת הבית">
          <button type="button" className={`chip${sub === 'all' ? ' active' : ''}`} aria-pressed={sub === 'all'} onClick={() => setSub('all')}>הכול <b>{homeRows.length}</b></button>
          {HOME_SUB_TRADES.map((s) => (
            <button key={s} type="button" className={`chip${sub === s ? ' active' : ''}`} aria-pressed={sub === s} onClick={() => setSub(s)}>
              {s}{subCount(s) > 0 && <> <b>{subCount(s)}</b></>}
            </button>
          ))}
        </div>
      )}

      <div className="row" style={{ gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
        <OwnerFilterChips value={ownerFilter} counts={ownerCounts(rows0, (v) => v.owner)} onChange={setOwnerFilter} />
        <input className="search" placeholder="חיפוש שם, מקצוע או אזור…" aria-label="חיפוש ספקים" value={q} onChange={(e) => setQ(e.target.value)} style={{ flex: 1, minWidth: 200 }} />
        <Button size="sm" icon="plus" onClick={() => openForm('vendor')}>ספק חדש</Button>
      </div>

      <h2 className="biz-family-head">
        {cat === 'all' ? 'כל הספקים' : vendorCategoryLabel(cat)}{cat === 'home' && sub !== 'all' ? ` · ${sub}` : ''} <span>{rows.length}</span>
      </h2>
      <div className="muted">מומלץ ★ קודם, אחר כך דירוג · מוקפא בגלל רישיון/ביטוח יורד למטה באדום</div>

      <div className="stack" style={{ gap: 12 }}>
        {rows.map((v) => {
          const open = openId === v.id
          return (
            <Card key={v.id} className="lead-card" style={v.licBad ? { borderColor: '#d92d20', background: '#fff1f0' } : undefined}>
              <div className="lead-badge-row">
                <span className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                  {v.recommended && <Badge tone="orange">★ מומלץ{v.rating !== '—' ? ` ${v.rating}` : ''}</Badge>}
                  {!v.recommended && v.rating !== '—' && <Badge tone="neutral">★ {v.rating}</Badge>}
                  <Badge tone={v.status[0]}>{v.licBad ? `מוקפא — ${v.lic}` : v.status[1]}</Badge>
                  <OwnerChip owner={v.owner} name={v.name} onCycle={() => setOwner(v, nextOwner(v.owner))} />
                </span>
                <RowActions what={`הספק ${v.name}`} onEdit={() => openForm('vendor', { id: v.id })} onDelete={() => askDelete('vendor', v.id)} />
              </div>
              <button type="button" className="vendor-card-main" aria-expanded={open} onClick={() => setOpenId(open ? null : v.id)}>
                <span className="lead-name">{v.name}</span>
                <span className="muted">
                  {vendorCategoryLabel(v.category)}{v.subTrade ? ` · ${v.subTrade}` : ''}{v.field && v.field !== v.subTrade ? ` · ${v.field}` : ''}
                  {v.area ? ` · ${v.area}` : ''}{v.phone ? ` · ${v.phone}` : ''}
                </span>
                {v.price && <span className="vendor-price">{v.price}</span>}
              </button>
              {open && (
                <div className="stack" style={{ gap: 10 }}>
                  <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                    {v.phone && <a className="chip" href={`tel:${v.phone}`}>{v.phone}</a>}
                    {v.phone && <a className="chip" href={wa(v.phone)} target="_blank" rel="noreferrer">WhatsApp</a>}
                    {v.email && <a className="chip" href={`mailto:${v.email}`}>מייל</a>}
                    {v.website && <a className="chip" href={v.website} target="_blank" rel="noreferrer">אתר</a>}
                    <Link className="chip" to={`/admin/vendors/${v.id}`}>תיק הספק</Link>
                  </div>
                  {v.price && <div><b>מחירון מוסכם:</b> {v.price}</div>}
                  <div className="muted" style={v.licBad ? { color: 'var(--danger)', fontWeight: 700 } : undefined}>
                    רישיון / ביטוח: {v.lic}{v.since ? ` · איתנו מ-${v.since.slice(0, 4)}` : ''}
                  </div>
                  {v.notes && <div>הערות: {v.notes}</div>}
                  <div className="row" style={{ gap: 16, flexWrap: 'wrap', alignItems: 'center' }}>
                    <OwnerControl owner={v.owner} name={v.name} onChange={(o) => setOwner(v, o)} />
                    <button type="button" className={`chip${v.recommended ? ' active' : ''}`} aria-pressed={v.recommended} onClick={() => setRecommended(v)}>
                      ★ מומלץ
                    </button>
                  </div>
                </div>
              )}
            </Card>
          )
        })}
        {rows.length === 0 && <Card><div className="muted">לא נמצאו ספקים. אפשר לנסות קטגוריה אחרת או להוסיף ספק חדש.</div></Card>}
      </div>

      <div className="grid cols-2" style={{ alignItems: 'start' }}>
        <Card>
          <div className="card-title" style={{ marginBottom: 6 }}>איך מחושב החיוב ללקוח</div>
          <div className="kv"><span>עלות בעל המקצוע</span><span className="v">{money(1000)}</span></div>
          <div className="kv faint"><span>תוספת זמינות 10%</span><span className="v">{money(100)}</span></div>
          <div className="kv faint"><span>דמי ניהול 10%</span><span className="v">{money(110)}</span></div>
          <div className="kv"><span>ליווי נציג — שעה ראשונה {money(300)} + נוספת {money(250)}</span><span className="v">{money(550)}</span></div>
          <div className="kv total"><span>סה"כ ללקוח</span><span className="v">{money(1760)}</span></div>
        </Card>
      </div>
    </>
  )
}
