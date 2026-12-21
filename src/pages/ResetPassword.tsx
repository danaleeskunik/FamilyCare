import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button, Card } from '../components/ui'
import { TextField } from '../components/Fields'
import { supabase } from '../lib/supabase'

type Phase = 'checking' | 'ready' | 'invalid'

export default function ResetPassword() {
  const nav = useNavigate()
  const [phase, setPhase] = useState<Phase>('checking')
  const [detail, setDetail] = useState<string | null>(null)
  const [password, setPassword] = useState('')
  const [again, setAgain] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const tried = useRef(false)

  useEffect(() => {
    if (tried.current) return
    tried.current = true
    let alive = true
    // Terminal once decided: a late event must not flip ready <-> invalid
    // (that flip was the "fields flash, then locked" behaviour).
    let settled = false
    const ready = () => { if (alive && !settled) { settled = true; setPhase('ready') } }
    const invalid = (msg?: string) => { if (alive && !settled) { settled = true; setPhase('invalid'); if (msg) setDetail(msg) } }

    // Parse the recovery link ourselves instead of relying only on
    // supabase-js auto-detection: a rate-limited or slow first request
    // used to leave this page showing "invalid link" for a fresh link.
    const hash = new URLSearchParams(location.hash.replace(/^#/, ''))
    const query = new URLSearchParams(location.search)
    const errDesc = hash.get('error_description') || query.get('error_description')
    const accessToken = hash.get('access_token')
    const refreshToken = hash.get('refresh_token')
    const code = query.get('code')
    const tokenHash = query.get('token_hash')

    // If the URL carries recovery/error params, only the explicit check
    // below may decide. An INITIAL_SESSION from an older stored session
    // used to show the fields for a second before the expired-link error
    // replaced them. With no params (already signed in, setting a personal
    // password), an existing session is exactly what makes this page ready.
    const hasLinkParams = !!(accessToken || code || tokenHash || errDesc)
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (!session) return
      if (event === 'PASSWORD_RECOVERY') ready()
      else if (!hasLinkParams && (event === 'SIGNED_IN' || event === 'INITIAL_SESSION')) ready()
    })

    void (async () => {
      try {
        if (errDesc) { invalid(errDesc); return }
        if (accessToken && refreshToken) {
          const { error } = await supabase.auth.setSession({ access_token: accessToken, refresh_token: refreshToken })
          if (!error) { ready(); return }
          invalid(error.message)
          return
        }
        if (code) {
          const { error } = await supabase.auth.exchangeCodeForSession(code)
          if (!error) { ready(); return }
          invalid(error.message)
          return
        }
        if (tokenHash) {
          const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: 'recovery' })
          if (!error) { ready(); return }
          invalid(error.message)
          return
        }
        // No tokens in the URL: maybe auto-detection already stored a session.
        for (let i = 0; i < 10 && alive; i++) {
          const { data } = await supabase.auth.getSession()
          if (data.session) { ready(); return }
          await new Promise((r) => setTimeout(r, 800))
        }
        invalid()
      } catch (e) {
        invalid(e instanceof Error ? e.message : undefined)
      }
    })()

    return () => { alive = false; sub.subscription.unsubscribe() }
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
        {phase === 'checking' ? (
          <p className="muted">בודק את הקישור…</p>
        ) : phase === 'ready' ? (
          <form onSubmit={submit} noValidate className="stack" style={{ gap: 14 }}>
            <TextField label="סיסמה חדשה" type="password" autoComplete="new-password" dir="ltr" value={password} onChange={(e) => setPassword(e.target.value)} />
            <TextField label="שוב הסיסמה" type="password" autoComplete="new-password" dir="ltr" value={again} onChange={(e) => setAgain(e.target.value)} />
            {error && <div className="err" role="alert" style={{ color: 'var(--danger)', font: '600 13px var(--font-ui)' }}>{error}</div>}
            <Button type="submit" size="lg" disabled={busy}>{busy ? 'שומר…' : 'קביעת סיסמה וכניסה'}</Button>
          </form>
        ) : (
          <>
            <p className="muted">הקישור לא תקף או שפג תוקפו. פתחו את המייל החדש ביותר ולחצו על הקישור שבו.</p>
            {detail && <p className="muted" dir="ltr" style={{ fontSize: 12, marginTop: 8 }}>{detail}</p>}
          </>
        )}
      </Card>
    </main>
  )
}
