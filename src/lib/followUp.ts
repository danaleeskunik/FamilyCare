import type { CSSProperties } from 'react'
import { supabase } from './supabase'
import { CONTACT } from './contact'

/** Follow-up reminders shared by לקוחות חדשים and פיתוח עסקי.
 *  Due = follow-up date is today or past, and the lead is still open. */

export type DueState = 'overdue' | 'today' | null

export const todayISO = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function dueState(followUpOn: string | null | undefined, status: string): DueState {
  if (!followUpOn || status === 'not_relevant' || status === 'joined') return null
  const t = todayISO()
  return followUpOn < t ? 'overdue' : followUpOn === t ? 'today' : null
}

export const dueLabel = (s: DueState) => (s === 'overdue' ? 'מעקב עבר' : s === 'today' ? 'מעקב היום' : '')

/** Due first: overdue (oldest first), then today; everything else keeps its order. */
export function dueRank(followUpOn: string | null | undefined, status: string): number {
  const s = dueState(followUpOn, status)
  return s === 'overdue' ? 0 : s === 'today' ? 1 : 2
}

export const dueStyle: CSSProperties = {
  borderColor: '#d92d20', background: '#fff1f0',
  boxShadow: '0 0 0 1px #d92d20 inset',
}
export const duePillStyle: CSSProperties = {
  background: '#d92d20', color: '#fff', fontWeight: 700, fontSize: 13,
  padding: '2px 10px', borderRadius: 999, whiteSpace: 'nowrap',
}
export const dueInputStyle: CSSProperties = { borderColor: '#d92d20', color: '#b42318', fontWeight: 700 }

/** WhatsApp reminder to Alon himself: opens a chat with his own number, text ready to send. */
export function waReminderHref(parts: { kind: string; name: string; phone?: string | null; followUpOn?: string | null; nextStep?: string }) {
  const text = [
    `תזכורת מעקב ${parts.kind}: ${parts.name}`,
    parts.phone ? `טלפון: ${parts.phone}` : '',
    parts.followUpOn ? `תאריך מעקב: ${parts.followUpOn}` : '',
    parts.nextStep ? `צעד הבא: ${parts.nextStep}` : '',
  ].filter(Boolean).join('\n')
  return `https://wa.me/${CONTACT.whatsapp}?text=${encodeURIComponent(text)}`
}

export type DueLead = { name: string; phone?: string | null; followUpOn: string; nextStep?: string }

/** Hook due follow-ups into the existing "משימות לטיפול" list: one open task per
 *  lead+date, created when an admin opens the tab (migration 0052 also does this
 *  daily by cron + email, so it works even if nobody opens the app). */
export async function ensureFollowUpTodos(kindLabel: string, link: string, due: DueLead[]) {
  if (due.length === 0) return
  try {
    const { data, error } = await supabase.from('admin_todos').select('title,due_on,link')
    if (error) return
    const existing = new Set((data ?? []).map((t: { title: string; due_on: string | null }) => `${t.title}|${t.due_on ?? ''}`))
    const fresh = due
      .map((l) => ({
        title: `מעקב ${kindLabel}: ${l.name}`,
        details: [l.phone ? `טלפון: ${l.phone}` : '', l.nextStep ? `צעד הבא: ${l.nextStep}` : ''].filter(Boolean).join('\n') || null,
        due_on: l.followUpOn, link,
      }))
      .filter((t) => !existing.has(`${t.title}|${t.due_on}`))
    if (fresh.length === 0) return
    const ins = await supabase.from('admin_todos').insert(fresh)
    if (ins.error) {
      // link column (migration 0045) may be missing; retry without it.
      await supabase.from('admin_todos').insert(fresh.map(({ link: _link, ...rest }) => rest))
    }
  } catch { /* reminders must never break the tab */ }
}
