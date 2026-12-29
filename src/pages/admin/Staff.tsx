import { useState } from 'react'
import { Link } from 'react-router-dom'
import StaffAvatar from '../../components/StaffAvatar'
import { CompactCard } from '../../components/CompactCard'
import { Badge, Button, Card, CardHead, Icon, Ltr, RowActions, StatCard } from '../../components/ui'
import { useStore } from '../../store/AppStore'
import { useAuth } from '../../store/AuthStore'
import { STAFF_STATUS, type Staff as StaffMember } from '../../data/model'

export default function Staff() {
  const { staff, openForm, askDelete, setStaffStatus } = useStore()
  const { role } = useAuth()
  const [openId, setOpenId] = useState<string | null>(null)
  const active = staff.filter((s) => s.status === 'suitable')
  // Not suitable (Alon 29.12 22:22): bottom, one narrow red row, like
  // not-relevant leads. Marking/returning is one click, nothing deleted.
  const regular = staff.filter((s) => s.status !== 'unsuitable')
  const unsuitable = staff.filter((s) => s.status === 'unsuitable')
  const mins = staff.reduce((a, s) => { const [h, m] = s.hours.split(':').map(Number); return a + (h || 0) * 60 + (m || 0) }, 0)
  const totalHours = `${Math.floor(mins / 60)}:${String(mins % 60).padStart(2, '0')}`

  const detail = (s: StaffMember) => (
    <div className="entity-detail">
      <dl className="lead-facts">
        {[['תפקיד', s.role], ['אזור עבודה', s.areas], ['שפות', s.langs], ['לקוחות קבועים', s.regulars], ['שעות החודש', s.hours], ['זמינות היום', s.avail[1]], ['חיבור לאפליקציה', s.email ? 'מחובר/ת' : '—']].filter(([, v]) => v && v !== '—').map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
      </dl>
      <div className="lead-card-row">
        <Link className="btn secondary sm" to={`/admin/staff/${s.id}`}>דוח חודשי</Link>
        <Link className="btn secondary sm" to={`/admin/staff/${s.id}/interview`}>טופס ראיון</Link>
        {role === 'admin' && <Link className="btn secondary sm" to={`/admin/staff/${s.id}/view-as`}>תצוגה כמלווה</Link>}
        {s.status === 'unsuitable'
          ? <Button size="sm" onClick={() => void setStaffStatus(s.id, 'before_interview')}>החזרה לתהליך</Button>
          : <Button size="sm" variant="secondary" onClick={() => void setStaffStatus(s.id, 'unsuitable')}>סמן לא מתאים</Button>}
        <span style={{ marginInlineStart: 'auto' }}>
          <RowActions what={`המלווה ${s.name}`} extra={<><Link className="icon-btn" to={`/admin/staff/${s.id}/interview`} aria-label={`טופס ראיון: ${s.name}`} title="טופס ראיון"><Icon name="document" size={17} /></Link>{role === 'admin' && <Link className="icon-btn" to={`/admin/staff/${s.id}/view-as`} aria-label={`תצוגה כמלווה: ${s.name}`} title="תצוגה כמלווה"><Icon name="eye" size={17} /></Link>}</>} onEdit={() => openForm('staff', { id: s.id })} onDelete={() => askDelete('staff', s.id)} />
        </span>
      </div>
    </div>
  )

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
          {regular.map((s) => {
            const st = STAFF_STATUS.find((x) => x.value === s.status)!
            const expanded = openId === s.id
            return (
              <CompactCard key={s.id} badge={st.label} badgeClass={st.tone}
                name={<span className="row" style={{ gap: 8 }}><StaffAvatar name={s.name} photo={s.photo} size={30} /><Link to={`/admin/staff/${s.id}`} aria-label={`דוח חודשי של ${s.name}`}>{s.name}</Link></span>}
                sub={[s.role, s.areas].filter(Boolean).join(' · ')}
                facts={[['זמינות היום', <Badge tone={s.avail[0]}>{s.avail[1]}</Badge>], ['לקוחות קבועים', s.regulars], ['שעות החודש', <Ltr>{s.hours}</Ltr>]]}
                phone={s.phone} expanded={expanded} onToggle={() => setOpenId(expanded ? null : s.id)}>
                {detail(s)}
              </CompactCard>
            )
          })}

          {unsuitable.length > 0 && <h3 className="lead-group-head tone-irrelevant">לא מתאים ({unsuitable.length})</h3>}
          {unsuitable.map((s) => {
            const expanded = openId === s.id
            return (
              <article key={s.id} className="lead-card tone-irrelevant lead-irrelevant-row">
                <span className="lead-badge not_relevant">לא מתאים</span>
                <span className="lead-irrelevant-name">{s.name}</span>
                <span className="lead-irrelevant-reason">{[s.role, s.areas].filter(Boolean).join(' · ')}</span>
                {s.phone && <a className="lead-irrelevant-phone" href={`tel:${s.phone}`}>{s.phone}</a>}
                <span className="lead-irrelevant-actions">
                  <button type="button" className="lead-expand" onClick={() => void setStaffStatus(s.id, 'before_interview')}>החזרה</button>
                  <button type="button" className="lead-expand" aria-expanded={expanded} onClick={() => setOpenId(expanded ? null : s.id)}>{expanded ? 'סגור ▴' : 'הרחב ▾'}</button>
                </span>
                {expanded && <div style={{ flexBasis: '100%' }}>{detail(s)}</div>}
              </article>
            )
          })}
        </div>
      </Card>
    </>
  )
}
