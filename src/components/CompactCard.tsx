import { useCallback, useRef, useState, type ReactNode } from 'react'
import { Ltr } from './ui'

/** Shared compact card, same design language as Leads (Alon 29.12 22:17):
    status badge + name 20px + one line of key facts, phone / pale WhatsApp
    pills, expand for the full detail. Used by Todos, Staff and Clients. */
/** Alon 31.12.2026 (mockup v2 approved): opening an entity shows ONLY that
 *  entity on the page; closing returns to the list at the same scroll place,
 *  with the same search/filter (page state is untouched). */
export function useSingleOpen(initial: string | null = null) {
  const [openId, setOpenId] = useState<string | null>(initial)
  const scrollY = useRef(0)
  const open = useCallback((id: string) => {
    scrollY.current = window.scrollY
    setOpenId(id)
    requestAnimationFrame(() => window.scrollTo({ top: 0 }))
  }, [])
  const close = useCallback(() => {
    setOpenId(null)
    const y = scrollY.current
    requestAnimationFrame(() => requestAnimationFrame(() => window.scrollTo({ top: y })))
  }, [])
  const toggle = useCallback((id: string) => {
    setOpenId((cur) => {
      if (cur === id) {
        const y = scrollY.current
        requestAnimationFrame(() => requestAnimationFrame(() => window.scrollTo({ top: y })))
        return null
      }
      scrollY.current = window.scrollY
      requestAnimationFrame(() => window.scrollTo({ top: 0 }))
      return id
    })
  }, [])
  return { openId, setOpenId, open, close, toggle }
}

/** Bottom close bar on an open entity (mockup v2): no need to scroll back up. */
export function CloseToList({ onClose }: { onClose: () => void }) {
  return <button type="button" className="close-to-list" onClick={onClose}>סגור וחזרה לרשימה</button>
}

export function waNumber(phone: string | null | undefined): string | null {
  const d = (phone ?? '').replace(/\D/g, '')
  if (d.startsWith('972') && d.length >= 11) return d
  if (d.startsWith('0') && d.length >= 9) return `972${d.slice(1)}`
  return null
}

export function PhonePills({ phone }: { phone?: string | null }) {
  if (!phone) return null
  const wa = waNumber(phone)
  return (
    <span className="lead-pills">
      <a className="lead-pill" href={`tel:${phone.replace(/[^\d+]/g, '')}`}><Ltr>{phone}</Ltr></a>
      {wa && <a className="lead-pill wa" href={`https://wa.me/${wa}`} target="_blank" rel="noreferrer">WhatsApp {phone}</a>}
    </span>
  )
}

export function CompactCard({ badge, badgeClass, name, facts, phone, expanded, onToggle, toneClass, children, actions }: {
  badge?: ReactNode
  badgeClass?: string
  name: ReactNode
  facts?: [string, ReactNode][]
  phone?: string | null
  expanded: boolean
  onToggle: () => void
  toneClass?: string
  children?: ReactNode
  actions?: ReactNode
}) {
  const shown = (facts ?? []).filter(([, v]) => v !== null && v !== undefined && v !== '' && v !== '—')
  return (
    <article className={`lead lead-card compact-card entity-compact ${toneClass ?? ''}`}>
      <div className="lead-card-head">
        {badge && <span className="lead-badge-row"><span className={`lead-badge ${badgeClass ?? ''}`}>{badge}</span></span>}
        <strong className="lead-name">{name}</strong>
        {shown.length > 0 && (
          <dl className="lead-facts">
            {shown.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
          </dl>
        )}
      </div>
      <div className="lead-card-row">
        <button type="button" className={`lead-expand entity-toggle${expanded ? ' is-open' : ''}`} aria-expanded={expanded} onClick={onToggle}>
          {expanded ? 'סגור' : 'הרחבה'}
        </button>
        {actions}
        <PhonePills phone={phone} />
      </div>
      {expanded && <>{children}<CloseToList onClose={onToggle} /></>}
    </article>
  )
}
