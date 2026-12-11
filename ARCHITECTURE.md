# ARCHITECTURE

ภาพรวมโครงสร้างของระบบตารางเรียนและแจ้งเตือน สำหรับคนที่จะแก้หรือดูแลโค้ด อ่านไฟล์นี้ก่อนจะรู้ว่า **อะไรอยู่ที่ไหน** และ **อะไรห้ามพัง**
รายละเอียดแต่ละไฟล์: [docs/system-overview.md](docs/system-overview.md) · ความต้องการของระบบ: [docs/PRD.md](docs/PRD.md) · แผนภาพ UML/ER: [docs/system-design.md](docs/system-design.md)

---

## 1. ภาพรวม

```mermaid
flowchart LR
  B["เบราว์เซอร์<br/>public/ (HTML + ES modules)"] -- "fetch JSON + Bearer token" --> E["Express 5<br/>src/app.js"]
  E --> M["middleware<br/>headers · rate limit · audit · auth"]
  M --> R["routes/ (11 ไฟล์ · 63 endpoint)"]
  R --> S["services/<br/>เช็คชน · ห้อง · แจ้งเตือน · OTP"]
  R --> D["db/ (pg wrapper)"]
  S --> D
  D --> P[("PostgreSQL<br/>Supabase หรือเครื่องอื่น")]
  S -- "คิวเบื้องหลัง" --> G["Gmail API (HTTPS)<br/>หรือ SMTP ในเครื่อง"]
```

| ชั้น | เทคโนโลยี |
|---|---|
| Runtime | Node.js 20+ (ทดสอบบน 24) · CommonJS |
| Web | Express 5 (error ใน async handler ถูกส่งต่อให้ error handler อัตโนมัติ) |
| ฐานข้อมูล | PostgreSQL ผ่าน `pg` (ใช้ Supabase ได้, SSL อัตโนมัติเมื่อไม่ใช่ localhost) |
| หน้าเว็บ | HTML + CSS + JavaScript ES modules **ไม่มี build step** · Bootstrap 5 + Bootstrap Icons เสิร์ฟจาก `node_modules` |
| ยืนยันตัวตน | JWT (`jsonwebtoken`) + ตาราง `user_sessions` · bcrypt |
| อีเมล | **Gmail API** ทาง HTTPS (บน Render — แผนฟรีปิดพอร์ต SMTP) หรือ nodemailer 10 + Gmail App Password (ในเครื่อง) |
| ทดสอบ | สคริปต์ทดสอบเอง (`tests/run.js`) + `embedded-postgres` · ESLint 9 · Prettier |

**Deploy:** Render แผนฟรี (สิงคโปร์, proxy 1 ชั้น, server ตั้งเวลาเป็น UTC) + Supabase · ตั้งค่าใน `render.yaml` · ขั้นตอน [docs/DEPLOY-RENDER.md](docs/DEPLOY-RENDER.md)

---

## 2. เส้นทางของ 1 คำขอ

```
คำขอ -> securityHeaders -> express.json -> validateBody -> express.static (public/, /vendor/*)
      -> limits.api (300/นาที/IP) -> auditMiddleware (ลงทะเบียนบันทึกตอนตอบกลับ)
      -> route: verifyToken -> requireRole(...) -> [rate limit เฉพาะ route] -> handler
      -> 404 JSON  |  errorHandler (500 = ข้อความกลาง ๆ ไม่มี stack · log ไม่มีข้อมูลส่วนตัว)
```

ตัวอย่าง "อาจารย์งดเรียน": `POST /courses/:id/cancel-once`
1. `verifyToken` ถอด JWT → เช็คบัญชี `active` + session (`sid`) ยังอยู่ → `req.user = { id, role(ล่าสุดจาก DB), sid, ... }`
2. `requireRole('teacher')`
3. handler: `checkUpcomingDate` (เทียบกับ `localToday()` เวลาไทย) → `teachableCourse` (เป็นผู้สอน?) → วันตรงวันเรียน? → ไม่ซ้ำ? → INSERT
4. `notifyStudents()` → บันทึก `notifications` ทุกคนในคำสั่งเดียว → ตอบกลับ → อีเมลออกจากคิวเบื้องหลัง
5. `auditMiddleware` บันทึก `audit_logs` เมื่อคำตอบเป็น < 400 (ชื่อการกระทำจาก `ACTIONS['POST /courses/:courseId/cancel-once']`)

