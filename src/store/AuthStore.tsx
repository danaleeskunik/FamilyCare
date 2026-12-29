import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'

export type Role = 'admin' | 'companion' | 'family' | 'office'
type Auth = {
  session: Session | null
  role: Role | null
  /** Sections an office user may open (admins can open everything). */
  sections: string[]
  /** Only the owner may delete clients (re-checked in the database). */
  isOwner: boolean
  can: (section: string) => boolean
  fullName: string
  /** Signed in as רועי פרידמן: his cards (רועי + שנינו) come first in leads/bizdev. */
  isRoy: boolean
  loading: boolean
  /** Resolves to an error message, or null on success. */
  signIn: (email: string, password: string) => Promise<string | null>
  signOut: () => Promise<void>
  /** Password accepted, but the account has two-step verification on and the code has not been entered yet. */
  mfaPending: boolean
  /** Check the 6-digit code from the authenticator app. Resolves to an error message, or null on success. */
  verifyMfa: (code: string) => Promise<string | null>
}

const Ctx = createContext<Auth | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [rawSession, setSession] = useState<Session | null>(null)
  const [aal, setAal] = useState<{ current: string | null; next: string | null } | null>(null)
  const [profile, setProfile] = useState<{ role: Role; fullName: string; sections: string[]; isOwner: boolean } | null>(null)
  const [ready, setReady] = useState(false) // initial getSession finished
  const [profileLoading, setProfileLoading] = useState(false)
  const [loadedUid, setLoadedUid] = useState<string | null>(null) // user whose profile has finished loading

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); setReady(true) })
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSession(s))
    return () => sub.subscription.unsubscribe()
  }, [])

  const refreshAal = useCallback(async () => {
    const { data } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel()
    setAal({ current: data?.currentLevel ?? null, next: data?.nextLevel ?? null })
  }, [])
  const token = rawSession?.access_token
  useEffect(() => {
    if (!token) { setAal(null); return }
    void refreshAal()
  }, [token, refreshAal])
  // Password alone is not enough once a second step is set up: until the code is entered the app treats the visitor as signed out.
  const mfaPending = !!rawSession && aal?.next === 'aal2' && aal.current !== 'aal2'
  const session = mfaPending ? null : rawSession

  const uid = rawSession?.user.id
  useEffect(() => {
    let cancelled = false
    if (!uid) {
      setProfile(null)
      setProfileLoading(false)
      return
    }
    setProfileLoading(true)
    // Newer columns arrive with later migrations: fall back to the older shape so nobody is locked out before they run.
    void (async () => {
      type P = { role: string; full_name: string; sections?: string[] | null; is_owner?: boolean | null }
      let d: P | null = null
      let failure: unknown = null
      for (const cols of ['role, full_name, sections, is_owner', 'role, full_name, sections', 'role, full_name']) {
        const r = await supabase.from('profiles').select(cols).eq('id', uid).maybeSingle()
        if (!r.error) { d = r.data as unknown as P | null; failure = null; break }
        failure = r.error
      }
      if (cancelled) return
      if (failure) console.error('profile load failed', failure)
      setProfile(d ? { role: d.role as Role, fullName: d.full_name, sections: d.sections ?? [], isOwner: !!d.is_owner } : null)
      setLoadedUid(uid)
      setProfileLoading(false)
    })()
    return () => { cancelled = true }
  }, [uid])

  const signIn = useCallback(async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
    if (!error) return null
    // Show the exact Supabase error under the friendly message: hiding it
    // made a rate-limit block indistinguishable from other failures.
    const detail = `status=${error.status ?? 'none'} code=${error.code ?? 'none'} message=${error.message}`
    const friendly = error.status === 400 ? 'האימייל או הסיסמה שגויים' : 'לא הצלחנו להתחבר. נסי שוב בעוד רגע.'
    return `${friendly}\n${detail}`
  }, [])

  const verifyMfa = useCallback(async (code: string) => {
    const { data: f, error: fe } = await supabase.auth.mfa.listFactors()
    const factor = f?.totp?.find((x) => x.status === 'verified')
    if (fe || !factor) return 'לא נמצאה אפליקציית אימות. התנתקי ונסי שוב.'
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code: code.replace(/\s/g, '') })
    if (error) return error.status === 400 ? 'הקוד שגוי או שפג תוקפו. נסי עם הקוד החדש.' : 'לא הצלחנו לאמת. נסי שוב בעוד רגע.'
    await refreshAal()
    return null
  }, [refreshAal])

  const signOut = useCallback(async () => { await supabase.auth.signOut() }, [])

  const value = useMemo<Auth>(() => ({
    session, role: profile?.role ?? null, sections: profile?.sections ?? [], isOwner: !!profile?.isOwner,
    can: (section: string) => profile?.role === 'admin' || (profile?.role === 'office' && profile.sections.includes(section)),
    fullName: profile?.fullName ?? '', isRoy: /רועי/.test(profile?.fullName ?? ''), loading: !ready || profileLoading || (!!rawSession && (aal === null || loadedUid !== rawSession.user.id)), signIn, signOut, mfaPending, verifyMfa,
  }), [session, profile, ready, profileLoading, loadedUid, rawSession, aal, signIn, signOut, mfaPending, verifyMfa])

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useAuth() {
  const a = useContext(Ctx)
  if (!a) throw new Error('useAuth must be used inside AuthProvider')
  return a
}
