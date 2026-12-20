import { Link } from 'react-router-dom'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import LeadForm from '../components/LeadForm'
import { ACCESS, CONTACT, mailHref, telHref, waHref } from '../lib/contact'
import { SERVICES } from '../data/services'
import { PLAN_RATES, usePrices } from '../data/pricing'
import { ContactBtn, FloatingContact, Ico, LpFooter, LpNav, delay, logo, type IconName, useReveal } from '../components/LandingChrome'


const ABOUT: { icon: IconName; title: string; text: string }[] = [
  { icon: 'shield', title: 'עצמאות, איכות חיים ובטחון אישי', text: 'מלווה אישי שסומכים ומבצע עבורכם' },
  { icon: 'heart', title: 'חברת בוטיק מוכוונת שירות מותאמת עבורכם', text: 'מלווה ערכי, אדיב, מסור ומקצועי' },
  { icon: 'fc', title: 'מלווים - מהתחום החברתי', text: 'אנו מבצעים התאמה בין המלווה למשפחה לצרכים השונים' },
  { icon: 'gear', title: 'מתאמים בעלי מקצוע עבור המשפחה והבית', text: 'תיאום/הזמנה, ביצוע, בדיקת איכות וסיום' },
]

const STEPS = [
  { n: '1', title: 'פגישת היכרות', text: 'נציג מטעמנו מגיע, מקשיב, ופותח תיק אישי עם כל הדגשים, ההעדפות והצרכים.' },
  { n: '2', title: 'מלווה קבועה', text: 'מתאימים מלווה אישית שהופכת לפנים מוכרות ואמינות, כבר מתקופת ההיכרות.' },
  { n: '3', title: 'פגישות קבועות לפי תוכנית ונוספות כשצריך', text: 'מפגשים בקצב שהמשפחה קובעת עם המלווה, לפי מספר הפגישות במסלול. ובנוסף שירותים לפי הצורך. מגיעים בזמן להיות ביחד לפי התוכנית שלכם. ואם הזמנתם שירות חיצוני, אנחנו מתאמים ומלווים את השירותים. תמיד באישור הלקוח.' },
  { n: '4', title: 'סיכום ומשוב', text: 'באפליקציה שלנו תראו סיכום כתוב אחרי כל פגישה או שירות, שנזכור מה היה, ומשוב כדי שנדייק את השירות בפעם הבאה.' },
  { n: '5', title: 'תשלום', text: 'אתם בוחרים מסלול שירות שמתאים לצרכים של המשפחה. התשלום חודשי עבור המלווה, ותשלום נוסף כשנדרש עבור שירות חיצוני.' },
]

const VALUES: { icon: IconName; title: string; text: string }[] = [
  { icon: 'heart', title: 'איכות חיים למשפחה', text: 'ליווי חם ואישי שמחזיר למשפחה וההורים שמחת חיים, עצמאות ותחושת ביטחון, בבית ומחוצה לו.' },
  { icon: 'user', title: 'שקט נפשי', text: 'אנחנו נעזור עם ניהול משק הבית, הניירת, תיאום מוסדות. ולכם נחת והרגשה טובה שהכול מתואם, מסודר ובזמן.' },
  { icon: 'users', title: 'עצמאות', text: 'מאפשרים עצמאות מלאה לחיות בביתכם ולבחור מה שאתם אוהבים לעשות בזמנכם, עם מלווה אחת מוכרת.' },
  { icon: 'doc', title: 'שקיפות', text: 'סיכום כתוב אחרי כל שירות וחשבונית חודשית אחת, כך שתמיד ברור מה נעשה.' },
  { icon: 'shield', title: 'אחריות מההזמנה ועד הסיום', text: 'ממשק אחד מולכם. אנחנו מול בעלי המקצוע, עד שהעבודה מסתיימת כמו שצריך.' },
]

const FAMILY: { icon: IconName; text: string }[] = [
  { icon: 'heart', text: 'תחושת ביטחון שההורים שלכם בידיים טובות, בליווי אנשי צוות אחראים' },
  { icon: 'clock', text: 'זמן פנוי יותר לקריירה ולילדים, בלי להתפשר על הדאגה להורים' },
  { icon: 'users', text: 'המשפחה מלווה על ידי מלווה אישי שמתאים לצרכי המשפחה, ברגישות המתאימה' },
  { icon: 'doc', text: 'תיק אישי שמרכז דגשים, העדפות, תרופות ואנשי קשר, וסיכום אחרי כל ביקור' },
  { icon: 'shield', text: 'בעלי מקצוע עם רישיון וביטוח בתוקף, ללא ממשק ישיר מול קבלנים' },
  { icon: 'chat', text: 'חשבונית חודשית אחת, במקום תשלום לכל ספק בנפרד' },
]

