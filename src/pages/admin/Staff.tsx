import { useState } from 'react'
import { Link } from 'react-router-dom'
import StaffAvatar from '../../components/StaffAvatar'
import { CompactCard } from '../../components/CompactCard'
import { Badge, Button, Card, CardHead, Icon, Ltr, RowActions, StatCard } from '../../components/ui'
import { useStore } from '../../store/AppStore'
import { useAuth } from '../../store/AuthStore'
import { STAFF_STATUS } from '../../data/model'

export default function Staff() {
  const { staff, openForm, askDelete } = useStore()
  const { role } = useAuth()
  const [openId, setOpenId] = useState<string | null>(null)
  const active = staff.filter((s) => s.status === 'suitable')
  const mins = staff.reduce((a, s) => { const [h, m] = s.hours.split(':').map(Number); return a + (h || 0) * 60 + (m || 0) }, 0)
  const totalHours = `${Math.floor(mins / 60)}:${String(mins % 60).padStart(2, '0')}`
  return (
    <>
      <div className="grid cols-3">
        <StatCard label="מלווים פעילים" figure={active.length} note={`${active.filter((s) => s.role === 'עובדת סוציאלית').length} עו"ס · ${active.filter((s) => s.role.startsWith('סטודנט')).length} סטודנטים · ${active.filter((s) => s.role === 'מלווה אישית').length} מלווים`} />
        <StatCard label="שעות החודש" figure={<Ltr>{totalHours}</Ltr>} note="לפי כניסה ויציאה בפועל" />
        <StatCard label="לפני ראיון" figure={staff.filter((s) => s.status === 'before_interview').length} note="מועמדים שעוד לא רואיינו" />
      </div>

      <Card flush>
        <CardHead title="צוות המלווים"><Button size="sm" icon="plus" onClick={() => openForm('staff')}>מלווה חדש/ה</Button></CardHead>
        <div className="entity-list">
          {staff.map((s) => {
            const st = STAFF_STATUS.find((x) => x.value === s.status)!
            const expanded = openId === s.id
            return (
              <CompactCard key={s.id} badge={st.label} badgeClass={st.tone}
                name={<span className="row" style={{ gap: 8 }}><StaffAvatar name={s.name} photo={s.photo} size={30} /><Link to={`/admin/staff/${s.id}`} aria-label={`דוח חודשי של ${s.name}`}>{s.name}</Link></span>}
                sub={[s.role, s.areas].filter(Boolean).join(' · ')}
                facts={[['זמינות היום', <Badge tone={s.avail[0]}>{s.avail[1]}</Badge>], ['לקוחות קבועים', s.regulars], ['שעות החודש', <Ltr>{s.hours}</Ltr>]]}
                phone={s.phone} expanded={expanded} onToggle={() => setOpenId(expanded ? null : s.id)}>
                <div className="entity-detail">
                  <dl className="lead-facts">
                    {[['תפקיד', s.role], ['אזור עבודה', s.areas], ['שפות', s.langs], ['לקוחות קבועים', s.regulars], ['שעות החודש', s.hours], ['זמינות היום', s.avail[1]], ['חיבור לאפליקציה', s.email ? 'מחובר/ת' : '—']].filter(([, v]) => v && v !== '—').map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
                  </dl>
                  <div className="lead-card-row">
                    <Link className="btn secondary sm" to={`/admin/staff/${s.id}`}>דוח חודשי</Link>
                    <Link className="btn secondary sm" to={`/admin/staff/${s.id}/interview`}>טופס ראיון</Link>
                    {role === 'admin' && <Link className="btn secondary sm" to={`/admin/staff/${s.id}/view-as`}>תצוגה כמלווה</Link>}
                    <span style={{ marginInlineStart: 'auto' }}>
                      <RowActions what={`המלווה ${s.name}`} extra={<><Link className="icon-btn" to={`/admin/staff/${s.id}/interview`} aria-label={`טופס ראיון: ${s.name}`} title="טופס ראיון"><Icon name="document" size={17} /></Link>{role === 'admin' && <Link className="icon-btn" to={`/admin/staff/${s.id}/view-as`} aria-label={`תצוגה כמלווה: ${s.name}`} title="תצוגה כמלווה"><Icon name="eye" size={17} /></Link>}</>} onEdit={() => openForm('staff', { id: s.id })} onDelete={() => askDelete('staff', s.id)} />
                    </span>
                  </div>
                </div>
              </CompactCard>
            )
          })}
        </div>
      </Card>
    </>
  )
}