---

## 3. แผนที่โค้ด (Codemap)

```
server.js               ตรวจ .env -> รอ db.ready (สร้างตาราง) -> listen · SIGTERM รอคิวอีเมล ≤ 10 วิ
src/
  config.js             อ่าน .env ที่เดียว (ไฟล์อื่นห้ามอ่าน process.env เอง ยกเว้น datetime.js -> APP_TIMEZONE)
  app.js                createApp(): ลำดับ middleware + รวม router ทั้งหมด + 404 + errorHandler
  db/index.js           pg wrapper: get / all / run / transaction / lock · `?` -> $1..$n · INSERT ได้ RETURNING id อัตโนมัติ
  db/schema.sql         โครงสร้าง 15 ตาราง รันทุกครั้งที่เปิด server (IF NOT EXISTS) + เปิด RLS ทุกตาราง
  middleware/
    auth.js             verifyToken, requireRole
    rate-limit.js       ตัวจำกัดทั้งหมด (express-rate-limit, เก็บในหน่วยความจำ) · เพดานส่งอีเมลรหัสยืนยันนับในฐานข้อมูลที่ services/otp.js
    error-handler.js    errorHandler: ตอบ 500 ข้อความกลาง ๆ + log เฉพาะ code/constraint/message/stack (ไม่มี detail/query string)
    audit.js            บันทึก audit_logs อัตโนมัติ + ตาราง ACTIONS (ชื่อภาษาไทยของแต่ละ route) + ซ่อนรหัส
    security-headers.js CSP, X-Frame-Options, nosniff, Referrer-Policy, HSTS (เมื่อ HTTPS)
    validate.js         ตรวจข้อมูลกลาง: body ห้าม object/array + ความยาวต่อช่อง (LIMITS) · idParams() · normEmail/isEmail/cleanText
  routes/               แต่ละไฟล์ประกาศ path เต็มเอง แล้ว mount ที่ '/' ทั้งหมด (ACTIONS ใน audit.js อิง path นี้)
    auth.js             สมัคร OTP ล็อกอิน refresh logout เปลี่ยนรหัส
    courses.js          สร้าง/แก้/ดูวิชา เปลี่ยนห้อง ตารางนักศึกษาในวิชา
    course-teachers.js  ผู้สอนร่วม
    class-changes.js    สอบ งด ชดเชย undo ยกเลิกฉุกเฉิน
    students.js         ลงทะเบียน + ตาราง/สอบ/งด/ชดเชยของนักศึกษา
    teachers.js         ข้อมูลสำหรับอาจารย์
    rooms.js            ห้อง ห้องว่าง ตารางใช้ห้อง (รายวัน/รายสัปดาห์) การจอง
    admin.js            ผู้ใช้ อนุมัติ role รีเซ็ตรหัส ลบวิชา ประกาศ audit log
    dashboard.js        สถิติอาจารย์ / ภาพรวมผู้ดูแล
    notifications.js    การแจ้งเตือนของฉัน · จำนวนที่ยังไม่อ่าน · ทำเครื่องหมายอ่านแล้ว
    reports.js          รายงานปัญหา
  services/             logic ที่หลาย route ใช้ร่วมกัน (ไม่รู้จัก req/res)
    schedule.js         findTeacherClash, findDatedClash, checkDatedSlot, findStudentConflicts
    rooms.js            findActiveRoom, findRoomClash, roomUsageBetween
    teachers.js         TEACHES_SQL (เจ้าของ + ผู้สอนร่วม), teachableCourse, courseTeachers
    students.js         getCourseStudents, canViewStudent (กฎว่าใครดูข้อมูลนักศึกษาคนไหนได้)
    notify.js           notifyStudents (บันทึก + คิวอีเมลเบื้องหลัง), sendEmail, SMS จำลอง
    otp.js / tokens.js  ออก OTP / ออก JWT
    stats.js            ช่วงวันที่และ SQL สถิติของ dashboard
    cleanup.js          ล้างข้อมูลเก่าทุก 24 ชม. (`otp_sends` ทุกชั่วโมง) (session หมดอายุ, บัญชีไม่ยืนยัน, แจ้งเตือนเก่า, audit log ถ้าตั้งไว้)
  utils/
    datetime.js         localToday (เวลาไทยเสมอ), isValidDate, checkUpcomingDate, timeToMinutes, ...
    password.js         passwordProblem (≥ 8 ตัว, ≤ 72 ไบต์) — ทุกจุดที่ตั้งรหัสผ่านใช้ตัวนี้
public/
  index.html            หน้าเดียว (SPA) · โหลด js/theme-init.js (สคริปต์ธรรมดา) + js/main.js (module)
  css/style.css         ธีม (ตัวแปร CSS สว่าง/มืด) + responsive (≤ 820px ตารางเป็นการ์ด)
  js/
    main.js             จุดเริ่ม: ผูก event + ฉีด route() และตัวจัดการ 401
    core/               api.js (fetch + 401), session.js, ui.js (modal/form/table/esc), nav.js, format.js, constants.js, dom.js
    components/         timetable.js (ตารางรายสัปดาห์ + ลากวาง + ระบายช่องไม่ว่าง), room-picker.js (ห้องว่างตามวัน-เวลาในฟอร์ม), day-availability.js (แถบช่วงที่ทุกคนว่างในฟอร์มชดเชย/สอบ), charts.js, date-range.js
    pages/              หน้าของแต่ละกลุ่ม: student, teacher, courses, rooms, admin, reports, common
    app/                router.js (MENUS ต่อ role), auth.js, session-watch.js, theme.js
scripts/                create-admin, init-db, seed-rooms, seed-demo
tests/                  run.js (ตัวรัน) + *.test.js (22 ชุด, 1,108 ข้อ) + helpers.js + frontend.js (โหลดโมดูลหน้าเว็บใน Node)
docs/                   PRD, system-design (UML), system-overview, project-full-summary
```