const PLAN_META: Record<string, { perk: string; calendar: string }> = {
  intro: { perk: 'מוגבל לחודש ניסיון אחד', calendar: '' },
  basic: { perk: '', calendar: '' },
  platinum: { perk: '', calendar: 'ניהול יומן משפחה חלקי (בפגישות)' },
  top_platinum: { perk: 'צ׳ופרים לסופ"ש: זר פרחים', calendar: 'ניהול יומן משפחה ברמה יומית' },
}
const PLAN_SHARED = ['מלווה אישית קבועה', 'תיק אישי עם כל הדגשים והצרכים', 'סיכום כתוב אחרי כל שירות', 'מוקד שירות אחד לכל בקשה']

const AREA = 'גוש דן והשרון'

/** The four things parents look for, shown at the top of the page. */
const HERO_VALUES: { icon: IconName; title: string; text: string }[] = [
  { icon: 'home', title: 'עצמאות', text: 'בבית שלכם. בקצב שלכם' },
  { icon: 'chat', title: 'מישהו לשוחח איתו', text: 'אתם לא לבד' },
  { icon: 'heart', title: 'איכות חיים', text: 'קפה, סידורים, תרבות' },
  { icon: 'shield', title: 'ביטחון אישי', text: 'מלווה קבועה, בית בטוח' },
]

const FAQ = [
  { q: 'איך מתחילים?', a: 'קובעים פגישת היכרות קצרה. נציג מטעמנו מגיע, פותח תיק אישי ומתאים מלווה. ומשם ממשיכים בקצב שנוח לכם.' },
  { q: 'מי עובד מול בעלי המקצוע?', a: 'נציג מטעמנו. אנחנו מזמינים, מתאמים, מלווים את העבודה, בודקים את התוצאה ומשלמים לבעל המקצוע. אתם לא צריכים להתמודד מול קבלנים.' },
  { q: 'איך אפשר לסמוך על בעלי המקצוע?', a: 'אנחנו עובדים עם רשת בעלי מקצוע מאושרים. רישיון וביטוח נבדקים, ובעל מקצוע שהרישיון או הביטוח שלו פגו מוקפא אוטומטית ולא משובץ לעבודה.' },
  { q: 'איך המשפחה מתעדכנת?', a: 'אחרי כל שירות מתקבל סיכום כתוב, ובסופו אנחנו מבקשים משוב. כך אפשר לדעת מה נעשה גם כשלא נמצאים בבית.' },
  { q: 'באילו אזורים אתם פועלים?', a: `כרגע ב${AREA}.` },
  { q: 'איך משלמים?', a: 'מנוי חודשי לפי המסלול, וחשבונית חודשית אחת למזמין/ת השירות. עלות בעלי מקצוע ורכישות נוספת בהתאם להזמנה.' },
]

