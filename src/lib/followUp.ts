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

export type DueLead = { id?: string; name: string; phone?: string | null; followUpOn: string; nextStep?: string }

/** Hook follow-ups into "משימות לטיפול": one open task per lead. The task date
 *  always follows the lead's current follow-up date — if a meeting was moved
 *  (e.g. to 11.1), the existing task moves with it instead of staying overdue
 *  at the top. New tasks are created only when due (today/past); an existing
 *  task is updated to the future date and sorts by it. The link opens the
 *  specific card (?lead=<id>), not just the tab. */
export async function ensureFollowUpTodos(kindLabel: string, link: string, due: DueLead[], closed: { id?: string; name: string }[] = []) {
  if (due.length === 0 && closed.length === 0) return
  try {
    const { data, error } = await supabase.from('admin_todos').select('id,title,due_on,link,done')
    if (error) return
    const rows = (data ?? []) as { id: string; title: string; due_on: string | null; link: string | null; done: boolean }[]
    const today = todayISO()
    // Closed / not-relevant leads: their follow-up task closes, never stays overdue.
    for (const c of closed) {
      const title = `מעקב ${kindLabel}: ${c.name}`
      for (const t of rows.filter((t) => !t.done && (t.title.trim().toLowerCase() === title.trim().toLowerCase() || (c.id && (t.link ?? '').includes(`lead=${c.id}`))))) {
        await supabase.from('admin_todos').update({ done: true, updated_at: new Date().toISOString() }).eq('id', t.id)
      }
    }
    const fresh: { title: string; details: string | null; due_on: string; link: string }[] = []
    for (const l of due) {
      const title = `מעקב ${kindLabel}: ${l.name}`
      const cardLink = l.id ? `${link}?lead=${l.id}` : link
      const details = [l.phone ? `טלפון: ${l.phone}` : '', l.nextStep ? `צעד הבא: ${l.nextStep}` : ''].filter(Boolean).join('\n') || null
      const existing = rows.find((t) => !t.done && (t.title === title || (l.id && (t.link ?? '').includes(`lead=${l.id}`))))
      if (existing) {
        if (existing.due_on !== l.followUpOn || existing.link !== cardLink) {
          await supabase.from('admin_todos').update({ due_on: l.followUpOn, details, link: cardLink, updated_at: new Date().toISOString() }).eq('id', existing.id)
        }
      } else if (l.followUpOn <= today) {
        fresh.push({ title, details, due_on: l.followUpOn, link: cardLink })
      }
    }
    if (fresh.length === 0) return
    const ins = await supabase.from('admin_todos').insert(fresh)
    if (ins.error) {
      await supabase.from('admin_todos').insert(fresh.map(({ link: _link, ...rest }) => rest))
    }
  } catch { /* reminders must never break the tab */ }
}