---

## 4. ข้อมูล (15 ตาราง)

```mermaid
erDiagram
  users ||--o{ courses : "เป็นเจ้าของ (teacher_id)"
  users ||--o{ course_teachers : "สอนร่วม"
  courses ||--o{ course_teachers : ""
  users ||--o{ enrollments : "ลงทะเบียน"
  courses ||--o{ enrollments : ""
  courses ||--o{ cancelled_classes : "งด (ต่อวันที่)"
  courses ||--o{ makeup_classes : "ชดเชย"
  courses ||--o{ exams : "สอบ"
  users ||--o{ notifications : "ได้รับ"
  users ||--o{ user_sessions : "ล็อกอิน"
  users ||--o| email_otps : "OTP"
  users ||--o{ room_bookings : "จอง"
```

- **ตารางไม่เก็บเวลาซ้ำ:** นักศึกษาอ้างวิชาผ่าน `enrollments` แก้เวลาวิชาครั้งเดียวทุกคนเห็น
- **งด/ชดเชยไม่แก้ `courses`:** เป็นรายการแยกต่อวันที่ สัปดาห์ถัดไปกลับเป็นปกติเอง · สอนชดเชย = แถวใน `cancelled_classes` (วันเดิม) + แถวใน `makeup_classes`
- **ห้องอ้างด้วยรหัส (ข้อความ) ไม่ใช่ FK** — เทียบแบบไม่สนตัวพิมพ์ (`LOWER()`) · `rooms` มี unique index บน `LOWER(code)`
- **`otp_sends`** = ประวัติการส่งอีเมลรหัสยืนยัน 1 แถวต่อ 1 ฉบับ (อีเมล + เวลา) ไว้นับโควตา ไม่ผูก `users` · คอลัมน์อีเมลเก็บ key นับโควตา (`emailQuotaKey` รวม alias `+tag`/จุด gmail) ไม่ใช่อีเมลจริง · ลบแถวเก่ากว่า 1 วันทุกครั้งที่จองโควตา + cleanup ทุกชั่วโมง
- **`audit_logs`, `problem_reports` ไม่มี FK ไป `users`** และเก็บชื่อ/role ไว้ในตัว → ลบผู้ใช้แล้วประวัติยังอ่านได้
- วันที่เก็บเป็นข้อความ `YYYY-MM-DD` · เวลา `HH:MM` · เวลาบันทึก (`created_at`, `sent_at`) เป็นข้อความ UTC `YYYY-MM-DD HH:MM:SS`
- **กันข้อมูลซ้ำด้วยฐานข้อมูล** (ไม่ใช่แค่เช็คในโค้ด): unique index `enrollments(student_id, course_id)`, `cancelled_classes(course_id, cancel_date)`, `makeup_classes(course_id, original_date)`, `users(LOWER(email))` — โค้ดใช้ `INSERT ... ON CONFLICT DO NOTHING` แล้วดู `changes`
- อีเมลเก็บเป็นตัวพิมพ์เล็กเสมอ (`normEmail`)
- เปลี่ยนโครงสร้าง: แก้ `schema.sql` ด้วย `CREATE ... IF NOT EXISTS` / `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` (รันซ้ำได้ ไม่มีระบบ migration แยก)

