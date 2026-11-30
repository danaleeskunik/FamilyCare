/** Where a visitor came from, so a lead from the contact form can be attributed to a channel.
 *  Kept only for this browser tab (sessionStorage), no cookies, and sent only if the visitor submits the form. */
const KEY = 'fc-source'
export type VisitSource = { utm_source: string; utm_medium: string; utm_campaign: string; referrer: string }
const EMPTY: VisitSource = { utm_source: '', utm_medium: '', utm_campaign: '', referrer: '' }
const clean = (v: string | null) => (v ?? '').toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, 60)

function read(): VisitSource {
  const q = new URLSearchParams(window.location.search)
  let referrer = ''
  try { const h = document.referrer ? new URL(document.referrer).hostname : ''; if (h && h !== window.location.hostname) referrer = clean(h) } catch { /* bad referrer */ }
  // Meta and Google add their own click ids even when a link has no utm tags.
  const implied = q.get('fbclid') ? 'facebook' : q.get('gclid') ? 'google' : ''
  return { utm_source: clean(q.get('utm_source')) || implied, utm_medium: clean(q.get('utm_medium')), utm_campaign: clean(q.get('utm_campaign')), referrer }
}

let memory: VisitSource | null = null

/** Call once when the app loads. The first source of the visit wins, a later tagged link replaces an untagged one. */
export function captureSource(): void {
  const now = read()
  let prev: VisitSource | null = null
  try { prev = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as VisitSource | null } catch { /* private mode */ }
  const next = prev && (prev.utm_source || !now.utm_source) ? prev : now
  memory = next
  try { sessionStorage.setItem(KEY, JSON.stringify(next)) } catch { /* private mode: kept in memory */ }
}

export function visitSource(): VisitSource {
  return memory ?? EMPTY
}

export const HEARD_OPTIONS = ['פייסבוק', 'אינסטגרם', 'גוגל', 'חבר/ה או משפחה', 'איש מקצוע', 'ברושור או אירוע', 'אחר']

const NAMES: [RegExp, string][] = [[/instagram|^ig$/, 'אינסטגרם'], [/facebook|^fb$|meta/, 'פייסבוק'], [/google/, 'גוגל'], [/whatsapp|^wa\.me$/, 'וואטסאפ'], [/linkedin|lnkd/, 'לינקדאין']]
const nice = (s: string) => NAMES.find(([re]) => re.test(s))?.[1] ?? s

/** The channel a lead came from: the tagged link first, then what they told us, then the referring site. */
export function channelOf(l: { utmSource?: string | null; heardFrom?: string | null; referrer?: string | null; source: string }): string {
  if (l.utmSource) return nice(l.utmSource)
  if (l.heardFrom) return l.heardFrom
  if (l.referrer) return nice(l.referrer)
  return l.source === 'landing' ? 'ישירות לאתר' : 'הוזן ידנית'
}
