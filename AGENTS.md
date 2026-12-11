# AGENTS.md

คำแนะนำสำหรับ AI coding agent (Claude Code, Codex, Cursor ฯลฯ) ที่ทำงานกับ repo นี้
อ่าน [ARCHITECTURE.md](ARCHITECTURE.md) ก่อนแก้โค้ด · ความต้องการ/กฎธุรกิจ: [docs/PRD.md](docs/PRD.md)
**รายละเอียดเต็มทุก endpoint / ตาราง / หน้าเว็บ / "อยากแก้ X ไปไฟล์ไหน":** [Full_System.md](Full_System.md) — แก้โค้ดที่ทำให้เอกสารนั้นไม่ตรง ต้องแก้เอกสารด้วย

## โปรเจคนี้คืออะไร

ระบบตารางเรียนและแจ้งเตือนของมหาวิทยาลัยไทย: ลงทะเบียนวิชา งดเรียน สอนชดเชย สอบนอกเวลา จองห้อง พร้อมเช็คตารางชนและแจ้งเตือนอัตโนมัติ 6 role
Node.js + Express 5 + PostgreSQL (`pg`) · หน้าเว็บเป็น ES modules ไม่มี build step · Bootstrap 5 · **ข้อความทุกอย่างที่ผู้ใช้เห็นเป็นภาษาไทย**

## คำสั่ง

```bash
npm install
npm run dev          # nodemon (ต้องมี .env ที่มี DATABASE_URL + JWT_SECRET)
npm test             # ทุกชุด — ใช้ PostgreSQL ชั่วคราวของตัวเอง ไม่แตะฐานข้อมูลจริง
npm test -- rooms security        # เฉพาะบางชุด (ชื่อไฟล์ไม่ต้องมี .test.js)
npm test -- --verbose
npm run lint         # ESLint 9 (flat config)
npm run format       # Prettier — printWidth 120, singleQuote, ไม่มี trailing comma, arrowParens avoid
npm run db:init      # สร้าง/อัปเดตตารางใน DATABASE_URL
npm run create-admin -- "ชื่อ นามสกุล" email@x.com รหัสผ่าน8ตัวขึ้นไป
npm run seed:rooms   # ห้องเริ่มต้น 7 ห้อง
npm run seed:demo    # ผู้ใช้ role ละ 3 (รหัส demo1234) + 5 วิชา + ลงทะเบียน — ห้ามใช้บน production
```

**ก่อนบอกว่างานเสร็จ:** `npm run lint` ผ่าน + `npx prettier --check src public/js tests scripts` ผ่าน + `npm test` ผ่านทั้งหมด

## โครงสร้างโดยย่อ

`src/routes/` (endpoint) → `src/services/` (logic ร่วม) → `src/db/index.js` (pg wrapper) · `src/middleware/` (auth, rate limit, audit, headers) · `src/utils/` (วันที่, รหัสผ่าน) · `public/js/{core,components,pages,app}` · `tests/*.test.js`
รายละเอียดเต็มอยู่ใน ARCHITECTURE.md ข้อ 3

## สไตล์โค้ด

- CommonJS ฝั่ง server (`require`) · ES modules ฝั่งหน้าเว็บ (`import`, ใส่นามสกุล `.js` เสมอ)
- **คอมเมนต์เป็นภาษาไทย** สั้น อธิบาย "ทำไม" · หัว route ใช้รูปแบบ `// ================= ชื่อ =================`
- ข้อความ error / toast / แจ้งเตือน เป็นภาษาไทยที่ผู้ใช้ทั่วไปเข้าใจ บอกวิธีแก้ถ้าทำได้
- ตอบ error เป็น JSON `{ error: '...' }` (บางกรณีมี `code`, `conflicts`) · 400 ข้อมูลผิด · 401 ไม่ได้ล็อกอิน · 403 ไม่มีสิทธิ์ · 404 ไม่พบ · 409 ชน/ขัดแย้ง · 429 ถี่เกิน
- เขียนให้เหมือนโค้ดรอบข้าง: ความยาว ชื่อตัวแปร ความหนาแน่นของคอมเมนต์

## กฎที่ห้ามพัง

1. **SQL ใช้ `?` placeholder เท่านั้น** ห้ามต่อค่าจากผู้ใช้เข้า SQL
   - ⚠️ wrapper แปลง **ทุก** `?` ในข้อความ SQL เป็น `$n` — ห้ามมี `?` ตัวจริงในข้อความ SQL (เช่นใน string literal หรือ operator jsonb `?`)
   - `db.run('INSERT ...')` ต่อท้าย `RETURNING id` ให้เอง → ตารางที่ไม่มีคอลัมน์ `id` ต้องเขียน `RETURNING ... AS id` เอง
   - COUNT/bigint ถูกแปลงเป็น number แล้ว