---

## 5. เรื่องสำคัญที่ใช้ทั้งระบบ

### 5.1 สิทธิ์ (Authorization)
- **สองชั้นเสมอ:** `requireRole` ระดับ route + เช็คความเป็นเจ้าของใน handler (เช่น `teachableCourse`, `canViewStudent`, `WHERE id = ? AND course_id = ?`)
- id ของผู้ทำรายการมาจาก token (`req.user.id`) เท่านั้น ไม่รับจาก body
- role อ่านจากฐานข้อมูลทุกคำขอ เปลี่ยน role มีผลทันที

### 5.2 Session
- JWT ฝัง `{ id, role, sessionStart, sid }` อายุ `JWT_EXPIRES_IN` (1h) · `POST /auth/refresh` ต่ออายุได้ไม่เกิน `SESSION_MAX_HOURS` (12) นับจาก `sessionStart`
- **จดจำเครื่องนี้** (นักศึกษาเท่านั้น, `POST /login` ส่ง `remember: true`): token มี `remember: true` อายุ `REMEMBER_DAYS` (30) วัน · แถว `user_sessions` หมดอายุตามนั้น (`sessionMaxSeconds()` ใน `services/tokens.js`) · หน้าเว็บไม่ออกเองเมื่อไม่ใช้งาน · `verifyToken` ปฏิเสธ token จดจำของบัญชีที่ไม่ใช่นักศึกษาแล้ว (กัน token 30 วันได้สิทธิ์ role ใหม่)
- `user_sessions` = รายการ session ที่ยังใช้ได้ · logout / เปลี่ยนรหัส / รีเซ็ตรหัส = ลบแถว → token ที่มี `sid` นั้นได้ 401 `SESSION_REVOKED` ทันที
- หน้าเว็บเก็บ token ใน `localStorage` (ใช้ร่วมทุกแท็บ) · ไม่มี cookie จึงไม่มี CSRF · กัน XSS ด้วย `esc()` + CSP

