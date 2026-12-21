import { useEffect, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button, Card } from '../components/ui'
import { TextField } from '../components/Fields'
import { supabase } from '../lib/supabase'

export default function ResetPassword() {
  const nav = useNavigate()
  const [ready, setReady] = useState(false)
  const [password, setPassword] = useState('')
  const [again, setAgain] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    // The recovery link lands here with the session in the URL; supabase-js picks it up.
    supabase.auth.getSession().then(({ data }) => setReady(!!data.session))
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setReady(!!s))
    return () => sub.subscription.unsubscribe()
  }, [])

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (password.length < 8) { setError('הסיסמה צריכה להיות לפחות 8 תווים'); return }
    if (password !== again) { setError('הסיסמאות לא זהות'); return }
    setBusy(true)
    const { error } = await supabase.auth.updateUser({ password })
    setBusy(false)
    if (error) { setError('לא הצלחנו לקבוע סיסמה. נסו שוב מהקישור החדש ביותר במייל.'); return }
    nav('/admin', { replace: true })
  }

  return (
    <main id="main" style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 16, background: 'var(--brand-header)' }}>
      <Card size="lg" style={{ width: 'min(400px, 100%)' }}>
        <div className="row" style={{ justifyContent: 'center', marginBottom: 16, background: 'var(--brand-header)', borderRadius: 12, padding: 12 }}>
          <img src={`${import.meta.env.BASE_URL}brand/logo-white.png`} height={44} alt="Family Care — always with you" />
        </div>
        <h1 style={{ font: '800 20px var(--font-ui)', marginBottom: 14 }}>קביעת סיסמה חדשה</h1>
        {ready ? (
          <form onSubmit={submit} noValidate className="stack" style={{ gap: 14 }}>
            <TextField label="סיסמה חדשה" type="password" autoComplete="new-password" dir="ltr" value={password} onChange={(e) => setPassword(e.target.value)} />
            <TextField label="שוב הסיסמה" type="password" autoComplete="new-password" dir="ltr" value={again} onChange={(e) => setAgain(e.target.value)} />
            {error && <div className="err" role="alert" style={{ color: 'var(--danger)', font: '600 13px var(--font-ui)' }}>{error}</div>}
            <Button type="submit" size="lg" disabled={busy}>{busy ? 'שומר…' : 'קביעת סיסמה וכניסה'}</Button>
          </form>
        ) : (
          <p className="muted">הקישור לא תקף או שפג תוקפו. פתחו את המייל החדש ביותר ולחצו על הקישור שבו.</p>
        )}
      </Card>
    </main>
  )
}