function ServiceGrid() {
  const [open, setOpen] = useState<number | null>(null)
  const popRef = useRef<HTMLDivElement>(null)
  const triggers = useRef<(HTMLButtonElement | null)[]>([])

  const close = (restoreFocus = true) => {
    setOpen((cur) => {
      if (cur !== null && restoreFocus) triggers.current[cur]?.focus()
      return null
    })
  }

  useEffect(() => {
    if (open === null) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { close(); return }
      if (e.key !== 'Tab') return
      // Keep Tab inside the open dialog.
      const items = [...(popRef.current?.querySelectorAll<HTMLElement>('button, a[href]') ?? [])]
      if (!items.length) return
      const first = items[0], last = items[items.length - 1]
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
      else if (!popRef.current?.contains(document.activeElement)) { e.preventDefault(); first.focus() }
    }
    document.addEventListener('keydown', onKey)
    const el = popRef.current
    el?.querySelector<HTMLButtonElement>('.lp-pop-x')?.focus({ preventScroll: true })
    return () => document.removeEventListener('keydown', onKey)
  }, [open])

  return (
    <>
    {open !== null && <div className="lp-pop-bd" onClick={() => close(false)} aria-hidden="true" />}
    <div className="lp-grid three">
      {SERVICES.map((s, i) => (
        <div key={s.title} className="lp-svc reveal" data-open={open === i} style={delay(i * 60)}>
          <button
            type="button"
            ref={(el) => { triggers.current[i] = el }}
            className="lp-card"
            aria-haspopup="dialog"
            aria-expanded={open === i}
            aria-controls={`svc-pop-${i}`}
            onClick={() => setOpen(open === i ? null : i)}
          >
            <span className="lp-ico"><Ico name={s.icon} /></span>
            <h3>{s.title}</h3>
            <p>{s.text}</p>
            <span className="lp-more">מידע נוסף +</span>
          </button>
          {open === i && (
            <div className="lp-pop" id={`svc-pop-${i}`} role="dialog" aria-modal="true" aria-labelledby={`svc-pop-t-${i}`} ref={popRef}>
              <div className="lp-pop-head">
                <span className="lp-ico" style={{ width: 72, height: 72, borderRadius: 20 }}><Ico name={s.icon} size={40} /></span>
                <h3 id={`svc-pop-t-${i}`}>{s.title}</h3>
                <button type="button" className="lp-pop-x" aria-label="סגירה" onClick={() => close()}><Ico name="x" size={20} /></button>
              </div>
              <p className="lp-pop-lead">{s.lead}</p>
              {s.groups.map((g) => (
                <div key={g.title ?? 'main'} className="lp-pop-group">
                  {g.title && <h4>{g.title}</h4>}
                  <ul>{g.items.map((it) => (<li key={it}>{it}</li>))}</ul>
                </div>
              ))}
              {s.note && <p className="lp-pop-note">{s.note}</p>}
              {s.partners && (
                <div className="lp-pop-group">
                  <h4>בשיתוף אנשי מקצוע</h4>
                  <ul className="lp-pop-partners">{s.partners.map((p) => (
                    <li key={p.url}><a href={p.url} target="_blank" rel="noopener noreferrer"><strong>{p.name}</strong></a><span>{p.role}</span></li>
                  ))}</ul>
                </div>
              )}
              <a className="lp-btn sm solid lp-pop-cta" href="#contact" onClick={() => close(false)}>רוצים לשמוע עוד? צרו קשר</a>
            </div>
          )}
        </div>
      ))}
    </div>
    </>
  )
}

function Section({ id, tone, title, lead, children }: { id: string; tone?: 'white' | 'dark'; title: string; lead?: string; children: ReactNode }) {
  return (
    <section id={id} className={`lp-section ${tone ?? ''}`}>
      <div className="lp-wrap">
        <header className="lp-head reveal">
          <h2>{title}</h2>
          {lead && <p>{lead}</p>}
        </header>
        {children}
      </div>
    </section>
  )
}