### 5.3 การเช็คตารางชน (หัวใจของระบบ — `services/schedule.js`, `services/rooms.js`)
| ใช้ตอน | ฟังก์ชัน | เช็คอะไร |
|---|---|---|
| สร้าง/แก้วิชา, เพิ่มผู้สอนร่วม | `findTeacherClash` | คาบประจำของอาจารย์ทุกสัปดาห์ |
| แก้วัน-เวลาวิชา | `findStudentConflicts` | คาบประจำของนักศึกษาในวิชา |
| สอบ ชดเชย undo | `checkDatedSlot` → `findDatedClash` | ผู้สอนทุกคน + นักศึกษาทุกคน **ในวันที่นั้นจริง** (คาบที่ถูกงด = ว่าง, ชดเชย/สอบ = ไม่ว่าง) |
| ทุกที่ที่ใช้ห้อง | `findRoomClash` | คาบประจำ สอบ ชดเชย การจอง (ระบุวันที่ หรือวันในสัปดาห์) |
| ลงทะเบียน | ใน `routes/students.js` + `findDatedClash` | คาบประจำ + สอบ/ชดเชยที่ยังไม่ถึงวัน ทั้งของวิชาใหม่และวิชาที่ลงไว้ |

ช่วงเวลาทับกัน: `start1 < end2 && end1 > start2` โดยแปลงเป็นนาทีด้วย `timeToMinutes` เสมอ

### 5.4 เวลาและวันที่
- `localToday()` คืนวันที่ **เวลาไทย** (`APP_TIMEZONE`, ค่าเริ่มต้น `Asia/Bangkok`) ไม่ว่า server จะตั้งเขตเวลาอะไร — hosting ส่วนใหญ่เป็น UTC
- วันที่ `YYYY-MM-DD` ถูกอ่านเป็น "เที่ยงคืนเวลาเครื่อง" ใน `getDayOfWeekFromDate`/`shiftDate` ซึ่งให้วันในสัปดาห์ถูกต้องทุกเขตเวลา
- หน้าเว็บ `core/format.js` `today()` / `nowTime()` ก็ใช้ **เวลาไทย** (`Asia/Bangkok`) เหมือน server ไม่ว่าเครื่องผู้ใช้ตั้งเขตเวลาอะไร
- **ข้อความถึงผู้ใช้ (error / แจ้งเตือน / อีเมล) ใช้วันที่และชื่อวันภาษาไทยเสมอ**: `thaiDate()` / `dayThai()` ใน `utils/datetime.js` — ฐานข้อมูลยังเก็บ `YYYY-MM-DD` / `Monday`

### 5.5 แจ้งเตือน (`services/notify.js`)
1. INSERT `notifications` ทุกผู้รับในคำสั่งเดียว (`unnest(?::int[])`) → เมนู "การแจ้งเตือน" เห็นทันที · `notifyStudents(users, courseId, message, { kind, date })` — `kind`/`date` (ไม่บังคับ) ให้หน้าเว็บแสดงประเภทและลิงก์ไปสัปดาห์นั้น · `read_at` = อ่านแล้ว (ตัวเลขข้างเมนูจาก `GET /notifications/unread-count`)
2. SMS จำลอง (console)
3. อีเมลเข้า **คิวในหน่วยความจำ** ส่งทีละฉบับเบื้องหลัง — คำขอไม่ต้องรอ · ปิด server รอคิว ≤ 10 วิ · server ล่ม = อีเมลค้างคิวหาย (แจ้งเตือนในระบบยังครบ)
- OTP ส่งแบบรอผล (`sendEmail`) เพราะต้องบอกผู้ใช้ว่าส่งสำเร็จไหม · ไม่ได้ตั้ง Gmail = ไม่ส่งอีเมล (นอก production พิมพ์ OTP ใน console)

### 5.6 Rate limit (`middleware/rate-limit.js`, เก็บในหน่วยความจำ = server เครื่องเดียว)
| ตัวจำกัด | key | ขีด |
|---|---|---|
| `api` | IP | 300 คำขอ/นาที |
| `loginPerAccount` | IP + อีเมล | ผิด 5 ครั้ง/15 นาที |
| `loginPerEmail` | อีเมล (ไม่สน IP) | ผิด 10 ครั้ง/15 นาที |
| `loginPerIp` | IP | ผิด 20 ครั้ง/15 นาที |
| `register` / `otpResend` | IP | 5 ครั้ง/ชม. |
| `otpVerify` | IP + อีเมล | ผิด 10 ครั้ง/15 นาที |
| `passwordChange` / `problemReport` | ผู้ใช้ | 5 ผิด/15 นาที · 10 รายงาน/ชม. |

