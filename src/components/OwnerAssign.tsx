/** מטפל (Alon 29.12.2026, variant A): one owner field — אלון (default) / רועי /
 *  שנינו — in Family Care turquoise, so green/orange/red stay for status and
 *  the follow-up traffic light. Closed card: clean for Alon (small "+ שייך"),
 *  turquoise chip only when Roy is involved; one click cycles אלון←רועי←שנינו.
 *  Open card: segmented control. Filter with counts: הכול/אלון/רועי/שנינו. */
export type Owner = 'alon' | 'roy' | 'both'
export type OwnerFilter = 'all' | Owner

export const OWNERS: { value: Owner; label: string }[] = [
  { value: 'alon', label: 'אלון' },
  { value: 'roy', label: 'רועי' },
  { value: 'both', label: 'שנינו' },
]

/** Owner from a DB row; falls back to the old roy boolean before migration 0058. */
export const ownerOf = (r: { owner?: string | null; roy?: boolean | null }): Owner =>
  r.owner === 'roy' || r.owner === 'both' ? r.owner : r.roy ? 'roy' : 'alon'

export const nextOwner = (o: Owner): Owner => (o === 'alon' ? 'roy' : o === 'roy' ? 'both' : 'alon')

const chipText = (o: Owner) => (o === 'roy' ? 'בטיפול רועי' : o === 'both' ? 'אלון + רועי' : '+ שייך')
const ownerText = (o: Owner) => (o === 'roy' ? 'בטיפול רועי' : o === 'both' ? 'בטיפול אלון ורועי' : 'בטיפול אלון')

export function OwnerChip({ owner, name, onCycle }: { owner: Owner; name: string; onCycle: () => void }) {
  const next = nextOwner(owner)
  return (
    <button type="button" className={`owner-chip ${owner}`}
      aria-label={`${name} ${ownerText(owner)}. לחיצה מעבירה ל${ownerText(next)}`}
      title={`מטפל: ${OWNERS.find((x) => x.value === owner)?.label} · לחיצה מעבירה ל${OWNERS.find((x) => x.value === next)?.label}`}
      onClick={(e) => { e.stopPropagation(); onCycle() }}>
      {chipText(owner)}
    </button>
  )
}

export function OwnerControl({ owner, name, onChange }: { owner: Owner; name: string; onChange: (o: Owner) => void }) {
  return (
    <div className="owner-control">
      <span className="owner-control-label">מטפל</span>
      <div className="owner-seg" role="group" aria-label={`מטפל של ${name}`}>
        {OWNERS.map((x) => (
          <button key={x.value} type="button" className={owner === x.value ? 'active' : ''}
            aria-pressed={owner === x.value} onClick={() => onChange(x.value)}>
            {x.label}
          </button>
        ))}
      </div>
    </div>
  )
}

export function OwnerFilterChips({ value, counts, onChange, chipClass = 'chip' }: {
  value: OwnerFilter; counts: Record<OwnerFilter, number>
  onChange: (v: OwnerFilter) => void; chipClass?: string
}) {
  const opts: { value: OwnerFilter; label: string }[] = [
    { value: 'all', label: 'הכול' }, ...OWNERS,
  ]
  return (
    <div className="owner-filter" role="group" aria-label="סינון לפי מטפל">
      <span className="owner-filter-label">מטפל:</span>
      {opts.map((x) => (
        <button key={x.value} type="button" className={`${chipClass} owner-filter-chip ${value === x.value ? 'active' : ''}`}
          aria-pressed={value === x.value} onClick={() => onChange(x.value)}>
          {x.label} <b>{counts[x.value]}</b>
        </button>
      ))}
    </div>
  )
}

export const ownerCounts = <T,>(rows: T[], get: (r: T) => Owner): Record<OwnerFilter, number> => {
  const c: Record<OwnerFilter, number> = { all: rows.length, alon: 0, roy: 0, both: 0 }
  for (const r of rows) c[get(r)] += 1
  return c
}