2. **ทุก endpoint ใหม่:** `verifyToken` + `requireRole(...)` + เช็คความเป็นเจ้าของในตัว handler · id ผู้ทำรายการใช้ `req.user.id` ห้ามรับจาก body
3. **วันที่ "วันนี้" ฝั่ง server ใช้ `localToday()`** (เวลาไทย) ห้ามใช้ `new Date().toLocaleDateString()` ตรง ๆ — server จริงเป็น UTC
4. **เวลาเทียบเป็นนาที** ด้วย `timeToMinutes()` ห้ามเทียบข้อความ `HH:MM`
5. **ตั้งรหัสผ่านที่ไหนต้องผ่าน `passwordProblem()`** (`src/utils/password.js`)
6. **หน้าเว็บ: ข้อมูลจากผู้ใช้/ฐานข้อมูลที่ใส่ลง HTML ต้อง `esc()`** · ห้ามสคริปต์ inline หรือ `onclick=` ใน HTML (CSP บล็อก)
7. **ตารางใหม่** = เพิ่มใน `src/db/schema.sql` (`IF NOT EXISTS`) + บรรทัด `ALTER TABLE x ENABLE ROW LEVEL SECURITY;` + พิจารณาเพิ่มในการลบผู้ใช้/วิชา (`routes/admin.js`)
8. **คอลัมน์ใหม่ในตารางเดิม** = `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` ท้าย schema.sql (แก้ `CREATE TABLE` ไม่มีผลกับตารางที่มีอยู่แล้ว)
9. **หลายคำสั่งที่ต้องสำเร็จพร้อมกัน** ใช้ `await db.transaction(async () => { ... })`
10. **แจ้งเตือน** ใช้ `notifyStudents(users, courseId, message)` (บันทึกในระบบ + คิวอีเมลเบื้องหลัง) ไม่ต้องห่อ try/catch เรื่องอีเมล แต่ห่อถ้าไม่อยากให้ error ของการบันทึกทำให้คำขอล้ม
11. **รับค่าจากผู้ใช้:** ตรวจรูปแบบ/ความยาวกลางอยู่ที่ `src/middleware/validate.js` (ช่องใหม่ที่ยาวได้มากกว่า 1,000 ตัว ให้เพิ่มใน `LIMITS`) · router ใหม่ที่มี `:xxxId` เรียก `idParams(router, ...)` · อีเมลใช้ `normEmail()` · ข้อความใช้ `cleanText()`
12. **ค่าที่ห้ามซ้ำ** บังคับด้วย unique index ใน schema.sql + `INSERT ... ON CONFLICT DO NOTHING` แล้วเช็ค `result.changes` (เช็คด้วย SELECT ก่อน INSERT อย่างเดียวไม่พอเมื่อคำขอมาพร้อมกัน)
13. **ไฟล์ `.env` และรหัสลับห้ามขึ้น git / ห้ามพิมพ์ออกมา** — ถ้าต้องเช็คค่าใน `.env` ให้แสดงแค่ความยาวหรือปิดบัง

## งานที่ทำบ่อย

**เพิ่ม endpoint**
1. เพิ่มใน `src/routes/<เรื่อง>.js` ใช้ path เต็ม (ทุก router mount ที่ `/`) — ไฟล์ใหม่ต้องเพิ่มใน `routes` ของ `src/app.js`
2. เปลี่ยนข้อมูล → เพิ่มชื่อภาษาไทยใน `ACTIONS` ของ `src/middleware/audit.js` (key = `METHOD /path/:param` ตรงกับที่ประกาศ)
3. ถ้าเสี่ยงโดนยิงรัว → เพิ่มตัวจำกัดใน `src/middleware/rate-limit.js`
4. เขียนทดสอบใน `tests/` (ไฟล์เดิมที่เกี่ยวข้อง หรือ `<เรื่อง>.test.js` ใหม่ — run.js หาไฟล์ `*.test.js` เอง)

**เพิ่มหน้า/เมนู**
1. ฟังก์ชัน `export async function viewXxx(el)` ใน `public/js/pages/<กลุ่ม>.js` วาดลง `el` ด้วย `pageHead()`, `table()`, `field()` จาก `core/ui.js`
2. เพิ่มใน `MENUS` ของ `public/js/app/router.js` (ต่อ role) + ไอคอนใน `MENU_ICONS` ของ `core/nav.js` (ชื่อ Bootstrap Icons)
3. ต้องวาดใหม่หลังบันทึก → เรียก `route()` จาก `core/nav.js` (ห้าม import router ตรง = import วนกัน)
4. CSS ใช้ตัวแปรสีใน `:root` และ `[data-bs-theme='dark']` (ห้ามใส่สีตายตัวที่ไม่รองรับธีมมืด) · ตรวจจอ ≤ 820px ด้วย
5. ถามยืนยัน/ถามเหตุผลใช้ `await confirmDialog()` / `await promptDialog()` จาก `core/ui.js` (ห้าม `confirm()` / `prompt()` ของเบราว์เซอร์) · ฟอร์มผูกด้วย `bindForm()` — error แสดงในฟอร์มเหนือปุ่มให้เอง (โยน error ออกจาก handler ได้เลย) · ขนาดตัวอักษรใช้ตัวแปร `--fs-*` (เล็กสุด `--fs-xs` = 0.8125rem)