**โควตาส่งอีเมลรหัสยืนยัน** (`/register` + `/register/resend` รวมกัน) ไม่ใช่ตัวจำกัดข้างบน — นับในตาราง `otp_sends` ที่ `reserveOtpSend` (`services/otp.js`) ก่อนส่งจริง: **3 ฉบับ/3 ชม. ต่ออีเมล · 60/ชม. และ 200/วัน ทั้งระบบ** · ใช้ `db.lock('otp-send')` ให้คำขอพร้อมกันต่อคิวนับ และไม่ย้อนกลับเมื่อ client ตัดการเชื่อมต่อ (รายละเอียด Full_System.md หัวข้อ 8.7)

IP จริงมาจาก `trust proxy` = `TRUST_PROXY` (ค่าเริ่มต้น 1 = proxy 1 ชั้นแบบ Railway/Render · เปิด server ตรงต้องตั้ง `false`)

### 5.7 Audit Log (`middleware/audit.js`)
บันทึกอัตโนมัติทุก POST/PUT/PATCH/DELETE ที่สำเร็จ + ล็อกอินที่ผิด (ยกเว้น `SKIP`: `POST /auth/refresh`, `POST /notifications/read`) · ชื่อการกระทำจาก `ACTIONS` (key = `METHOD /path/ของ/route`) · handler เติมข้อมูลได้ผ่าน `res.locals.audit = { actor, details, emergency, targetId }` · ซ่อนค่าที่ key มี pass/otp/token/secret

### 5.8 หน้าเว็บ
- SPA ไฟล์เดียว · เมนูต่อ role ใน `app/router.js` (`MENUS`) · หน้า = ฟังก์ชัน `(el) => Promise` วาดลง `#view` · URL เป็น `#ชื่อเมนู`
- **กัน import วนกัน:** หน้าใดอยากวาดใหม่ให้เรียก `route()` จาก `core/nav.js` (router ฉีดตัวจริงไว้ตอนเริ่ม) · `api.js` แจ้ง 401 และ "คำขอช้า" (server ตื่นจากหลับ) ผ่านตัวจัดการที่ `main.js` ฉีดไว้ · เน็ตหลุด = Error ภาษาไทย `code: NETWORK`
- HTML สร้างด้วย template string → **ข้อมูลจากผู้ใช้ต้องผ่าน `esc()` ทุกครั้ง** · CSP ห้ามสคริปต์ในหน้า HTML (inline) และจากโดเมนอื่น
- `components/timetable.js`: ตารางรายสัปดาห์ (วัน = แถว, เวลา = คอลัมน์) · ลากคาบด้วย Pointer Events → `dropTime()` ปัดทีละ 15 นาที → หน้าอาจารย์เปิดฟอร์มสอนชดเชย

---

## 6. การทดสอบ

- `npm test` → `tests/run.js`: เปิด PostgreSQL ชั่วคราว (`embedded-postgres` พอร์ต 54330, ข้อมูลที่ `tests/.pgdata`) → **ทุกชุด: ล้างฐานข้อมูล → สร้าง admin (`admin@t.com` / `admin123`) → เปิด server พอร์ต 3999 → รันชุด → ปิด**
- ไม่ส่งอีเมลจริง (ล้างค่า Gmail) · รหัส OTP อ่านจาก log ของ server (`tests/.logs/server.log`)
- เรียก API จริงผ่าน `helpers.js` (`call`, `expect`, `check`) · ทดสอบโมดูลหน้าเว็บใน Node ผ่าน `frontend.js` (`importFrontend`)
- ชุดทดสอบเป็นอิสระต่อกัน · rate limit เริ่มนับใหม่ทุกชุด (server ใหม่)

---

## 7. การตั้งค่า (`.env`)

