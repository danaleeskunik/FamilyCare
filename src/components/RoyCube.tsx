/** Roy marker (Alon 29.12.2026): same size as the status badge beside it.
 *  Transparent = not Roy's, light-green filled = Roy handles it. Click toggles. */
export default function RoyCube({ on, onToggle, name }: { on: boolean; onToggle: () => void; name: string }) {
  return (
    <button type="button" className={`roy-cube ${on ? 'on' : ''}`} aria-pressed={on}
      aria-label={on ? `${name} בטיפול רועי. לחיצה מבטלת` : `${name} לא בטיפול רועי. לחיצה מסמנת שרועי מטפל`}
      title={on ? 'רועי מטפל · לחיצה מבטלת' : 'לחיצה מסמנת שרועי מטפל'}
      onClick={(e) => { e.stopPropagation(); onToggle() }}>
      רועי{on ? ' ✓' : ''}
    </button>
  )
}
