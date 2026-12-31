import { Link } from 'react-router-dom'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import LeadForm from '../components/LeadForm'
import { ACCESS, CONTACT, mailHref, telHref, waHref } from '../lib/contact'
import { SERVICES } from '../data/services'
import { ContactBtn, FloatingContact, Ico, LpFooter, LpNav, delay, type IconName, useReveal } from '../components/LandingChrome'


const ABOUT: { icon: IconName; title: string; text: string }[] = [
  { icon: 'shield', title: 'עצמאות, איכות חיים ובטחון אישי', text: 'מלווה אישית שאפשר לסמוך עליה, ומבצעת עבורכם' },
  { icon: 'heart', title: 'חברת בוטיק ממוקדת שירות, בהתאמה אישית', text: 'מלווה ערכית, אדיבה, מסורה ומקצועית' },
  { icon: 'fc', title: 'מלוות מהתחום החברתי', text: 'אנחנו מתאימים בין המלווה לצרכים של כל משפחה' },
  { icon: 'gear', title: 'מתאמים בעלי מקצוע עבור המשפחה והבית', text: 'תיאום, ביצוע, בדיקת איכות וסיום' },
]

const STEPS = [
  { n: '1', title: 'פגישת הערכה', text: 'נציג שלנו מגיע לבית ההורים, מקשיב ופותח תיק אישי עם הדגשים, ההעדפות והצרכים.' },
  { n: '2', title: 'מלווה קבועה', text: 'מתאימים מלווה אישית שהופכת לפנים מוכרות ואמינות, כבר מההתחלה.' },
  { n: '3', title: 'פגישות קבועות לפי תוכנית ונוספות כשצריך', text: 'את המפגשים קובעים עם המלווה, לפי מספר המפגשים במסלול, והיא מגיעה בזמן. כשצריך שירות חיצוני, אנחנו מתאמים ומלווים אותו, ותמיד באישור שלכם.' },
  { n: '4', title: 'סיכום ומשוב', text: 'אחרי כל פגישה או שירות מחכה לכם באפליקציה סיכום כתוב, ומשוב שלכם עוזר לנו לדייק בפעם הבאה.' },
  { n: '5', title: 'תשלום', text: 'בוחרים מסלול שמתאים למשפחה ומשלמים מדי חודש. שירות חיצוני משולם בנוסף, רק כשהזמנתם.' },
]

const VALUES: { icon: IconName; title: string; text: string }[] = [
  { icon: 'heart', title: 'איכות חיים למשפחה', text: 'ליווי חם ואישי שמחזיר להורים ולמשפחה שמחת חיים, עצמאות ותחושת ביטחון, בבית ומחוצה לו.' },
  { icon: 'user', title: 'שקט נפשי', text: 'אנחנו עוזרים בניהול משק הבית, בניירת ובתיאום מול מוסדות, ואתם יודעים שהכול מתואם, מסודר ובזמן.' },
  { icon: 'users', title: 'עצמאות', text: 'מאפשרים עצמאות מלאה לחיות בביתכם ולבחור מה שאתם אוהבים לעשות בזמנכם, עם מלווה אחת מוכרת.' },
  { icon: 'doc', title: 'שקיפות', text: 'סיכום כתוב אחרי כל שירות וחשבונית חודשית אחת, כך שתמיד ברור מה נעשה.' },
  { icon: 'shield', title: 'אחריות מההזמנה ועד הסיום', text: 'ממשק אחד מולכם. אנחנו מול בעלי המקצוע, עד שהעבודה מסתיימת כמו שצריך.' },
]

const FAMILY: { icon: IconName; text: string }[] = [
  { icon: 'heart', text: 'תחושת ביטחון שההורים שלכם בידיים טובות, בליווי אנשי צוות אחראים' },
  { icon: 'clock', text: 'זמן פנוי יותר לקריירה ולילדים, בלי להתפשר על הדאגה להורים' },
  { icon: 'users', text: 'מלווה אישית שמתאימה לצרכים של המשפחה, ברגישות הנדרשת' },
  { icon: 'doc', text: 'תיק אישי שמרכז דגשים, העדפות, תרופות ואנשי קשר, וסיכום אחרי כל ביקור' },
  { icon: 'shield', text: 'בעלי מקצוע עם רישיון וביטוח בתוקף, ללא ממשק ישיר מול קבלנים' },
  { icon: 'chat', text: 'חשבונית חודשית אחת, במקום תשלום לכל ספק בנפרד' },
]

const PLANS: { name: string; tone: string; lines: string[] }[] = [
  { name: 'הכרות', tone: 'intro', lines: ['2 מפגשים בחודש', 'שעתיים כל מפגש', 'לחודש ניסיון אחד'] },
  { name: 'Business', tone: 'business', lines: ['4 מפגשים בחודש', 'שעתיים כל מפגש', 'בדרך כלל מפגש בשבוע'] },
  { name: 'Platinum', tone: 'platinum', lines: ['8 מפגשים בחודש', '3 שעות כל מפגש', 'מעקב ותיאום של התורים והאירועים של ההורים'] },
  { name: 'Top Platinum', tone: 'top', lines: ['12 מפגשים בחודש', '4 שעות כל מפגש', 'מעקב יומי ותיאום מלא של תורים, אירועים ומשימות'] },
]

const AREA = 'גוש דן והשרון'