**แก้กฎตารางชน** → `src/services/schedule.js` / `src/services/rooms.js` แล้วรัน `npm test -- dated-clash rooms regressions features`

## การทดสอบ

- ชุดทดสอบเรียก API จริงบน server ทดสอบ (พอร์ต 3999) — ห้ามมีโปรแกรมอื่นใช้พอร์ต 3999 / 54330 ขณะรัน
- ทุกชุดเริ่มจากฐานข้อมูลว่าง + `admin@t.com` / `admin123` · ผู้ใช้อื่นสร้างเองในชุด (รหัสผ่าน ≥ 8 ตัว เช่น `pass1234`)
- วันที่ในทดสอบให้ใช้ "สัปดาห์หน้า" (ระบบไม่รับวันที่ผ่านไปแล้ว) — ดูตัวอย่างใน `tests/room-week.test.js`
- สมัครสมาชิกจำกัด 5 ครั้ง/ชม. ต่อ IP ต่อชุด → สร้างผู้ใช้ด้วย `POST /admin/users` แทนถ้าไม่ได้ทดสอบการสมัคร · สมัครแบบยืนยันแล้วใช้ `registerVerified()`
- โมดูลหน้าเว็บทดสอบใน Node ด้วย `importFrontend('components/xxx.js')` (`tests/frontend.js`)
- บัคใหม่ที่แก้ ให้เพิ่มทดสอบที่จับบัคนั้นได้

## Git และการสื่อสารกับผู้ใช้

- ผู้ดูแล repo **เพิ่งเริ่มใช้ git** และสื่อสารเป็นภาษาไทย: อธิบายเป็นภาษาไทยแบบง่าย ทีละขั้น
- **ถามก่อน commit และก่อน push ทุกครั้ง** · ห้าม force push / ลบ branch / rewrite history ถ้าไม่ได้รับคำยืนยันชัดเจน
- ก่อน commit: ตรวจว่าไม่มี `.env`, `data/`, `backups/`, `tests/.pgdata` และ**ค่าใน `.env` ไม่อยู่ใน diff**
- ข้อความ commit ภาษาไทย บรรทัดแรกสรุปสั้น ตามด้วยรายการสิ่งที่เปลี่ยน · branch หลักคือ `main` (GitHub private: BiscuitsCaramail/class-schedule)
- ห้าม deploy หรือแก้ฐานข้อมูลจริง (Supabase) เองถ้าไม่ได้รับคำสั่ง — `npm run db:init` / seed บน `DATABASE_URL` จริงต้องถามก่อน

## ข้อควรระวัง (Gotchas)

- **Windows + Git Bash:** `curl` ส่งภาษาไทยใน argument เพี้ยนเป็น `?` — ทดสอบ API ที่มีภาษาไทยด้วย Node `fetch` แทน · ค่า env ที่มี `/` (เช่น `TZ=Asia/Bangkok`) อาจถูก Git Bash แปลงเป็น path
- **`TRUST_PROXY`** ค่าเริ่มต้น 1 (Railway/Render) — เปิด server ตรงโดยไม่มี proxy ต้องตั้ง `false` ไม่งั้น rate limit ต่อ IP ถูกหลบด้วย `X-Forwarded-For` ปลอม
- **Supabase:** ทุกตารางเปิด RLS แล้ว (ไม่มี policy) — ตัวระบบต่อด้วย `postgres` ซึ่งข้าม RLS ได้ · ถ้าวันหนึ่งต่อด้วย role อื่นต้องเพิ่ม policy
- **Rate limit อยู่ในหน่วยความจำ** — รีสตาร์ทแล้วนับใหม่ และใช้ได้กับ server เครื่องเดียวเท่านั้น
- **คิวอีเมลอยู่ในหน่วยความจำ** — server ล่มกลางทาง อีเมลที่ค้างหายได้ (แจ้งเตือนในระบบไม่หาย) · Gmail ส่วนตัวส่งได้ ~500 ฉบับ/วัน
- **ไม่มีตัวลบผู้ใช้แบบ cascade อัตโนมัติ** — `DELETE /admin/users/:id` และ `DELETE /admin/courses/:id` ลบตารางที่เกี่ยวข้องเองทีละตาราง ตารางใหม่ที่อ้างถึง user/course ต้องเพิ่มที่นั่นด้วย
- ปัญหาที่รู้แล้วแต่ยังไม่แก้ (อย่าแปลกใจ): PRD ข้อ 7 (B9–B12)
- **ข้อมูลทดสอบชนกันเอง:** อาจารย์คนเดียวสอนหลายวิชาในชุดทดสอบ การจัดสอบ/ชดเชยอาจถูกปฏิเสธเพราะตารางอาจารย์ชนเอง (409) — ใช้อาจารย์คนละคนเมื่อไม่ได้ตั้งใจทดสอบเรื่องนั้น
