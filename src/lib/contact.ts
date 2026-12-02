/** Public contact details for the landing site. Fill these in once: empty values show a "coming soon" button. whatsapp = digits only with country code (e.g. 972501234567). */
export const CONTACT = { whatsapp: '972549995858', email: 'office@myfamilycareclub.com', phone: '' }

const hello = encodeURIComponent('שלום, הגעתי מהאתר. אשמח לשמוע על מלווה קבועה להורים שלי. הם גרים ב:')
const subject = encodeURIComponent('התעניינות במועדון Family Care')

export const waHref = CONTACT.whatsapp ? `https://wa.me/${CONTACT.whatsapp}?text=${hello}` : null
export const mailHref = CONTACT.email ? `mailto:${CONTACT.email}?subject=${subject}` : null
export const telHref = CONTACT.phone ? `tel:${CONTACT.phone}` : null

/** Direct mobile line (Alon) shown under the contact buttons. */
export const DIRECT = { name: 'אלון', display: '054-9995858', tel: 'tel:+972549995858' }

/** Accessibility coordinator shown in the accessibility statement. Change here if someone else takes the role. */
export const ACCESS = { name: 'אלון', role: 'מנהל החברה', phone: '054-9995858', tel: 'tel:+972549995858', email: 'office@myfamilycareclub.com' }