| ค่า | จำเป็น | ความหมาย |
|---|---|---|
| `DATABASE_URL` | ✅ | PostgreSQL (Supabase: ใช้แบบ Session pooler) |
| `JWT_SECRET` | ✅ | สุ่มยาว ๆ ห้ามซ้ำกับที่อื่น |
| `GMAIL_USER`, `GMAIL_APP_PASSWORD` | | ไม่ใส่ = ไม่ส่งอีเมล (สมัครเองใช้ไม่ได้บน production) |
| `PORT` | | ค่าเริ่มต้น 3000 (hosting กำหนดเอง) |
| `JWT_EXPIRES_IN`, `SESSION_MAX_HOURS` | | 1h, 12 |
| `REMEMBER_DAYS` | | 30 (นักศึกษาที่ติ๊ก "จดจำเครื่องนี้" อยู่ในระบบได้กี่วัน) |
| `TRUST_PROXY` | | ค่าเริ่มต้น 1 · เปิด server ตรงไม่มี proxy ต้องเป็น `false` |
| `APP_TIMEZONE` | | ค่าเริ่มต้น `Asia/Bangkok` |
| `DATABASE_SSL` | | บังคับเปิด/ปิด SSL (ปกติเลือกให้อัตโนมัติ) |
| `DATABASE_CA_CERT` | | เนื้อ PEM ของ CA ฐานข้อมูล · ใส่ = ตรวจใบรับรองจริง · ไม่ใส่ = เข้ารหัสแต่ไม่ตรวจ (แบบเดิม) |
| `ALLOWED_EMAIL_DOMAINS` | | เช่น `mail.xxx.ac.th,xxx.ac.th` · ใส่ = สมัครเองได้เฉพาะโดเมนนั้น · ไม่ใส่ = ทุกโดเมน |
| `NODE_ENV` | | `production` = ไม่พิมพ์ OTP ใน console |
| `UNVERIFIED_ACCOUNT_DAYS`, `NOTIFICATION_RETENTION_DAYS`, `AUDIT_RETENTION_DAYS` | | ล้างข้อมูลเก่า (วัน, 0 = ไม่ลบ) ค่าเริ่มต้น 7 / 365 / 0 |

---

## 8. สิ่งที่ต้องเป็นจริงเสมอ (Invariants)

1. ทุก endpoint (ยกเว้น `/register*`, `/login`) มี `verifyToken` และเช็คสิทธิ์ที่ server — หน้าเว็บซ่อนปุ่มเป็นแค่ความสะดวก
2. SQL ใช้ `?` placeholder เสมอ ห้ามต่อข้อความจากผู้ใช้เข้า SQL (ส่วนที่ประกอบได้คือค่าคงที่ในโค้ด เช่น `TEACHES_SQL`)
3. ข้อมูลจากผู้ใช้ที่วาดลง HTML ผ่าน `esc()` · อีเมลส่งเป็นข้อความล้วน (`text`)
4. "วันนี้" ฝั่ง server มาจาก `localToday()` เท่านั้น
5. ทุกจุดที่ตั้งรหัสผ่านใช้ `passwordProblem()` · เปลี่ยน/รีเซ็ตรหัสต้องลบ session อื่น
6. ตารางใหม่ต้องเพิ่ม `ALTER TABLE ... ENABLE ROW LEVEL SECURITY` ใน `schema.sql`
7. route ใหม่ที่เปลี่ยนข้อมูลควรมีชื่อภาษาไทยใน `ACTIONS` (ไม่มีก็บันทึกได้ แต่จะเห็นเป็น path)
8. หลายคำสั่งที่ต้องสำเร็จพร้อมกันใช้ `db.transaction()`
9. ห้ามมีรหัสลับในโค้ด/git — ทุกอย่างอยู่ใน `.env` (อยู่ใน `.gitignore`)
10. อีเมลผ่าน `normEmail()` ก่อนบันทึก/ค้นหาเสมอ · รหัสใน URL ผ่าน `idParams()` · ค่าที่ห้ามซ้ำบังคับด้วย unique index