const FAQ = [
  { q: 'איך מתחילים?', a: 'קובעים פגישת הערכה בבית ההורים, בחינם ובלי התחייבות. נציג שלנו פותח תיק אישי ומתאים מלווה, ומשם ממשיכים בקצב שנוח לכם.' },
  { q: 'מי עובד מול בעלי המקצוע?', a: 'נציג שלנו. אנחנו מזמינים, מתאמים, מלווים את העבודה, בודקים את התוצאה ומשלמים לבעל המקצוע. אתם לא צריכים להתמודד מול קבלנים.' },
  { q: 'איך אפשר לסמוך על בעלי המקצוע?', a: 'אנחנו עובדים עם רשת בעלי מקצוע מאושרים. רישיון וביטוח נבדקים, ובעל מקצוע שהרישיון או הביטוח שלו פגו מוקפא אוטומטית ולא משובץ לעבודה.' },
  { q: 'איך המשפחה מתעדכנת?', a: 'אחרי כל שירות מתקבל סיכום כתוב, ובסופו אנחנו מבקשים משוב. כך אפשר לדעת מה נעשה גם כשלא נמצאים בבית.' },
  { q: 'באילו אזורים אתם פועלים?', a: `כרגע ב${AREA}.` },
  { q: 'איך משלמים?', a: 'מנוי חודשי לפי המסלול, וחשבונית חודשית אחת למזמין/ת השירות. עלות בעלי המקצוע והרכישות מתווספת לפי ההזמנה.' },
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

  return (
    <div className="lp">
      <LpNav />

      <main id="main" tabIndex={-1}>
      <header id="top" className="lp-hero lp-hero-banner">
        <div className="lp-banner">
          <div className="lp-banner-text">
            <h1 className="reveal">ההורים נהנים מהחיים<br /><span>והמשפחה רגועה</span></h1>
            <p className="lp-banner-values reveal" style={delay(80)}>עצמאות | איכות חיים | בטחון אישי</p>
            <p className="lp-banner-line reveal" style={delay(140)}>ההורים גרים בביתם — ונחת למשפחה</p>
            <p className="lp-banner-line strong reveal" style={delay(200)}>אנחנו תמיד איתכם — יש עם מי לדבר</p>
            <a className="lp-banner-wa reveal" style={delay(260)} href={waHref ?? undefined} target="_blank" rel="noopener noreferrer">WhatsApp&nbsp;&nbsp;<span dir="ltr">054-9995858</span></a>
          </div>
          <img className="lp-banner-photo" src="/brand/dana-mother.jpg" alt="מלווה אישית עם אמא בביתה, שתיהן מחייכות" width={652} height={748} />
        </div>
      </header>

      <section className="lp-for" aria-label="להורים ולילדים">
        <div className="lp-wrap lp-for-grid">
          <div className="lp-for-card reveal">
            <h2>להורים</h2>
            <ul>
              <li><Ico name="check" size={20} /> התוכנית שלכם — בקצב שלכם</li>
              <li><Ico name="check" size={20} /> זמן ביחד — קודם כול</li>
              <li><Ico name="check" size={20} /> עצמאות ואיכות חיים בבית המוכר</li>
              <li><Ico name="check" size={20} /> ביטחון אישי — אנחנו איתכם</li>
            </ul>
          </div>
          <div className="lp-for-card reveal" style={delay(100)}>
            <h2>לילדים</h2>
            <ul>
              <li><Ico name="check" size={20} /> מלווה אישית קבועה שמכירה את ההורים</li>
              <li><Ico name="check" size={20} /> סיכום כתוב אחרי כל ביקור</li>
              <li><Ico name="check" size={20} /> הכול במקום אחד — בית | רפואי | דיגיטל</li>
              <li><Ico name="check" size={20} /> הסידורים עלינו — אתם נהנים ביחד</li>
            </ul>
          </div>
        </div>
      </section>

      <Section id="about" tone="white" title="אודות Family Care" lead="מועדון יוקרה לעצמאות ואיכות חיים, עם שירותי קונסיירז' אישיים למשפחה, הכול במקום אחד.">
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
          מאחורינו חמש שנות ניסיון אישי בחיי היום-יום של משפחה מודרנית ובמגוון רחב של צרכים: ביחד, פנאי ותרבות, ניהול משק הבית ואחזקתו, דיגיטל, תיאום רפואי, תהליכים משפטיים ובירוקרטיה. דייקנו את מה שהמשפחה והגיל השלישי צריכים, כדי להעניק שירות באיכות של מועדון יוקרה.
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

      <Section id="plans" tone="white" title="המסלולים שלנו" lead="מלווה אישית קבועה וסיכום כתוב אחרי כל ביקור. את המפגשים מתאמים שבוע קדימה עם המלווה, לפי הצורך של ההורים והמשפחה.">
        <div className="lp-plans-head reveal">
          <p className="lp-plans-from">החל מ־1,000 ₪ לחודש כולל מע"מ</p>
          <p className="lp-plans-free">פגישת הערכה ראשונה בבית ההורים, בחינם ובלי התחייבות</p>
          <p className="lp-plans-promo">לקראת השנה החדשה: 10% הנחה ל־5 המשפחות הראשונות, בשלושת החודשים הראשונים</p>
        </div>
        <div id="plans-grid" className="lp-grid plans">
          {PLANS.map((plan, i) => (
            <article key={plan.name} className={`lp-plan ${plan.tone} reveal`} style={delay(i * 80)}>
              <span className="lp-plan-bar" aria-hidden="true" />
              <h3>{plan.name}</h3>
              <ul>
                {plan.lines.map((line) => (<li key={line}><Ico name="check" size={18} /> {line}</li>))}
              </ul>
            </article>
          ))}
        </div>
        <p className="lp-plans-foot reveal">בכל מסלול: מלווה קבועה, תיק אישי, סיכום כתוב ומוקד שירות אחד.<br />את המסלול המתאים והמחיר המדויק נתאים יחד אחרי פגישת ההערכה.</p>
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
          <p>שיחת היכרות קצרה, ונתאים את המלווה והמסלול להורים שלכם. השאירו פרטים ונחזור אליכם.</p>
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
