# Family Care — מפת פרויקט

פלטפורמת תפעול RTL בעברית למועדון קונסיירז' ללקוחות 65+. Vite 8 + React 19 + TS + react-router (דומיין myfamilycareclub.com, base `/`) + Supabase. פריסה: GitHub Pages (Actions) על myfamilycareclub.com; DNS ב-Cloudflare; מיילים דרך Cloudflare Email Routing אל Gmail. ה-`.env` ציבורי (מפתח publishable).

## מבנה
- `src/data/model.ts` — טיפוסי view-model וקבועים (חוזה בין DB ל-UI)
- `src/lib/` — `queries.ts` (טעינה, `optional()` סובל טבלאות חסרות), `report.ts` (שכר, שעות, חריגות), `dates.ts`
- `src/store/` — `AuthStore` (תפקידים admin|companion|family|office), `AppStore` (כל ה-CRUD)
- פורטל לקוח (`/client`, תפקיד family): `pages/ClientApp.tsx` + `lib/portal.ts`; הנתונים רק דרך RPC `portal_data()` (0018), הודעות ב-`client_messages`; אדמין מחבר איש קשר דרך `PortalAccess`
- `src/components/` — `ui.tsx`, `Fields.tsx`, `Modal.tsx`, `EntityForms.tsx`
- `src/pages/admin|…`, `src/layouts/AdminLayout.tsx`, `src/styles/{tokens,base}.css`
- `supabase/migrations/0001…` + `full_setup.sql`, `upgrade_*.sql`, `seed_*.sql`, `reset_and_seed.sql`, `README.md`
- `docs/design-handoff/` — מקור האמת לעיצוב

## חוקים
- RTL: מספרים ותאריכים בתוך `<Ltr>`; כסף דרך `money()`.
- CSS: רק טוקנים מ-`tokens.css` ומחלקות קיימות; אין צבעים/ריווחים קשיחים.
- DB: RLS default-deny, anon ללא גישה; שדות חיוב רק ב-`client_billing` (admin). כל שינוי סכימה = migration חדשה + עדכון `full_setup.sql`.
- אחרי שינוי טבלה/עמודה: לעדכן `model.ts` ו-`queries.ts`.
- עסק: מסלולים Business, Platinum, Top Platinum; המחירים תמיד מהמחירון (`price_sheet`, נערך בדף כספים), לא מהקובץ הזה. שכר מלווה = שעות × עלות שעה (ברירת מחדל 100, נערך בכספים) + נסיעה לכל ביקור (30). חריגה: grace 15 דק', חיוב 300 שעה ראשונה / 250 נוספות (יחסי); המלווה מקבל תמיד על שעות בפועל.
- SQL ללוח: `LANG=en_US.UTF-8 pbcopy < file.sql` ואז אימות ב-`osascript -e 'the clipboard as «class utf8»'`.
- SQL נבדק תחבירית עם pglast בלבד; לא הורץ על Postgres מקומי.
- תשובות למשתמשת: עברית, קצר. commit/push רק כשמבקשים.

## פקודות
- dev: `npm run dev` (5173) · בדיקה: `npx tsc -b && npm run build`

## עבודה עם סוכנים (`.claude/agents/`)
הסשן הראשי = מפעיל: מתכנן, מחלק, מסכם; לא קורא קבצים גדולים בעצמו. משימה של 1–2 שורות — עושים ישירות.
- `db` — migrations/RLS/RPC · `ui` — לוגיקה ורכיבים · `design` — CSS/טוקנים/pixel-perfect
- `verify` — build וזרימות (Haiku) · `security-review` — RLS/auth לפני push (Opus)
סדר: `db` → עדכון `model.ts` → `ui` → `design` → `verify`. במקביל רק כשאין תלות בקבצים. כל סוכן מחזיר סיכום עד 10 שורות, בלי קוד גולמי.

## צוות עסקי
שיווק, פניות, גיוס, תפעול וכספים: ניתוב וכללים ב-`team/TEAM.md` (מקומי, לא ב-git).