export default function Landing() {
  useReveal()
  usePrices()
  const [plansOpen, setPlansOpen] = useState(false)

  return (
    <div className="lp">
      <LpNav />

      <main id="main" tabIndex={-1}>
      <header id="top" className="lp-hero">
        <div className="lp-wrap lp-hero-in">
          <div className="lp-hero-text">
            <img className="lp-hero-logo reveal" src={logo('logo-white.png')} alt="Family Care — always with you" width={300} height={98} />
            <h1 className="reveal" style={delay(80)}>מועדון קונסיירז' פרטי למשפחה<br />והגיל השלישי</h1>
            <p className="lp-sub reveal" style={delay(160)}>
              <strong>מלווה אישית קבועה</strong> שמגיעה לפגישות לפי תוכנית שקבעתם ומטפלת בכל מה שצריך
            </p>
            <ul className="lp-areas values reveal" style={delay(200)} aria-label="מה ההורים מקבלים">
              {HERO_VALUES.map((v) => <li key={v.title}><Ico name={v.icon} size={28} /><b>{v.title}</b><small>{v.text}</small></li>)}
            </ul>
            <div className="lp-cta reveal" style={delay(240)}>
              <a className="lp-btn primary" href="#contact">צרו קשר <Ico name="arrow" size={20} /></a>
              <a className="lp-btn ghost" href="#services">מה כלול במועדון</a>
            </div>
            <ul className="lp-trust reveal" style={delay(320)}>
              <li><Ico name="check" size={18} /> מלווה אישית קבועה למשפחה</li>
              <li><Ico name="check" size={18} /> אחריות מלאה ושקיפות עבורכם</li>
              <li><Ico name="check" size={18} /> פגישות קבועות לפי המסלול שבחרתם</li>
            </ul>
          </div>

        </div>
        <a className="lp-scroll" href="#about"><span>גללו כדי לראות עוד</span><Ico name="down" size={22} /></a>
      </header>

      <Section id="about" tone="white" title="אודות Family Care" lead="מועדון לקוחות יוקרה לעצמאות ואיכות חיים, המציע שירותי Concierge אישיים למשפחה. במודל One Stop Shop.">
        <div className="lp-grid four">
          {ABOUT.map((a, i) => (
            <article key={a.title} className="lp-fact reveal" style={delay(i * 70)}>
              <span className="lp-ico"><Ico name={a.icon} /></span>
              <h3>{a.title}</h3>
              <p>{a.text}</p>
            </article>
          ))}
        </div>
        <p className="lp-about-note reveal">
          מאחורינו חמש שנות ניסיון אישי בחיי היום-יום של משפחה מודרנית ובמגוון רחב של צרכים: ביחד, פנאי ותרבות, ניהול משק הבית ואחזקתו, דיגיטל, ליווי רפואי, תהליכים משפטיים ובירוקרטיה. עמלנו לדייק את צרכי המשפחה והגיל השלישי, כדי להעניק שירות באיכות של מועדון יוקרה.
        </p>
      </Section>

      <Section id="services" title="הכול תחת קורת גג אחת" lead="שירות קונסיירז' אישי שמוריד מכם את העומס היומיומי ומחזיר לכם חיים.">
        <ServiceGrid />
      </Section>

      <Section id="example" tone="dark" title="ככה נראה שירות אצלנו" lead="אחרי כל שירות המשפחה מקבלת סיכום כתוב, גם כשלא נמצאים בבית.">
        <div className="lp-example">
          <article className="lp-note reveal">
            <div className="lp-note-top">
              <span className="lp-note-title"><Ico name="doc" size={18} /> סיכום ביקור</span>
              <span className="lp-tag">דוגמה</span>
            </div>
            <div className="lp-note-row"><span className="lp-dot"><Ico name="medical" size={18} /></span><div><strong>ליווי לבדיקת עיניים</strong><small><span className="ltr">09:30–12:00</span> · המלווה הקבועה</small></div></div>
            <p>הכול עבר בשלום. התור הבא נקבע לעוד שלושה חודשים, והתרופות נמסרו הביתה.</p>
            <div className="lp-note-foot"><span className="lp-ok"><Ico name="check" size={16} /> הושלם</span><span>נשלח למשפחה</span></div>
          </article>
          <div className="lp-proof reveal" style={delay(120)}>
            <strong><Ico name="shield" size={28} /> בעלי מקצוע מאושרים</strong>
            <span>רישיון וביטוח של כל בעל מקצוע נבדקים, ומי שפג תוקפו מוקפא ולא משובץ.</span>
          </div>
        </div>
      </Section>

      <Section id="how" tone="white" title="איך זה עובד" lead="פשוט, אישי, ובקצב שלכם.">
        <ol className="lp-steps">
          {STEPS.map((s, i) => (
            <li key={s.n} className="reveal" style={delay(i * 80)}>
              <span className="lp-step-n">{s.n}</span>
              <h3>{s.title}</h3>
              <p>{s.text}</p>
            </li>
          ))}
        </ol>
      </Section>

      <Section id="values" tone="dark" title="למה Family Care" lead="הם דאגו לכם כל החיים. עכשיו אנחנו כאן כדי לדאוג להם, באהבה ובכבוד.">
        <div className="lp-grid five">
          {VALUES.map((v, i) => (
            <article key={v.title} className="lp-value reveal" style={delay(i * 70)}>
              <span className="lp-ico on-dark"><Ico name={v.icon} /></span>
              <h3>{v.title}</h3>
              <p>{v.text}</p>
            </article>
          ))}
        </div>
      </Section>

      <Section id="family" title="ולכם, הילדים הבוגרים" lead="פחות דאגות להורים, ויותר זמן איכות לכל המשפחה.">
        <ul className="lp-family">
          {FAMILY.map((f, i) => (
            <li key={f.text} className="reveal" style={delay((i % 2) * 70)}><span className="lp-tick"><Ico name={f.icon} size={18} /></span>{f.text}</li>
          ))}
        </ul>
      </Section>

      <Section id="plans" tone="white" title="מסלולי מועדון לקוחות יוקרה" lead="בוחרים את המסלול שמתאים לצרכי המשפחה וההורים בקצב שלכם">
        <div className="lp-plans-open reveal">
          <button type="button" className="lp-btn primary lp-btn-xl" aria-expanded={plansOpen} aria-controls="plans-grid" onClick={() => setPlansOpen((o) => !o)}>
            {/* both labels share one cell, so the button keeps the width of the longer one */}
            <span className="lp-swap"><span className={plansOpen ? 'off' : ''}>בחירת מסלול ומחירים</span><span className={plansOpen ? '' : 'off'}>הסתרת המסלולים</span></span> <Ico name="down" size={22} />
          </button>
        </div>
        <div id="plans-grid" className="lp-grid plans" style={plansOpen ? undefined : { display: 'none' }}>
          {PLAN_RATES.map((r, i) => { const p = { ...PLAN_META[r.id], name: r.name, price: r.fee.toLocaleString('en-US'), extra: r.rate, meetings: r.meetings, hours: r.hours }; return (
            <article key={p.name} className="lp-plan reveal" style={delay(i * 80)}>
              <h3>{p.name}</h3>
              <div className="lp-price"><span className="amt">{p.price}</span><span className="cur">₪</span><span className="per">לחודש</span></div>
              <ul>
                <li><Ico name="check" size={18} /> <strong>{p.meetings} פגישות בחודש</strong></li>
                <li><Ico name="check" size={18} /> <strong>משך פגישה: {p.hours} שעות</strong></li>
                <li><Ico name="check" size={18} /> זמינים לשיחה כשצריך</li>
                {p.calendar && <li><Ico name="check" size={18} /> {p.calendar}</li>}
                {PLAN_SHARED.map((f) => (<li key={f}><Ico name="check" size={18} /> {f}</li>))}
                {p.perk && <li><Ico name="check" size={18} /> {p.perk}</li>}
              </ul>
              <p className="lp-plan-extra">שעה נוספת: <span dir="ltr">{p.extra} ₪</span></p>
              <a className="lp-btn sm lp-plan-cta solid" href="#contact">להצטרפות ופרטים</a>
            </article>
          )})}
        </div>
        <p className="lp-fine reveal">עלות שירות חיצוני של בעלי מקצוע, רכישות, בילוי, הסעות וכדומה הם בנוסף למחיר המסלול שבחרתם. פגישה או שעה נוספת בתיאום. <Link to="/policy">למדיניות החברה ולתנאי השירות</Link></p>
        <p className="lp-regions reveal"><Ico name="pin" size={18} /> פעילים ב{AREA}</p>
      </Section>

      <Section id="faq" title="שאלות נפוצות">
        <div className="lp-faq reveal">
          {FAQ.map((f) => (
            <details key={f.q}>
              <summary>{f.q}<Ico name="down" size={20} /></summary>
              <p>{f.a}</p>
            </details>
          ))}
        </div>
      </Section>

      <section id="contact" className="lp-contact">
        <div className="lp-wrap lp-contact-in reveal">
          <h2>בואו נכיר</h2>
          <p>שיחה קצרה להיכרות, ונתאים את המלווה והמסלול להורים שלכם. השאירו פרטים ונחזור אליכם.</p>
          <LeadForm />
          <p className="lp-or">או פנו אלינו ישירות</p>
          <div className="lp-cta center">
            <ContactBtn href={waHref} icon="chat" where="contact">WhatsApp</ContactBtn>
            <ContactBtn href={mailHref} icon="mail" variant="ghost" where="contact">{CONTACT.email || 'שלחו לנו מייל'}</ContactBtn>
            {telHref && <ContactBtn href={telHref} icon="call" variant="ghost" where="contact"><span dir="ltr">{CONTACT.phone}</span></ContactBtn>}
          </div>
          <p className="lp-direct">או התקשרו ישירות ל{ACCESS.name}: <a href={ACCESS.tel} dir="ltr" data-track="contact">{ACCESS.phone}</a></p>
          <p className="lp-member">כבר חברים במועדון? <Link to="/login">כניסה לאזור האישי</Link></p>
        </div>
      </section>

      <FloatingContact toSection />
      </main>

      <LpFooter />
    </div>
  )
}
