import { useState } from 'react'
import StaffAvatar from '../../components/StaffAvatar'
import { Link } from 'react-router-dom'
import { Button, Card, CardHead, Ltr, RowActions, StatCard } from '../../components/ui'
import { CompactCard } from '../../components/CompactCard'
import { useStore } from '../../store/AppStore'
import { supabase } from '../../lib/supabase'
import { PLAN_RATES, usePrices } from '../../data/pricing'

type Row = Record<string, unknown>
const csvCell = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`

/** Downloads the client list as a CSV (for importing into the invoicing software). The payer is the person who orders the service. */
async function exportClientsCsv(): Promise<number> {
  const { data, error } = await supabase.from('clients').select('full_name, phone, address, plan_id, status, regions(name), family_contacts(full_name, phone, is_orderer)').order('full_name')
  if (error) throw error
  const head = ['שם משלם (מזמין/ה)', 'שם לקוח/ה', 'ת.ז. / ח.פ.', 'אימייל', 'טלפון', 'כתובת', 'עיר / אזור', 'מסלול', 'דמי מנוי חודשי (₪)']
  const lines = [head.map(csvCell).join(',')]
  for (const r of (data ?? []) as unknown as Row[]) {
    if (r.status === 'ended') continue
    const o = ((r.family_contacts ?? []) as Row[]).find((f) => f.is_orderer)
    const plan = PLAN_RATES.find((p) => p.id === r.plan_id)
    const region = (Array.isArray(r.regions) ? (r.regions[0] as Row | undefined) : (r.regions as Row | null))?.name
    lines.push([o?.full_name ?? r.full_name, r.full_name, '', '', o?.phone ?? r.phone, r.address, region, plan?.name ?? '', plan?.fee ?? ''].map(csvCell).join(','))
  }
  const blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = 'clients-for-invoicing.csv'
  a.click()
  URL.revokeObjectURL(a.href)
  return lines.length - 1
}

function CompanionCell({ id, name }: { id: string | null; name: string }) {
  const { staff } = useStore()
  return <span className="row" style={{ gap: 8 }}><StaffAvatar name={name} photo={staff.find((x) => x.id === id)?.photo ?? null} size={30} />{name}</span>
}

export default function Clients() {
  usePrices()
  const { clients, openForm, askDelete, notify } = useStore()
  const exportCsv = () => exportClientsCsv().then((n) => notify(`יוצאו ${n} לקוחות. ת.ז. ואימייל של המשלם צריך להשלים ידנית.`)).catch(() => notify('לא הצלחנו לייצא את הרשימה.'))
  const usage = clients.map((c) => c.used.split('/').map((x) => parseFloat(x))).filter(([u, t]) => t > 0 && !Number.isNaN(u))
  const quota = usage.length ? Math.round((usage.reduce((a, [u, t]) => a + u / t, 0) / usage.length) * 100) : null
  const [q, setQ] = useState('')
  const [openId, setOpenId] = useState<string | null>(null)
  const rows = clients.filter((c) => [c.name, c.area, c.plan[1]].some((s) => s.includes(q.trim())))

  return (
    <>
      <div className="grid cols-2">
        <StatCard label="לקוחות פעילים" figure={clients.length} note="יעד שנתיים: 100 משפחות" />
        <StatCard label="ניצול מכסה ממוצע" figure={quota === null ? '—' : `${quota}%`} note="מהמפגשים שבמסלול נוצלו החודש" />
      </div>

      <Card flush>
        <CardHead title="כל הלקוחות">
          <input className="search" placeholder="חיפוש לפי שם, אזור או מסלול" aria-label="חיפוש לקוחות" value={q} onChange={(e) => setQ(e.target.value)} />
          <Button size="sm" variant="secondary" onClick={exportCsv}>ייצוא CSV</Button>
          <Link className="btn secondary sm" to="/admin/questionnaire">מילוי שאלון</Link>
          <Button size="sm" icon="plus" onClick={() => openForm('client')}>לקוח/ה חדש/ה</Button>
        </CardHead>
        <div className="entity-list">
          {rows.map((c) => {
            const expanded = openId === c.id
            return (
              <CompactCard key={c.id} badge={c.plan[1]} badgeClass={c.plan[0]}
                name={<Link to={`/admin/clients/${c.id}`}>{c.name}</Link>}
                sub={[c.age ? `גיל ${c.age}` : '', c.area].filter(Boolean).join(' · ')}
                facts={[['מלווה קבוע/ה', c.companion ? <CompanionCell id={c.companionId} name={c.companion} /> : <span style={{ color: 'var(--danger)', fontWeight: 600 }}>אין מלווה קבועה</span>], ['מפגשים', <Ltr>{c.used}</Ltr>], ['הביקור הבא', c.next]]}
                phone={c.phone} expanded={expanded} onToggle={() => setOpenId(expanded ? null : c.id)}>
                <div className="entity-detail">
                  <dl className="lead-facts">
                    {[['גיל', c.age || ''], ['מקום מגורים', c.area], ['מסלול', c.plan[1]], ['מפגשים', c.used], ['מלווה קבוע/ה', c.companion ?? 'אין מלווה קבועה'], ['מזמין/ת השירות', c.orderer], ['הביקור הבא', c.next]].filter(([, v]) => v && v !== '—').map(([k, v]) => <div key={String(k)}><dt>{k}</dt><dd>{v}</dd></div>)}
                  </dl>
                  <div className="lead-card-row">
                    <Link className="btn secondary sm" to={`/admin/clients/${c.id}`}>תיק לקוח</Link>
                    <span style={{ marginInlineStart: 'auto' }}><RowActions what={`הלקוח/ה ${c.name}`} onEdit={() => openForm('client', { id: c.id })} onDelete={() => askDelete('client', c.id)} /></span>
                  </div>
                </div>
              </CompactCard>
            )
          })}
          {rows.length === 0 && <p className="muted">לא נמצאו לקוחות. אפשר לנסות שם אחר או להוסיף לקוח/ה חדש/ה.</p>}
        </div>
      </Card>
    </>
  )
}
