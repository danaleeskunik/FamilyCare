import { Link } from 'react-router-dom'
import StaffAvatar from '../../components/StaffAvatar'
import { Badge, Button, Card, CardHead, Icon, Ltr, RowActions, StatCard } from '../../components/ui'
import { useStore } from '../../store/AppStore'
import { useAuth } from '../../store/AuthStore'
import { STAFF_STATUS } from '../../data/model'

export default function Staff() {
  const { staff, openForm, askDelete } = useStore()
  const { role } = useAuth()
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
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>מלווה</th><th>סטטוס</th><th>תפקיד</th><th>אזורים</th><th>שפות</th><th>לקוחות קבועים</th><th>שעות החודש</th><th>זמינות היום</th><th><span className="sr-only">פעולות</span></th></tr>
            </thead>
            <tbody>
              {staff.map((s) => (
                <tr key={s.id}>
                  <td className="name"><div className="row" style={{ gap: 10 }}><StaffAvatar name={s.name} photo={s.photo} /><div><Link to={`/admin/staff/${s.id}`} aria-label={`דוח חודשי של ${s.name}`}>{s.name}</Link>{s.email && <div className="card-meta">מחובר/ת לאפליקציה</div>}</div></div></td>
                  <td>{(() => { const st = STAFF_STATUS.find((x) => x.value === s.status)!; return <Badge tone={st.tone}>{st.label}</Badge> })()}</td>
                  <td>{s.role}</td>
                  <td>{s.areas}</td>
                  <td>{s.langs}</td>
                  <td>{s.regulars}</td>
                  <td><Ltr>{s.hours}</Ltr></td>
                  <td><Badge tone={s.avail[0]}>{s.avail[1]}</Badge></td>
                  <td><RowActions what={`המלווה ${s.name}`} extra={<><Link className="icon-btn" to={`/admin/staff/${s.id}/interview`} aria-label={`טופס ראיון: ${s.name}`} title="טופס ראיון"><Icon name="document" size={17} /></Link>{role === 'admin' && <Link className="icon-btn" to={`/admin/staff/${s.id}/view-as`} aria-label={`תצוגה כמלווה: ${s.name}`} title="תצוגה כמלווה"><Icon name="eye" size={17} /></Link>}</>} onEdit={() => openForm('staff', { id: s.id })} onDelete={() => askDelete('staff', s.id)} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  )
}
