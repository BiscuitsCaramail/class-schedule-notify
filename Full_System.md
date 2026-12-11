# Full System — ระบบตารางเรียนและแจ้งเตือน (ฉบับเต็มสำหรับคนแก้โค้ด)

> **อัปเดตล่าสุด:** 16 ต.ค. 2569 · เขียนจากการอ่านโค้ดจริงทุกไฟล์ใน `src/`, `public/js/`, `scripts/`, `tests/`
> **อ่านไฟล์นี้ไฟล์เดียวแล้วต้องรู้:** ระบบทำอะไร · ข้อมูลอยู่ตารางไหน · endpoint ไหนทำอะไร ใครเรียกได้ · หน้าเว็บไหนเรียก API ไหน · กฎที่ห้ามพัง · ถ้าจะแก้เรื่อง X ต้องไปไฟล์ไหน

---

## 0. วิธีใช้เอกสารนี้ (สำหรับ AI / คนที่จะแก้โค้ด)

1. อ่านหัวข้อ 1–3 ให้รู้ภาพรวม แล้วกระโดดไป **หัวข้อ 13 "อยากแก้ X → ไปที่ไหน"**
2. **โค้ดคือความจริงสูงสุด** — ก่อนแก้ให้เปิดไฟล์ที่เอกสารชี้ แล้วเช็คว่ายังตรง (ชื่อฟังก์ชัน/บรรทัดอาจเลื่อน)
3. ลำดับความน่าเชื่อถือของเอกสาร: **โค้ด > Full_System.md > AGENTS.md / ARCHITECTURE.md > docs/PRD.md > docs/system-overview.md > docs/system-design.md > docs/project-full-summary.md** (ไฟล์ท้าย ๆ เก่ากว่า เช่น project-full-summary ยังเขียนว่ามี 24 endpoint ซึ่งไม่จริงแล้ว)
4. กฎการทำงานกับผู้ใช้ (ถามก่อน commit/push, ภาษาไทย, ห้ามแตะ `.env` ฯลฯ) อยู่ใน [AGENTS.md](AGENTS.md) — ต้องทำตามเสมอ
5. แก้โค้ดที่ทำให้เอกสารนี้ไม่ตรง → **แก้เอกสารนี้ในงานเดียวกัน**

ตรวจเร็ว ๆ ว่าเอกสารยังตรงกับโค้ดไหม:
```bash
grep -cE "router\.(get|post|put|patch|delete)\(" src/routes/*.js | awk -F: '{s+=$2} END {print s}'   # 63
grep -c "^CREATE TABLE" src/db/schema.sql                                                          # 15
ls tests/*.test.js | wc -l                                              # 22 (รวม 1,108 ข้อ)
```

### ศัพท์ที่ใช้บ่อยในเอกสารนี้

| คำ | ความหมายแบบง่าย |
|---|---|
| **endpoint / API** | คำสั่งหนึ่งตัวที่หน้าเว็บส่งไปที่ server เช่น `GET /notifications/me` = "ขอการแจ้งเตือนของฉัน" |
| **route / handler** | โค้ดฝั่ง server ที่ทำงานเมื่อมีคำขอเข้ามาที่ endpoint นั้น |
| **middleware** | "ด่านตรวจ" ที่ทุกคำขอต้องผ่านก่อนถึง handler (ตรวจสิทธิ์ จำกัดความถี่ บันทึกประวัติ) |
| **service** | โค้ดกฎที่หลาย route ใช้ร่วมกัน เช่น ตรวจเวลาชน — แก้ที่เดียวมีผลทุกที่ |
| **token (JWT) / session** | บัตรผ่านหลังเข้าสู่ระบบ หน้าเว็บแนบไปทุกคำขอ · session = รายการบัตรที่ยังใช้ได้ (ลบ = บัตรใช้ไม่ได้ทันที) |
| **role** | บทบาทผู้ใช้ 6 แบบ (`student` `teacher` `academic_staff` `room_staff` `system_admin` `admin`) |
| **transaction** | กลุ่มคำสั่งฐานข้อมูลที่ต้องสำเร็จพร้อมกัน ถ้าข้อใดพังให้ยกเลิกทั้งหมด (ROLLBACK) เช่น งดวันเดิม + เพิ่มคาบชดเชย |
| **race condition / lock** | คำขอ 2 อันมาพร้อมกันแล้วเห็นข้อมูลเก่าทั้งคู่จนบันทึกผิด · lock = ให้ต่อคิวทีละคำขอ |
| **unique index / ON CONFLICT** | ฐานข้อมูลบังคับห้ามซ้ำเอง (เช่น ลงวิชาเดิม 2 ครั้ง) ปลอดภัยกว่าเช็คในโค้ดอย่างเดียว |
| **409 / 400 / 403 …** | เลขสถานะที่ server ตอบ: 400 ข้อมูลผิด · 401 ยังไม่เข้าสู่ระบบ · 403 ไม่มีสิทธิ์ · 404 ไม่พบ · 409 ชนกัน · 429 ถี่เกินไป |
| **`esc()` / XSS** | แปลงข้อความจากผู้ใช้ก่อนใส่ในหน้าเว็บ กันคนแอบฝังโค้ดอันตราย (XSS) |
| **RLS** | ระบบสิทธิ์ระดับแถวของ Supabase — เปิดไว้ทุกตารางเพื่อปิดทางเข้าตรงจากภายนอก |
| **audit log** | ประวัติการใช้งาน: ใคร ทำอะไร เมื่อไร |
| **OTP** | รหัส 6 หลักใช้ครั้งเดียว ส่งทางอีเมลตอนสมัคร |
| **deploy** | นำโค้ดเวอร์ชันใหม่ขึ้นเว็บจริง (Render ทำเองเมื่อ push ขึ้น `main`) |

---

## 1. ระบบนี้คืออะไร

> 💡 **อธิบายง่าย ๆ:** เว็บที่รวมตารางเรียนของทั้งคณะไว้ที่เดียว อาจารย์งดเรียน/ย้ายคาบ/นัดสอบได้เอง ระบบเช็คให้ว่าไม่ชนกับใคร แล้วแจ้งนักศึกษาทุกคนทันที

ระบบเว็บของมหาวิทยาลัยไทย ใช้จัดการ **ตารางเรียนประจำสัปดาห์** และ **การเปลี่ยนแปลงครั้งเดียว** (งดเรียน · สอนชดเชย · สอบนอกเวลา · จองห้อง) โดย **เช็คตารางชนอัตโนมัติ** (อาจารย์ นักศึกษา ห้อง) ก่อนบันทึก และ **แจ้งเตือนผู้เกี่ยวข้องทันที** (ในระบบ + อีเมล)

- ผู้ใช้ 6 role: `student` นักศึกษา · `teacher` อาจารย์ · `academic_staff` เจ้าหน้าที่วิชาการ · `room_staff` เจ้าหน้าที่ห้องเรียน · `system_admin` ผู้ดูแลระบบ · `admin` แอดมิน
- **ข้อความทุกอย่างที่ผู้ใช้เห็นเป็นภาษาไทย** (error, toast, แจ้งเตือน, อีเมล)
- สถานะ: ใช้งานได้ครบตามขอบเขต · **deploy: Render แผนฟรี (สิงคโปร์) + Supabase** — ตั้งค่า `render.yaml` (build `npm ci --omit=dev`, Node 24, `NODE_ENV=production`, `JWT_SECRET` Render สุ่มให้) · ขั้นตอน [docs/DEPLOY-RENDER.md](docs/DEPLOY-RENDER.md) · push ขึ้น `main` = deploy ใหม่อัตโนมัติ · repo GitHub private `BiscuitsCaramail/class-schedule` branch `main`
- ไม่ใช่: ระบบเกรด/หน่วยกิต/ค่าเทอม · ไม่จัดตารางทั้งเทอมอัตโนมัติ

---

## 2. เทคโนโลยีและคำสั่ง

> 💡 **อธิบายง่าย ๆ:** ทั้งระบบเขียนด้วย JavaScript — ฝั่ง server ใช้ Node.js + Express (รับคำสั่งจากหน้าเว็บ) เก็บข้อมูลใน PostgreSQL · หน้าเว็บเป็นไฟล์ HTML/CSS/JS ธรรมดาที่เบราว์เซอร์โหลดได้ตรง ๆ · คำสั่งด้านล่างคือสิ่งที่พิมพ์ใน terminal เพื่อติดตั้ง รัน และทดสอบ

| ส่วน | ใช้อะไร |
|---|---|
| Server | Node.js ≥ 20 (ทดสอบบน 24) · **CommonJS** · Express 5 (error ใน async handler ส่งต่อให้ error handler เอง) |
| DB | PostgreSQL ผ่าน `pg` + wrapper ของเราเอง (`src/db/index.js`) · Supabase ได้ (SSL อัตโนมัติเมื่อไม่ใช่ localhost) |
| Auth | JWT (`jsonwebtoken`) + ตาราง `user_sessions` · bcrypt (รหัสผ่าน cost 10, OTP cost 8) |
| อีเมล | **Gmail API** ทาง HTTPS (`services/gmail-api.js`, ใช้บน Render) หรือ nodemailer 10 + Gmail App Password (SMTP, ในเครื่อง) · คิวในหน่วยความจำ |
| Rate limit | `express-rate-limit` 8 (หน่วยความจำ) |
| หน้าเว็บ | SPA ไฟล์เดียว `public/index.html` + **ES modules ไม่มี build step** · Bootstrap 5 + Bootstrap Icons เสิร์ฟจาก `node_modules` ที่ `/vendor/...` · ฟอนต์ IBM Plex Sans Thai จาก Google Fonts |
| ทดสอบ | สคริปต์เอง `tests/run.js` + `embedded-postgres` (พอร์ต 54330) · server ทดสอบพอร์ต 3999 |
| คุณภาพโค้ด | ESLint 9 (flat config) · Prettier (printWidth 120, singleQuote, ไม่มี trailing comma, arrowParens avoid) |

```bash
npm install
npm run dev            # nodemon (ต้องมี .env: DATABASE_URL + JWT_SECRET) — เฝ้า server.js, src/ (js, sql)
npm start              # ใช้งานจริง
npm test               # ทุกชุด · npm test -- rooms security (บางชุด) · npm test -- --verbose
npm run lint           # ESLint
npx prettier --check src public/js tests scripts
npm run format         # Prettier เขียนทับทั้ง repo
npm run db:init        # สร้าง/อัปเดตตารางใน DATABASE_URL (ปกติ server ทำเองตอนเปิด)
npm run create-admin -- "ชื่อ นามสกุล" email@x.com รหัสผ่าน8ตัวขึ้นไป   # ชื่อต้องเป็นภาษาไทยมีนามสกุล
npm run seed:rooms     # ห้องเริ่มต้น 7 ห้อง (A101 A102 B203 B205 C301 D101 "Hall A")
npm run seed:demo      # ผู้ใช้ role ละ 3 (รหัส demo1234, @example.com) + 5 วิชา + ลงทะเบียน — ห้ามใช้บน production
```

**ก่อนบอกว่างานเสร็จ:** lint ผ่าน + prettier --check ผ่าน + `npm test` ผ่านทั้งหมด

---

## 3. แผนที่ไฟล์ (ทุกไฟล์ที่มีความหมาย)

> 💡 **อธิบายง่าย ๆ:** `src/` = โค้ดฝั่ง server (ครัว) · `public/` = หน้าเว็บที่ผู้ใช้เห็น (หน้าร้าน) · `tests/` = โปรแกรมที่ลองใช้ระบบแทนคน · `scripts/` = คำสั่งช่วยดูแล · ในตารางคือชื่อไฟล์และฟังก์ชันสำคัญข้างใน (ชื่อในวงเล็บ `...` คือชื่อฟังก์ชันในโค้ด) — ฉบับอธิบายแบบไม่ใช้ศัพท์โปรแกรมอยู่ใน [System.md](System.md) ข้อ 7

### 3.1 Server

| ไฟล์ | หน้าที่ / ของสำคัญข้างใน |
|---|---|
| `server.js` | `assertRequiredConfig()` → รอ `db.ready` (รัน schema.sql) → `listen` → `startCleanup()` · SIGTERM/SIGINT: หยุดรับคำขอ รอคิวอีเมล ≤ 10 วิ |
| `src/config.js` | **ที่เดียวที่อ่าน `.env`** (ยกเว้น `utils/datetime.js` อ่าน `APP_TIMEZONE`, `services/cleanup.js` อ่านค่าวันเก็บข้อมูล) · `parseTrustProxy()` · `parseEmailDomains()` · `config.auth.{jwtSecret,tokenExpiresIn,sessionMaxHours,rememberDays}` · `config.email` · `config.database.{url,ssl,caCert}` · `config.registration.allowedEmailDomains` · `isProduction` |
| `src/app.js` | `createApp()`: ลำดับ middleware + รายชื่อ router 11 ไฟล์ใน `routes` + 404 JSON + `errorHandler` (500 ข้อความกลาง ๆ ไม่มี stack) |
| `src/db/index.js` | `db.get / all / run / transaction / lock / end / pool / ready` (รายละเอียดหัวข้อ 6.1) |
| `src/db/ssl.js` | `resolveDatabaseSsl({url, sslSetting, caCert})` → `{connectionString, ssl}` · เลือกใช้/ไม่ใช้ SSL และตรวจใบรับรองเมื่อมี `DATABASE_CA_CERT` (แยกไฟล์เพื่อทดสอบโดยไม่ต้องต่อฐานข้อมูล) |
| `src/db/schema.sql` | 15 ตาราง · รันทุกครั้งที่เปิด server (idempotent) · RLS ทุกตาราง · unique index กันซ้ำ |
| `src/middleware/auth.js` | `verifyToken` (JWT + session + บัญชี active + role ล่าสุดจาก DB · token `remember` ของบัญชีที่ไม่ใช่นักศึกษาแล้ว = 401 `SESSION_REVOKED`) · `requireRole(...roles)` |
| `src/middleware/validate.js` | `validateBody` (ทุกคำขอ) · `LIMITS` · `idParams(router, ...names)` · `isId` · `normEmail` · `isEmail` · `isAllowedEmailDomain` · `cleanText` · `cleanPhone` · `isPhone` · `PHONE_ERROR` · `cleanName` · `isThaiName` · `THAI_NAME_ERROR` |
| `src/middleware/rate-limit.js` | ตัวจำกัด 9 ตัว + `waitTextMs(ms)` (ข้อความเวลารอ นาที/ชั่วโมง) (หัวข้อ 8.7) · **ไม่มีตัวจำกัดการส่งอีเมลแล้ว** — เพดานส่งอีเมลรหัสยืนยันนับในฐานข้อมูลที่ `services/otp.js` `reserveOtpSend` · `limiter()` ไม่รองรับ `skipFailedRequests` โดยตั้งใจ (client ตัดการเชื่อมต่อแล้วตัวนับลด = หลบได้) |
| `src/middleware/error-handler.js` | `errorHandler` (ต้องวางหลัง route ทั้งหมด): ตอบ JSON ข้อความกลาง ๆ · log เฉพาะ 5xx ด้วย `errorLogLine(method, req.path, err)` — **ไม่พิมพ์ `err` ทั้งก้อน/`detail`/`parameters`/query string** |
| `src/middleware/audit.js` | `auditMiddleware` + **`ACTIONS`** (ชื่อไทยของทุก route ที่เปลี่ยนข้อมูล) + `sanitize` ซ่อนรหัส |
| `src/middleware/security-headers.js` | CSP, X-Frame-Options, nosniff, Referrer-Policy, COOP, Permissions-Policy, HSTS (เมื่อ HTTPS) |
| `src/routes/auth.js` | สมัคร · ยืนยัน OTP · ขอ OTP ใหม่ · ล็อกอิน · refresh · logout · เปลี่ยนรหัสตัวเอง |
| `src/routes/courses.js` | สร้าง/แก้วิชา · วิชาของอาจารย์ · วิชาทั้งหมด · เปลี่ยนห้องประจำ · ตารางนักศึกษาในวิชา |
| `src/routes/course-teachers.js` | ผู้สอนร่วม ดู/เพิ่ม/ลบ |
| `src/routes/class-changes.js` | สอบ · งด · ชดเชย · undo งด/ชดเชย · ยกเลิกสอบ · ยกเลิกฉุกเฉิน |
| `src/routes/students.js` | ลงทะเบียน · ตาราง/สอบ/งด/ชดเชยของนักศึกษา |
| `src/routes/teachers.js` | นักศึกษาของฉัน · การเปลี่ยนแปลงของวิชาที่สอน · รายชื่ออาจารย์ |
| `src/routes/rooms.js` | ห้อง (CRUD) · ห้องว่าง · ตารางใช้ห้องรายวัน/รายสัปดาห์ · จอง/ยกเลิกจอง |
| `src/routes/admin.js` | ผู้ใช้ (ดู/สร้าง/ลบ/role/อนุมัติ/ปฏิเสธ/รีเซ็ตรหัส) · ลบวิชา · ประกาศ · audit log |
| `src/routes/dashboard.js` | สถิติอาจารย์ · ภาพรวมผู้ดูแล (รวมหัวข้อรายงานปัญหา) |
| `src/routes/notifications.js` | การแจ้งเตือนของฉัน (100 ล่าสุด) · จำนวนที่ยังไม่อ่าน · ทำเครื่องหมายอ่านแล้ว |
| `src/routes/reports.js` | รายงานปัญหา: แจ้ง · ของฉัน · ทั้งหมด · อัปเดตสถานะ |
| `src/services/schedule.js` | `findTeacherClash` · `findDatedClash` · `checkDatedSlot` · `findStudentConflicts` (+ ภายใน `teacherCourses`) |
| `src/services/rooms.js` | `findActiveRoom` · `findRoomClash` · `roomClashMessage` · `roomUsageBetween` |
| `src/services/teachers.js` | `TEACHES_SQL` · `CO_TEACHER_NAMES_SQL` · `teachableCourse` · `courseTeachers` · `otherTeachers` (ผู้สอนคนอื่นของวิชา ไว้แจ้งเตือน) · `canManageTeachers` |
| `src/services/students.js` | `getCourseStudents` · `studentCourses` · `canViewStudent` |
| `src/services/notify.js` | `notifyStudents` · `sendEmail` (เลือกช่องทาง: Gmail API ถ้าตั้งครบ 3 ค่า ไม่งั้น SMTP + App Password timeout 10 วิ) · `emailsIdle` · `pendingEmailCount` (+ `sendSMS` จำลอง, `queueEmails`) |
| `src/services/gmail-api.js` | `createGmailSender({user, clientId, clientSecret, refreshToken, fetchImpl})` ส่งผ่าน Gmail API ทาง HTTPS (refresh token -> access token เก็บใช้ซ้ำ, 401 = ขอใหม่ลองอีกครั้ง, timeout 15 วิ) · `buildRaw` (MIME ผ่าน nodemailer MailComposer) |
| `src/services/otp.js` | `issueOtp` · **`reserveOtpSend(email)`** (จองโควตาส่งอีเมลก่อนส่งจริง แปลงอีเมลเป็น key ด้วย `emailQuotaKey` เอง · ลบ `otp_sends` ที่เก่ากว่า 1 วันก่อนเช็คเพดาน · นับใน `otp_sends` ใต้ `db.lock('otp-send')` → `{ok}` หรือ `{ok:false, scope, waitMs}`) · `purgeOtpSends(now)` (ลบประวัติเก่ากว่า 1 วัน) · `OtpQuotaError` · `OTP_SEND_LIMITS` (ต่ออีเมล 3/3 ชม. · ทั้งระบบ 60/ชม. · 200/วัน) · `OTP_MAX_ATTEMPTS`=5 · `OTP_RESEND_COOLDOWN_MS`=60s · TTL 10 นาที |
| `src/services/tokens.js` | `issueToken(user, sessionStart, sid, {remember})` (JWT HS256 · จดจำเครื่องนี้ = อายุ `REMEMBER_DAYS` วัน) · `sessionMaxSeconds({remember, role})` (อายุ session สูงสุด: นักศึกษาที่จดจำ = `REMEMBER_DAYS` วัน · อื่น ๆ = `SESSION_MAX_HOURS`) |
| `src/services/stats.js` | `dashboardRange(req)` · `COURSE_STATS_SQL` · `statParams(from,to)` |
| `src/services/cleanup.js` | `runCleanup(now)` · `startCleanup()` · `retention()` · `deleteStaleUnverified()` (ภายในไฟล์: ลบบัญชีค้างแบบล็อก + ตรวจซ้ำก่อนลบ) (ลบ `otp_sends` เก่ากว่า 1 วันด้วย — หัวข้อ 8.10) |
| `src/utils/datetime.js` | `WEEKDAYS` · `getDayOfWeekFromDate` · **`localToday`** · `shiftDate` · `isValidDate` · `checkUpcomingDate` · **`timeToMinutes`** · `isValidTimeRange` · `normalizeDay` · `countWeekdays` |
| `src/utils/password.js` | `passwordProblem` (≥ 8 ตัว, ≤ 72 ไบต์) · `PASSWORD_MIN_LENGTH` |
| `src/utils/privacy.js` | `maskEmail` (`a***@domain`) · `maskEmailsIn(text)` (ปิดบังอีเมลทุกอันในข้อความ error ของระบบอีเมล) · `smsLogLine` · `errorLogLine(method, path, err)` (บรรทัด log ของ error 500: code/constraint/message/stack เท่านั้น) — กันข้อมูลส่วนบุคคลหลุดลง log (ใช้ใน `notify.js`, `gmail-api.js`, `error-handler.js`) |
| `scripts/gmail-auth.js` | `npm run gmail-auth`: ขอ refresh token ของ Gmail API (OAuth + PKCE ผ่าน 127.0.0.1) บันทึกลง `.env` แล้วส่งอีเมลทดสอบ · ไม่พิมพ์ค่าลับ · ตรวจ `state` เป็นอย่างแรก (ไม่ตรง = 400 และ server ไม่ปิด) · escape ข้อความในหน้า loopback · ไม่มีทดสอบอัตโนมัติ (ต้องใช้เบราว์เซอร์) ตรวจด้วย `node --check` |
| `scripts/create-admin.js` | สร้าง admin คนแรก (ตรวจชื่อไทย + รหัสผ่าน) |
| `scripts/init-db.js` | รอ `db.ready` แล้วปิด (= สร้างตาราง) |
| `scripts/seed-rooms.js` · `scripts/seed-demo.js` | ข้อมูลเริ่มต้น/ตัวอย่าง (รันซ้ำได้ ข้ามของที่มีแล้ว) · seed-demo บน production ต้อง `--force` |

### 3.2 หน้าเว็บ (`public/`)

| ไฟล์ | หน้าที่ |
|---|---|
| `index.html` | โครงหน้าเดียว: `#auth` (แท็บ + `#loginForm` `#registerForm` `#verifyForm`) · `#app` (เมนู `#menu`, ผู้ใช้ `#meAvatar #meName #meRole`, ปุ่ม `#changePassword #logout`, เนื้อหา `#view`) · `<dialog id="modal">` (`#modal-title #modal-body #modal-close`) · `#toasts` · โหลด `js/theme-init.js` (สคริปต์ธรรมดาใน head) + `js/main.js` (module) |
| `privacy.html` | หน้านโยบายความเป็นส่วนตัว (สาธารณะ) — Google บังคับให้มีก่อน Publish แอปส่งอีเมล · ประกอบ PDPA · ลิงก์จากใต้ฟอร์มเข้าสู่ระบบ |
| `css/style.css` | ธีมทั้งหมด (~3,400 บรรทัด) ดูหัวข้อ 9.6 |
| `js/theme-init.js` | ตั้ง `data-bs-theme` ก่อนวาด (กันจอกะพริบ) — แยกไฟล์เพราะ CSP ห้าม inline |
| `js/main.js` | จุดเริ่ม: ฉีด 401 handler + route handler + ตัวแสดง "เซิร์ฟเวอร์กำลังเริ่มทำงาน" (`setSlowHandler`) + หน้าต่างนักศึกษาที่ชน (`setConflictPeek`) → `initUi/initTheme/initAuthForms/initSessionWatch/initMenuSheet` → เลือก `showAuth` หรือ `showApp` (หัวข้อ 9.1) |
| `js/core/dom.js` | `$` · **`esc`** |
| `js/core/api.js` | `api(method, path, body)` แนบ token · 401 → `onUnauthorized` · error อื่นโยน `Error` ที่มี `err.data` = response เต็ม · ต่อไม่ได้ (เน็ตหลุด) → Error ไทย `code: NETWORK` · ตอบไม่ใช่ JSON 502–504 → "เซิร์ฟเวอร์ยังไม่พร้อม…" · รอเกิน `SLOW_MS` (4 วิ) → `setSlowHandler(fn)` (main.js แสดง toast "เซิร์ฟเวอร์กำลังเริ่มทำงาน…" จนกว่าคำขอที่ช้าจะเสร็จ) |
| `js/core/session.js` | `session` (localStorage `session`) · `me()` · **`remembered()`** (จดจำเครื่องนี้) · `lastEmail`/`saveLastEmail` (อีเมลล่าสุดของหน้าเข้าสู่ระบบ) · `saveSession` · `adoptSession` · `tokenExpiresAt` · activity (`markActivity`, `lastActivity`, `resetActivity`, `storedLastActivity`) · `IDLE_LIMIT_MS`=30น. `IDLE_WARN_MS`=2น. `REFRESH_BEFORE_MS`=10น. |
| `js/core/nav.js` | `currentMenu`/`setCurrentMenu` · **`route()`** (วาดหน้าปัจจุบันใหม่) · `setRouteHandler` · **`MENU_ICONS`** · `MENU_SHORT` (ชื่อสั้นบนแถบเมนูล่าง) · `setMenuBadge(id, n)` (ตัวเลข `aria-hidden` + "ใหม่ N รายการ" แบบ `visually-hidden`) |
| `js/core/format.js` | `dayTh` `toMin` `fmtDate` `fmtDateTime`(UTC→ไทย) **`today` / `nowTime` (เวลาไทย `APP_TIMEZONE` เสมอ ไม่ใช่เวลาเครื่อง)** `clean`(ตัดค่า '') `pad2` `minutesToTime` `COURSE_COLORS`(8) `colorOf`(0–7) `courseColors(courses)` `addDays` `mondayOf` `dayOfDate` `fmtShort` `fmtDay` `relDay`("วันนี้"/"พรุ่งนี้"/วันที่) `courseTime` `fmtNum` `pct` |
| `js/core/constants.js` | `DAYS` `DAY_TH` `ROLE_TH` `STATUS_BADGE` `REPORT_CATEGORY_TH` `REPORT_STATUS_TH` `REPORT_STATUS_BADGE` |
| `js/core/ui.js` | `toast` `showError` `errorHtml` `conflictGroups` `setConflictPeek` **`confirmDialog` `promptDialog`** `choiceDialog` `stackDialog` `openModal` `closeModal` **`bindForm`** (spinner + error ในฟอร์ม) `field` `THAI_NAME_INPUT` `pageHead` `empty` `LOADING` `submitRow` `daySelect` `TIME_OPTIONS` `timeInput` `dateInput` (+ `dateEcho`/`syncDateEcho` วันที่ พ.ศ. ใต้ช่อง) `upcomingDateInput` `roomSelect` `roomOptions` `table` `moreMenu` `notifySummary` `recipientsText` `courseRecipients` `errorState` `initUi` (หัวข้อ 9.4) |
| `js/app/router.js` | **`MENUS`** (เมนูต่อ role) · `renderRoute` · `showApp` · `refreshUnread` (ตัวเลขแจ้งเตือน) · `initMenuSheet` (เมนู "เพิ่มเติม" บนมือถือ) · `initial` (ตัวอักษรย่อบนรูปโปรไฟล์) |
| `js/app/auth.js` | `showAuth` (กรอกอีเมลล่าสุดให้) · `logout(reason, {revoke})` · `showVerify` · `initAuthForms` (ล็อกอิน + "จดจำเครื่องนี้"/สมัคร/OTP) |
| `js/app/session-watch.js` | ทุก 20 วิ: idle 30 นาที → ออก (เตือนก่อน 2 นาที — **ข้ามเมื่อ `remembered()`**) · token ใกล้หมด → `/auth/refresh` · role เปลี่ยน → วาดเมนูใหม่ · sync ข้ามแท็บผ่าน `storage` event |
| `js/app/theme.js` | สลับธีม + จำค่า + ตามเครื่องถ้ายังไม่เลือก |
| `js/components/timetable.js` | ตารางรายสัปดาห์ (grid + **agenda มือถือ**) · `weekItems` · `weekChanges(data, weekStart, {hideEmpty})` (แถววันนี้ `.is-today` + "วันนี้") · **ลากคาบ** (`enableDrag`, `dropTime`, ระบายช่องไม่ว่าง `paintBusy` + `busyClash`) · `renderWeek` · `loadStudentWeekData` · `loadTeacherWeekData` · `makeupFor` · `nextItem` · `weekStatusText` · `itemDetailHtml` |
| `js/components/day-availability.js` | `bindDayAvailability(form, {course, dateName, defaultDuration})` — แถบเวลาของวันที่เลือก (07:00–21:00) ระบายช่วงที่ผู้สอน/นักศึกษาไม่ว่าง (`GET /courses/:id/busy`) + กรอบช่วงที่เลือก (แดงถ้าชน) + ปุ่ม **ช่วงที่ทุกคนว่าง** ใกล้เวลาที่ต้องการ 3 ช่วง (`freeSlots`) กดแล้วกรอกเวลาให้ · `dayStripHtml` · `loadDayBusy` · เฉพาะอาจารย์ |
| `js/components/room-picker.js` | `bindFreeRooms(form, {dateName, course, ownRoomDefault, onChange})` — select ห้องแสดงเฉพาะห้องว่างตามวัน-เวลาในฟอร์ม (`GET /rooms/available?...&exclude_course_id`) โหลดใหม่ทุกครั้งที่เปลี่ยน · ใช้ในฟอร์มสอนชดเชยและเพิ่มสอบ · ข้อความสถานะ `.room-status` มี `aria-live` |
| `js/components/charts.js` | `statTiles` `groupedBarChart` `bindCharts` `barList` `monthsBetween` `niceTicks` `fmtMonth(Long)` (กราฟ HTML/CSS ไม่มีไลบรารี) |
| `js/components/date-range.js` | ฟอร์มช่วงวันที่ของ dashboard + จำค่าใน localStorage |
| `js/pages/student.js` | `studentSchedule` `studentEnroll` (ค้นหา/กรองวัน/ซ่อนที่ลงแล้ว) `studentExams` `studentMakeups` |
| `js/pages/teacher.js` | `teacherCourses` `teacherStudents` `teacherTimetable(el, week)` (ลากไปสอนชดเชย) `teacherDashboard` `DASH_SERIES` |
| `js/pages/courses.js` | `viewAllCourses` + modal: `showCreateCourse` `showChangeRoom` `showEditCourse` `showCancelOnce` `showCourseChanges` (ประวัติ + undo) `showMoveOnce(course, prefill, onDone)` `showCourseTeachers` `showEmergencyCancel` `nextClassDate` |
| `js/pages/common.js` | `viewNotifications` `showStudentTimetable` `showStudentsSchedule` `showExams(course, {manage})` `showChangePassword` |
| `js/pages/rooms.js` | `viewAvailableRooms` `viewRooms` `showRoomSchedule` (รายวัน + จอง) `viewBookings` `viewRoomWeek` · `canManageRooms` `SCHEDULE_TYPE_BADGE` |
| `js/pages/admin.js` | `adminUsers(el, {pendingOnly})` `showCreateUser` `staffCreateTeacher` `viewAnnouncement` `viewAuditLogs` (`AUDIT_KEY_TH`, `auditSummary`) `adminDashboard` (+ หัวข้อรายงานปัญหา) |
| `js/pages/reports.js` | `viewReportProblem` (แจ้ง + ของฉัน) `adminReports(el, status)` `manageReport` |

### 3.3 ทดสอบและอื่น ๆ

`tests/run.js` ตัวรัน · `tests/helpers.js` (`suite()` → `{call, check, expect, done}`, `registerVerified`, `readOtp`, `otpCount`, `sleep`) · `tests/frontend.js` (`importFrontend('components/xxx.js')` โหลด ES module ใน Node) · `tests/*.test.js` 22 ชุด 1,108 ข้อ (หัวข้อ 10) · `docs/` (PRD, system-design + `docs/uml/*.svg`, system-overview, project-full-summary) · `eslint.config.js` · `.prettierrc.json` · `.env.example`

---

## 4. เส้นทางของ 1 คำขอ

> 💡 **อธิบายง่าย ๆ:** ทุกครั้งที่ผู้ใช้กดปุ่ม หน้าเว็บส่ง "คำขอ" ไปที่ server คำขอต้องผ่านด่านตรวจหลายด่านตามลำดับ (ความปลอดภัย → รูปแบบข้อมูล → ความถี่ → เข้าสู่ระบบหรือยัง → มีสิทธิ์ไหม) ก่อนถึงโค้ดที่ทำงานจริง แล้วตอบกลับเป็น JSON · ถ้าผิดจะได้ `{ error: 'ข้อความไทย' }` พร้อมเลขสถานะ เช่น 409 = ชนกัน

```
เบราว์เซอร์ fetch (Bearer token)
 → securityHeaders → express.json → validateBody (ทุก body: ห้าม object/array ซ้อน + ความยาว LIMITS)
 → express.static(public/, /vendor/bootstrap, /vendor/bootstrap-icons)   ← ไฟล์หน้าเว็บจบตรงนี้ ไม่นับ rate limit
 → limits.api (300/นาที/IP) → auditMiddleware (ตั้ง res.on('finish') ไว้บันทึก)
 → router (ทุกไฟล์ mount ที่ '/', ประกาศ path เต็มเอง) → router.param จาก idParams (id ไม่ใช่ตัวเลข → 400)
 → verifyToken → requireRole(...) → [limiter เฉพาะ route] → handler
 → ตอบ JSON → audit บันทึกถ้า status < 400 (หรือล็อกอินล้มเหลว)
 → ไม่ตรง route = 404 {error:'ไม่พบ endpoint นี้'} · throw = `errorHandler` (>=500 → 'เกิดข้อผิดพลาดภายในระบบ กรุณาลองใหม่' + log แบบไม่มีข้อมูลส่วนตัว, อื่น ๆ → 'ข้อมูลที่ส่งมาไม่ถูกต้อง')
```

**รูปแบบตอบ error:** `{ error: 'ข้อความไทย' }` + บางกรณี `code` (`TOKEN_EXPIRED` `TOKEN_INVALID` `ACCOUNT_DISABLED` `SESSION_REVOKED` `SESSION_MAX` `EMAIL_NOT_VERIFIED` `OTP_EXPIRED` `OTP_LOCKED` `OTP_WRONG` `OTP_COOLDOWN` `RATE_LIMITED`) หรือ `conflicts` (รายชื่อนักศึกษาที่ชน)
**Status:** 400 ข้อมูลผิด · 401 ไม่ได้ล็อกอิน/token ใช้ไม่ได้ · 403 ไม่มีสิทธิ์/บัญชียังใช้ไม่ได้ · 404 ไม่พบ · 409 ชน/ขัดแย้ง · 429 ถี่เกิน
**สำเร็จ:** ส่วนใหญ่ `{ message: 'ไทย', ...id }` (`courseId`, `examId`, `makeupClassId`, `userId`, `roomId`, `bookingId`, `reportId`, `enrollmentId`)

---

## 5. สิทธิ์ของแต่ละ role (สรุปจากโค้ด server)

> 💡 **อธิบายง่าย ๆ:** ตารางนี้บอกว่าบทบาทไหนทำอะไรได้ ✅ = ทำได้ · ช่องว่าง/❌ = ทำไม่ได้ · server ตรวจทุกครั้ง 2 ชั้น: (1) บทบาทนี้ใช้คำสั่งนี้ได้ไหม (2) เป็นเจ้าของข้อมูลนั้นไหม เช่น อาจารย์งดได้เฉพาะวิชาที่ตัวเองสอน

| ความสามารถ | student | teacher | academic_staff | room_staff | system_admin | admin |
|---|:-:|:-:|:-:|:-:|:-:|:-:|
| สมัครเอง (`/register`) | ✅ ใช้ได้ทันทีหลังยืนยันอีเมล | ✅ รออนุมัติ | ❌ | ❌ | ❌ | ❌ |
| ดูวิชาทั้งหมด `GET /courses` | ✅ | ✅ | ✅ | ❌ | ✅ | ✅ |
| ลงทะเบียน | ✅ ตัวเอง | | | | | |
| สร้างวิชา | | ✅ ของตัวเอง | ✅ ให้อาจารย์คนใดก็ได้ | | | |
| แก้ชื่อ/วัน/เวลาวิชา `PUT` | | ❌ (ใช้งด/ชดเชย) | ✅ | | | ✅ |
| เปลี่ยนห้องประจำวิชา | | ✅ วิชาที่สอน | ✅ | | | ✅ |
| ผู้สอนร่วม เพิ่ม/ลบ | | ✅ เฉพาะเจ้าของวิชา | ✅ | | | ✅ |
| งด / ชดเชย / สอบ / undo | | ✅ วิชาที่สอน (เจ้าของ+ผู้สอนร่วม) | | | | |
| ยกเลิกคาบฉุกเฉิน | | | | | ✅ | ✅ |
| ลบวิชา | | | | | | ✅ |
| ห้อง เพิ่ม/แก้/ลบ · จอง/ยกเลิกจอง | | | | ✅ | | ✅ |
| ดูการจองทั้งหมด | | | | ✅ | ✅ | ✅ |
| ตารางห้องรายวัน `/rooms/:code/schedule` | | | ✅ | ✅ | ✅ | ✅ |
| ตารางห้องรายสัปดาห์ `/rooms/weekly` | | ✅ | ✅ | ✅ | ✅ | ✅ |
| ดูห้องทั้งหมด / ห้องว่าง | ✅ ทุกคนที่ล็อกอิน | ✅ | ✅ | ✅ | ✅ | ✅ |
| ดูข้อมูลนักศึกษา (`canViewStudent`) | ตัวเอง | ที่ลงวิชาที่ตนสอน | ทุกคน | ❌ | ทุกคน | ทุกคน |
| ดูผู้ใช้ทั้งหมด | | | | | ✅ | ✅ |
| สร้างบัญชีให้ผู้อื่น | | | ✅ เฉพาะอาจารย์ | | | ✅ ทุก role |
| ลบผู้ใช้ · เปลี่ยน role · อนุมัติ/ปฏิเสธ | | | | | | ✅ |
| รีเซ็ตรหัสผู้อื่น | | | | | ✅ ยกเว้น admin และ system_admin คนอื่น | ✅ |
| ส่งประกาศ · audit log · dashboard ผู้ดูแล · จัดการรายงานปัญหา | | | | | ✅ | ✅ |
| แจ้งปัญหา · ดูแจ้งเตือนของตัวเอง · เปลี่ยนรหัสตัวเอง | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |

> สิทธิ์ตรวจ **2 ชั้นเสมอ**: `requireRole` ที่ route + เช็คความเป็นเจ้าของใน handler (`teachableCourse`, `canViewStudent`, `canManageTeachers`, `WHERE id = ? AND course_id = ?`) · หน้าเว็บซ่อนปุ่มเป็นแค่ความสะดวก
> role อ่านจาก DB ทุกคำขอ (ไม่เชื่อ role ใน JWT) → เปลี่ยน role มีผลทันที

---

## 6. ฐานข้อมูล

> 💡 **อธิบายง่าย ๆ:** ข้อมูลเก็บเป็น 15 ตาราง (เหมือนแผ่นงาน Excel ที่เชื่อมกัน) เช่น `users` ผู้ใช้ · `courses` วิชา · `enrollments` ใครลงวิชาไหน · `cancelled_classes` วันงด · `makeup_classes` คาบชดเชย · งด/ชดเชย/สอบเป็น "รายการแยกตามวันที่" ไม่แก้ตัววิชา สัปดาห์ถัดไปจึงกลับเป็นปกติเอง

### 6.1 Wrapper `src/db/index.js` (ต้องรู้ก่อนเขียน SQL)

- เขียน SQL ด้วย `?` → แปลงเป็น `$1..$n` ให้ — **แปลงทุก `?` ในข้อความ** ห้ามมี `?` ตัวจริง (ใน string literal หรือ operator jsonb `?`)
- `db.get(sql, ...params)` แถวแรก/undefined · `db.all` ทุกแถว · `db.run` → `{ changes, lastInsertRowid }`
- `db.run('INSERT ...')` ที่ไม่มี `RETURNING` จะถูกต่อ `RETURNING id` อัตโนมัติ → ตารางไม่มีคอลัมน์ `id` (`course_teachers`, `email_otps`) ต้องเขียน `RETURNING course_id AS id` / `RETURNING user_id AS id` เอง
- COUNT/bigint (type 20) แปลงเป็น number แล้ว
- `db.transaction(async () => {...})` ใช้ AsyncLocalStorage: ทุก `db.*` ข้างในใช้ connection เดียวกันอัตโนมัติ · ซ้อนกันได้ (ตัวในใช้ของตัวนอก) · throw = ROLLBACK
- **`db.lock(key)`** = `pg_advisory_xact_lock(hashtext(key))` ใน transaction (เรียกนอก transaction = throw): คำขอที่ล็อก key เดียวกันต้องต่อคิวจน COMMIT/ROLLBACK · ใช้กับ "เช็คแล้วค่อยเขียน" ของค่าที่ห้ามซ้ำ/ต้องนับรวม · key ที่ใช้อยู่: `'phone:' + เบอร์` (ทุกจุดที่ตั้ง `users.phone`: `/register`, `/register/verify`, `POST /admin/users`) · `'otp-send'` (`reserveOtpSend` และ `purgeOtpSends`) · **กติกา: ล็อกก่อนแตะแถวผู้ใช้เสมอ และเช็คเงื่อนไขใหม่ "ใต้ล็อก"** (เช็คก่อนล็อกไม่พอ) ไม่งั้นล็อกชนกันเองหรือเห็นข้อมูลเก่า
- ส่ง array เป็นพารามิเตอร์ได้: `course_id = ANY(?)`, `unnest(?::int[])`
- `db.ready` = Promise ของการรัน schema.sql · SSL (`db/ssl.js`): localhost ไม่ใช้, อื่น ๆ ใช้ — **ไม่ตั้ง `DATABASE_CA_CERT` = `rejectUnauthorized: false`** (เข้ารหัสแต่ไม่ตรวจใบรับรองปลายทาง) · **ตั้ง = `{ ca, rejectUnauthorized: true }`** (ตรวจจริง รองรับ `\n` แบบข้อความ) · `?sslmode=` ใน URL ถูกถอดออก · บังคับด้วย `DATABASE_SSL=true|false`

### 6.2 ตาราง (15)

| ตาราง | คอลัมน์ | หมายเหตุ |
|---|---|---|
| `users` | `id` · `name` · `email` UNIQUE (+ unique `LOWER(email)`) · `phone` UNIQUE null ได้ · `password` (bcrypt) · `role` CHECK 6 ค่า · `status` CHECK `active/pending/rejected` · `email_verified` INT default 1 · `pending_phone` TEXT null ได้ | สมัครเอง = `email_verified 0` · อาจารย์สมัครเอง = `pending` · แอดมินสร้าง = `active` + verified 1 · `pending_phone` = เบอร์ที่ผู้สมัครขอแต่ยังค้างในบัญชีอื่นที่ไม่ยืนยัน (ย้ายเป็น `phone` ตอนยืนยันอีเมลสำเร็จ) **ไม่ส่งออกทาง API** (`GET /admin/users` เลือกคอลัมน์เอง) |
| `courses` | `id` · `course_name` · `teacher_id` FK users (= **เจ้าของ**) · `day_of_week` (`Monday`…`Sunday`) · `start_time` · `end_time` (`HH:MM`) · `room` (ข้อความ = รหัสห้อง, null ได้) | คาบประจำทุกสัปดาห์ |
| `course_teachers` | PK(`course_id`,`teacher_id`) · `added_at` | **ผู้สอนร่วมเท่านั้น** (เจ้าของอยู่ที่ `courses.teacher_id`) · สิทธิ์เรื่องคาบเท่าเจ้าของ |
| `enrollments` | `id` · `student_id` · `course_id` | unique(`student_id`,`course_id`) |
| `cancelled_classes` | `id` · `course_id` · `cancel_date` · `reason` · `emergency` INT 0/1 · `cancelled_by` (ไม่มี FK) | unique(`course_id`,`cancel_date`) · ย้ายไปชดเชย = มีแถวนี้ (reason "ย้ายไปสอนวันที่ X แทน") + แถวใน makeup |
| `makeup_classes` | `id` · `course_id` · `original_date` · `new_date` · `start_time` · `end_time` · `room` · `reason` | unique(`course_id`,`original_date`) |
| `exams` | `id` · `course_id` · `exam_date` · `start_time` · `end_time` · `room` · `note` | สอบนอกเวลา |
| `rooms` | `id` · `code` (unique `LOWER(code)`) · `building` · `capacity` · `is_active` INT | แก้รหัสห้องไม่ได้ |
| `room_bookings` | `id` · `room_code` · `booked_by` (FK, null ได้หลังลบผู้ใช้) · `booking_date` · `start_time` · `end_time` · `purpose` · `status` `active/cancelled` · `created_at` | ยกเลิก = เปลี่ยน status ไม่ลบ |
| `notifications` | `id` · `student_id` (= **ผู้รับ** ทุก role แม้ชื่อคอลัมน์ว่า student) · `course_id` null ได้ · `message` · `sent_at` · `read_at` (null = ยังไม่อ่าน) · `kind` (`cancel/makeup/exam/exam_cancel/restore/room/course`, null = ประกาศ/ทั่วไป) · `ref_date` (วันที่ที่การเปลี่ยนแปลงมีผล) | index บางส่วน `(student_id) WHERE read_at IS NULL` · หน้าเว็บใช้ `kind` เลือกไอคอน/สี และ `ref_date` ทำลิงก์ไปสัปดาห์นั้นในตาราง |
| `email_otps` | PK `user_id` · `code_hash` · `expires_at` (ms) · `attempts` · `sent_at` (ms) | 1 รหัสต่อผู้ใช้ ขอใหม่ = ทับ |
| `otp_sends` | `id` · `email` (**key นับโควตา** จาก `emailQuotaKey` — ไม่ใช่อีเมลจริง: ตัด `+tag` ทุกโดเมน, gmail/googlemail ตัดจุดและรวมเป็น `gmail.com`) · `sent_at` (ms) · index `(email, sent_at)` และ `(sent_at)` | ประวัติการส่งอีเมลรหัสยืนยัน 1 แถวต่อ 1 ฉบับ ไว้นับโควตา · **ไม่มี FK/ไม่ผูก user** (สมัครด้วยอีเมลที่ยังไม่มีบัญชีก็นับ) จึงไม่ต้องลบใน `DELETE /admin/users/:id` · แถวเก่ากว่า 1 วันถูกลบทุกครั้งที่จองโควตา + `cleanup.js` ลบทุกชั่วโมง (ค้างไม่เกินราว 25 ชม.) |
| `user_sessions` | PK `id` (UUID = `sid` ใน JWT) · `user_id` · `created_at` · `expires_at` (วินาที) | ลบแถว = token นั้นใช้ไม่ได้ทันที |
| `audit_logs` | `id` · `user_id` · `user_name` · `user_role` · `action` · `method` · `path` · `target_id` · `details` (JSON ข้อความ ≤ 4000) · `status` · `ip` · `emergency` · `created_at` | **ไม่มี FK** เก็บชื่อ/role ไว้ในตัว |
| `problem_reports` | `id` · `user_id` · `user_name` · `user_role` · `category` CHECK `bug/schedule/room/account/other` · `title` · `detail` · `page` · `status` CHECK `open/in_progress/resolved` · `admin_note` · `handled_by_name` · `created_at` · `updated_at` | **ไม่มี FK** |

### 6.3 ข้อตกลงของข้อมูล

- วันที่ = ข้อความ `YYYY-MM-DD` (เทียบ `<` `>=` แบบข้อความได้) · เวลา = `HH:MM` (**เทียบด้วย `timeToMinutes` เท่านั้น**) · เวลาบันทึก (`sent_at`, `created_at`, `added_at`, `updated_at`) = ข้อความ **UTC** `YYYY-MM-DD HH:MM:SS` (หน้าเว็บแปลงด้วย `fmtDateTime`)
- ห้อง **อ้างด้วยรหัสข้อความ ไม่ใช่ FK** — เทียบด้วย `LOWER()` ทุกที่
- งด/ชดเชย/สอบ **ไม่แก้ `courses`** — เป็นรายการแยกต่อวันที่ สัปดาห์ถัดไปกลับเป็นปกติเอง
- ค่าที่ห้ามซ้ำบังคับด้วย unique index + `INSERT ... ON CONFLICT DO NOTHING` แล้วเช็ค `result.changes` (การ SELECT ก่อน INSERT อย่างเดียวไม่พอเมื่อคำขอมาพร้อมกัน)
- ไม่มี cascade อัตโนมัติ: `DELETE /admin/users/:id` และ `DELETE /admin/courses/:id` ลบตารางที่เกี่ยวข้องเองใน transaction — **ตารางใหม่ที่อ้าง user/course ต้องเพิ่มที่นั่น** (และใน `cleanup.js` ถ้าอ้าง user)
- เปลี่ยนโครงสร้าง: ตารางใหม่ `CREATE TABLE IF NOT EXISTS` + `ALTER TABLE x ENABLE ROW LEVEL SECURITY;` · คอลัมน์ใหม่ `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` **ท้ายไฟล์** (แก้ `CREATE TABLE` ไม่มีผลกับตารางที่มีอยู่) · ไม่มีระบบ migration แยก
- RLS เปิดทุกตาราง ไม่มี policy (กัน API สาธารณะของ Supabase) — ระบบต่อด้วย `postgres` ที่ข้าม RLS ได้

---

## 7. Endpoint ทั้งหมด (63)

> 💡 **อธิบายง่าย ๆ:** "Endpoint" คือคำสั่งแต่ละตัวที่หน้าเว็บส่งมาได้ เขียนเป็น `วิธี /ที่อยู่` เช่น `POST /courses/5/cancel-once` = "งดเรียนวิชารหัส 5" · `GET` = ขอดูข้อมูล · `POST` = เพิ่ม · `PUT`/`PATCH` = แก้ · `DELETE` = ลบ/ยกเลิก · ช่องสิทธิ์บอกว่าใครเรียกได้ · 🔔 = มีการแจ้งเตือนใคร

สัญลักษณ์: 🔓 ไม่ต้องล็อกอิน · 🔑 ล็อกอินทุก role · 🔔 แจ้งเตือนใคร · ⏱ rate limit · ชื่อการกระทำใน audit อยู่ใน `ACTIONS`

### 7.1 `routes/auth.js` — บัญชี

| Method Path | สิทธิ์ | สิ่งที่ทำ / เงื่อนไขสำคัญ |
|---|---|---|
| `POST /register` | 🔓 ⏱register 5/ชม./IP · โควตาส่งอีเมล (ต่ออีเมล 3 ครั้ง/3 ชม., ทั้งระบบ 60/ชม. 200/วัน — นับใน handler ก่อนส่งจริง หัวข้อ 8.7) | body `name, email, phone?, password, role(student\|teacher)` · ชื่อต้อง `isThaiName` (ไทย + มีนามสกุล) · `isEmail` (เข้มขึ้น: ตัวอักษร/ตัวเลข `._%+-` + โดเมนมี TLD ตัวอักษร ≥ 2) · **ตั้ง `ALLOWED_EMAIL_DOMAINS` = ต้องเป็นโดเมนในรายการ (ตรงทั้งโดเมน) ไม่งั้น 400 บอกโดเมนที่อนุญาต** · เบอร์ `cleanPhone` (ตัดช่องว่าง/ขีด/จุด) ต้อง `isPhone` (`0` + 8–9 หลัก) ไม่งั้น 400 · role อื่น 403 · `passwordProblem` · อีเมลที่ **ยืนยันแล้ว** ซ้ำ → 400 · อีเมลที่ยังไม่ยืนยัน → **สมัครทับได้** (`UPDATE ... WHERE id = ? AND email_verified = 0` — ถ้า `changes` = 0 คือเจ้าของเพิ่งยืนยันตัดหน้า → 400 "อีเมลนี้ถูกใช้ไปแล้ว") · อีเมลใหม่ INSERT ด้วย `ON CONFLICT DO NOTHING` — สมัครอีเมลใหม่เดียวกันพร้อมกัน คำขอที่แพ้ (`changes` = 0) ได้ **409** "มีการสมัครด้วยอีเมลนี้อยู่ กรุณารอสักครู่แล้วลองใหม่" (ไม่ใช่ 500) · **ตั้งเบอร์: `db.lock('phone:' + เบอร์)` ก่อนแล้วเช็คใหม่ใต้ล็อก (ใน transaction เดียวกับการสมัคร)** · เบอร์ซ้ำกับบัญชีที่**ยืนยันแล้ว** 400 · เบอร์ค้างในบัญชีอื่นที่**ยังไม่ยืนยัน** → **ยังไม่แย่ง**: บันทึกบัญชีใหม่ด้วย `phone = NULL` + `pending_phone = เบอร์ที่ขอ` (ย้ายตอน verify สำเร็จ) · teacher → `pending` · สมัคร/สมัครทับ + **จองโควตาส่งอีเมล (`reserveOtpSend`) อยู่ใน transaction เดียวกัน เป็นคำสั่งสุดท้าย** — เกินโควตา = ย้อนทั้งหมด (429 ไม่แก้บัญชีใคร) · ส่ง OTP (`issueOtp`) หลัง COMMIT ยกเว้นสมัครทับภายใน 60 วิ (ไม่ส่ง ไม่กินโควตา) · ตอบ `{message, userId, needsVerification, email}` |
| `POST /register/verify` | 🔓 ⏱otpVerify 10 ผิด/15น. | `email, code, password` — ต้องถูกทั้ง OTP และรหัสผ่านที่ตั้งไว้ (กันคนอื่นจองอีเมลเรา) · **จองสิทธิ์เดาก่อนเทียบ (atomic):** `UPDATE email_otps SET attempts = attempts + 1 WHERE user_id = ? AND attempts < 5 AND expires_at >= ? RETURNING attempts, code_hash` — ไม่ได้แถว = หมดอายุ `OTP_EXPIRED` / ครบ 5 `OTP_LOCKED` (ยิงพร้อมกันกี่คำขอก็เทียบจริงได้ไม่เกิน 5 ครั้ง/รหัส) · ผิด `OTP_WRONG` ("เหลืออีก N ครั้ง") · สำเร็จ (transaction เดียว): `UPDATE users SET email_verified = 1 WHERE id = ? AND email_verified = 0 AND password = <hash ที่เพิ่งเทียบ>` + ลบ OTP + ย้ายเบอร์จาก `pending_phone` (**`db.lock('phone:' + เบอร์ที่รอ)` เป็นคำสั่งแรกของ transaction** แล้วปล่อยเบอร์จากบัญชีไม่ยืนยันอื่น แล้วตั้งให้บัญชีนี้ ถ้าตอนนี้เป็นของบัญชียืนยันแล้ว = ข้าม phone คง NULL · 2 บัญชีที่รอเบอร์เดียวกันยืนยันพร้อมกัน → คนช้ากว่ายืนยันอีเมลสำเร็จโดยไม่ได้เบอร์ ไม่ใช่ 500) · **`changes` = 0 (มีคนสมัครทับระหว่างทาง) → 409 "ข้อมูลการสมัครเพิ่งถูกเปลี่ยน กรุณากรอกรหัสยืนยันและรหัสผ่านล่าสุดอีกครั้ง"** (กันผู้ร้ายยึดบัญชีที่เพิ่งยืนยัน) · 🔔 teacher → admin ทุกคน "มีอาจารย์สมัครใหม่รออนุมัติ" |
| `POST /register/resend` | 🔓 ⏱otpResend 5/ชม./IP · โควตาส่งอีเมล (ร่วมกับ /register) | ยังไม่ครบ 60 วิ → 429 `OTP_COOLDOWN` + `retryAfter` (ไม่กินโควตาเพราะไม่ได้ส่งอีเมล) · ผ่านแล้วจองโควตา (`reserveOtpSend`) ก่อน `issueOtp` · เกินโควตา → 429 `RATE_LIMITED` (ไม่มี `retryAfter` ใน JSON เพราะหน้าเว็บเอาไปนับถอยหลังเป็นวินาที มีแต่ header `Retry-After`) |
| `POST /login` | 🔓 ⏱loginPerIp 20 · loginPerAccount 5 · loginPerEmail 10 (นับเฉพาะครั้งที่ผิด /15น.) | ผิด = 401 ข้อความเดียว "อีเมลหรือรหัสผ่านไม่ถูกต้อง" (เทียบกับ `DUMMY_HASH` เมื่อไม่มีอีเมล ให้เวลาตอบเท่ากัน) · 403 `EMAIL_NOT_VERIFIED` (+email) / pending / rejected · `remember: true` (boolean เท่านั้น) + นักศึกษา = **จดจำเครื่องนี้** (token/session `REMEMBER_DAYS` วัน, audit `details.remember`) — role อื่นไม่มีผล · สร้าง `user_sessions` (UUID, หมดอายุ `sessionMaxSeconds()` = `SESSION_MAX_HOURS` หรือ `REMEMBER_DAYS`) + ลบ session หมดอายุของคนนี้ · ตอบ `{token, user:{id,name,role,remember?}}` · audit บันทึกครั้งที่ล้มเหลวด้วย |
| `POST /auth/refresh` | 🔑 | เกิน `SESSION_MAX_HOURS` (token จดจำของนักศึกษา: `REMEMBER_DAYS`) นับจาก `sessionStart` → 401 `SESSION_MAX` · token ใหม่คง `remember` · ออก token ใหม่ด้วย role ล่าสุด sid เดิม · **ไม่ลง audit** (`SKIP`) |
| `POST /auth/logout` | 🔑 | ลบ session ของ token นี้ |
| `PATCH /me/password` | 🔑 ⏱passwordChange 5 ผิด/15น./ผู้ใช้ | `current_password, new_password` · สำเร็จ: ลบ session **อื่น** ทั้งหมด (เครื่องนี้ใช้ต่อได้) |

### 7.2 `routes/courses.js` — วิชา

| Method Path | สิทธิ์ | สิ่งที่ทำ / เงื่อนไขสำคัญ |
|---|---|---|
| `POST /courses` | teacher, academic_staff | teacher → `teacher_id` = ตัวเอง (ไม่รับจาก body) · staff ต้องส่ง `teacher_id` (ต้องเป็น role teacher และ **status active** — pending/rejected 400) · `normalizeDay` · `isValidTimeRange` · `findTeacherClash` → 409 · ห้อง (ไม่บังคับ): `findActiveRoom` 400 + `findRoomClash({dayOfWeek})` 409 · ไม่มีแจ้งเตือน |
| `PUT /courses/:courseId` | academic_staff, admin | แก้ `course_name/day_of_week/start_time/end_time` บางช่องได้ · ไม่เปลี่ยนอะไร 400 · ถ้าเปลี่ยนวัน/เวลา: มีงด/ชดเชยที่ยังไม่ถึงวัน 409 · ผู้สอนทุกคน `findTeacherClash` 409 · ห้อง 409 · `findStudentConflicts` 409 + `conflicts` · 🔔 นักศึกษา + ผู้สอนทุกคน |
| `GET /courses/teacher/:teacherId` | 🔑 (teacher ดูได้แค่ตัวเอง · staff/sys/admin ใครก็ได้ · student 403) | รวมวิชาที่สอนร่วม · มี `is_owner`, `teacher_name`, `co_teacher_names` |
| `GET /courses` | ทุก role ยกเว้น room_staff | ทุกวิชา + `teacher_name` + `co_teacher_names` |
| `PATCH /courses/:courseId/room` | teacher (ที่สอนวิชานี้), academic_staff, admin | `room, note?` · ห้องต้อง active · ห้องเดิม 400 · ห้องใหม่ว่างทุกสัปดาห์ (`findRoomClash` exclude วิชาตัวเอง) 409 · 🔔 นักศึกษา + ผู้สอนคนอื่นของวิชา (ไม่รวมคนกด) |
| `GET /courses/:courseId/students-schedule` | teacher (ที่สอน), academic_staff, system_admin, admin | `[{studentId, studentName, schedule:[...]}]` ตารางเต็มของนักศึกษาแต่ละคน |

### 7.3 `routes/course-teachers.js` — ผู้สอนร่วม

| Method Path | สิทธิ์ | สิ่งที่ทำ |
|---|---|---|
| `GET /courses/:courseId/teachers` | staff/sys/admin หรือ teacher ที่สอนวิชานี้ | `[{id,name,email,is_owner}]` เจ้าของขึ้นก่อน |
| `POST /courses/:courseId/teachers` | teacher **เจ้าของวิชา**, academic_staff, admin (`canManageTeachers`) | `teacher_id` ต้องเป็นอาจารย์ active · ซ้ำ/เป็นเจ้าของ 400 · `findTeacherClash` 409 · 🔔 อาจารย์ที่ถูกเพิ่ม |
| `DELETE /courses/:courseId/teachers/:teacherId` | เหมือนข้างบน | ลบเจ้าของไม่ได้ 400 · ไม่ใช่ผู้สอนร่วม 404 · 🔔 อาจารย์ที่ถูกนำออก |

### 7.4 `routes/class-changes.js` — การเปลี่ยนแปลงคาบ (หัวใจของระบบ)

ทุกตัวของอาจารย์เช็ค `teachableCourse(courseId, req.user.id)` (เจ้าของหรือผู้สอนร่วม) ไม่ผ่าน = 403

| Method Path | สิทธิ์ | สิ่งที่ทำ / เงื่อนไขสำคัญ |
|---|---|---|
| `POST /courses/:courseId/exams` | teacher | `exam_date` (`checkUpcomingDate`), เวลา, `room?`, `note?` · ห้อง: active + `findRoomClash({date, excludeCourseId: วิชานี้})` · `checkDatedSlot(what:'เพิ่มสอบ')` (ไม่นับคาบปกติของวิชานี้เอง = จัดสอบในเวลาเรียนตัวเองได้) · 🔔 นักศึกษา + ผู้สอนคนอื่นของวิชา (ไม่รวมคนกด) · ตอบ `examId, notifiedStudents, notified` |
| `GET /courses/:courseId/exams` | teacher ที่สอน · student ที่ลงวิชา · staff/sys/admin | รายการสอบของวิชา |
| `GET /courses/:courseId/busy?week=YYYY-MM-DD` | teacher ที่สอน | ช่วงที่ผู้สอน/นักศึกษาของวิชาไม่ว่าง 7 วันนับจาก `week` (`busySlots`) — ตารางสอนใช้ระบายช่องตอนลากคาบ · week ผิด 400 · ไม่ได้สอน 403 |
| `DELETE /courses/:courseId/exams/:examId` | teacher | สอบที่ผ่านไปแล้ว 400 (เก็บเป็นประวัติ) · body `reason?` · 🔔 นักศึกษา + ผู้สอนคนอื่นของวิชา (ไม่รวมคนกด) · ตอบ `notified` |
| `POST /courses/:courseId/cancel-once` | teacher | `cancel_date` ต้องยังไม่ผ่าน **และตรงวันเรียน** · ซ้ำ 400 (ON CONFLICT) · บันทึก `cancelled_by` · 🔔 นักศึกษา + ผู้สอนคนอื่นของวิชา (ไม่รวมคนกด) · ตอบ `cancelId` (หน้าเว็บมีปุ่ม "เลิกงด" ใน toast) + `notified` · คาบ **วันนี้ที่สอนจบแล้ว** (เวลาไทย `localNowTime`) 400 `endedToday` |
| `DELETE /courses/:courseId/cancel-once/:cancelId` | teacher | undo งด: ผ่านแล้ว 400 · ถ้าวันนั้นถูก **ย้ายไปชดเชย** → 400 (ให้ยกเลิกคาบชดเชยแทน) · `emergency=1` → 403 (อาจารย์ undo เองไม่ได้) · ห้องเดิมยังว่าง (409) · `checkDatedSlot(what:'กลับมาเรียน')` · 🔔 นักศึกษา + ผู้สอนคนอื่นของวิชา (ไม่รวมคนกด) |
| `POST /courses/:courseId/move-once` | teacher | สอนชดเชย: `original_date, new_date, start_time, end_time, room?, reason?` · ทั้งสองวันยังไม่ผ่าน · `original_date` ตรงวันเรียน และยังไม่ถูกงด (ถูกงดแล้ว = 400 พร้อมบอกให้ใช้ "สอนชดเชยคาบนี้") · ไม่ส่ง room = ห้องประจำวิชา · `findRoomClash(new_date)` · `checkDatedSlot(what:'ย้าย')` · **transaction**: INSERT งดวันเดิม (ON CONFLICT → 400) + INSERT makeup (ON CONFLICT → 400) · **`convert_cancel: true`** = วันเดิมงดไว้แล้ว (ไม่ฉุกเฉิน ยังไม่มีคาบชดเชย) เพิ่มแค่ makeup ใต้ `SELECT ... FOR UPDATE` แถวงด (ไม่ได้งด 400 · ฉุกเฉิน 403 · มีชดเชยแล้ว 400) · reason ว่าง = ใช้เหตุผลของการงดเดิม · 🔔 นักศึกษา + ผู้สอนคนอื่นของวิชา (ไม่รวมคนกด) ครั้งเดียว · ตอบ `makeupClassId, notified` |
| `DELETE /courses/:courseId/makeup/:makeupId` | teacher | undo ชดเชย: วันเดิมหรือวันชดเชยผ่านแล้ว 400 · **transaction**: ลบ makeup + ลบงดวันเดิม → เช็คห้อง + `checkDatedSlot` ภายใน transaction → ไม่ว่าง = ROLLBACK 409 · 🔔 นักศึกษา + ผู้สอนคนอื่นของวิชา (ไม่รวมคนกด) |
| `POST /staff/courses/:courseId/emergency-cancel` | system_admin, admin | Break-glass: `reason` ≥ 10 ตัว · วันยังไม่ผ่าน + ตรงวันเรียน · ยังไม่ถูกงด · INSERT `emergency=1`, reason `[ฉุกเฉิน] ...` · audit ติด `emergency` · 🔔 นักศึกษา + ผู้สอนทุกคน · คาบวันนี้ที่สอนจบแล้ว 400 |

### 7.5 `routes/students.js` — นักศึกษา

| Method Path | สิทธิ์ | สิ่งที่ทำ |
|---|---|---|
| `POST /enroll` | student | `course_id` (isId) · `student_id` = token · ไม่มีวิชา 404 · ลงแล้ว 400 · ชนคาบประจำ 409 · ชนสอบ/ชดเชยที่ยังไม่ถึงวัน **ทั้งสองทาง** (ของวิชาใหม่ vs ตารางเรา และของวิชาเรา vs วิชาใหม่) 409 · INSERT ON CONFLICT · เช็คเวลาชน **ไม่นับวิชานี้เอง** (กดลงพร้อมกัน คำขอที่ช้ากว่าได้ 400 "ลงทะเบียนไปแล้ว" ไม่ใช่ 409 ชนกับตัวเอง) |
| `GET /schedule/student/:studentId` | `canViewStudent` | วิชาที่ลง + `teacher_name` |
| `GET /exams/student/:studentId` | `canViewStudent` | สอบทั้งหมดของวิชาที่ลง |
| `GET /cancelled-classes/student/:studentId` | `canViewStudent` | วันงด (รวมวันที่ถูกย้ายไปชดเชย) + เวลาวิชา |
| `GET /makeup-classes/student/:studentId` | `canViewStudent` | คาบชดเชย |

### 7.6 `routes/teachers.js`

| Method Path | สิทธิ์ | สิ่งที่ทำ |
|---|---|---|
| `GET /teacher/students` | teacher | นักศึกษาทุกคนในวิชาที่สอน `[{id,name,email,courses:[{id,course_name}]}]` |
| `GET /teacher/schedule-changes` | teacher | `{cancels, makeups, exams}` ของวิชาที่สอน (ใช้ทำตารางสอน + หน้าประวัติ) |
| `GET /teachers` | teacher, academic_staff, system_admin, admin | อาจารย์ active ทั้งหมด (dropdown) |

### 7.7 `routes/rooms.js` — ห้อง

| Method Path | สิทธิ์ | สิ่งที่ทำ |
|---|---|---|
| `GET /rooms/weekly?date=` | teacher, academic_staff, room_staff, system_admin, admin | สัปดาห์ (จันทร์–อาทิตย์) ที่มี date (ไม่ใส่ = สัปดาห์นี้) · `{from,to,days,rooms,items}` จาก `roomUsageBetween` · ห้องที่ถูกใช้แต่ไม่อยู่ในรายชื่อห้องแสดงด้วย (`unlisted`) |
| `GET /rooms` | 🔑 | ห้องทั้งหมด + `courses` ที่ใช้เป็นห้องประจำ |
| `GET /rooms/available?date=\|day_of_week=&start=&end=&min_capacity=&exclude_course_id=` | 🔑 | ห้อง active ที่ `findRoomClash` ไม่เจอ · `exclude_course_id` = ไม่นับคาบปกติของวิชานั้น (ฟอร์มสอบ/ชดเชยของวิชา ตรงกับที่ server เช็คตอนบันทึก) ไม่ใช่ตัวเลข 400 |
| `POST /rooms` | room_staff, admin | `code` (ซ้ำแบบไม่สนตัวพิมพ์ 400), `building?`, `capacity?` (จำนวนเต็มบวก — ต้องส่งเป็น number) |
| `PUT /rooms/:roomId` | room_staff, admin | แก้ `building/capacity/is_active` (**แก้ code ไม่ได้**) |
| `DELETE /rooms/:roomId` | room_staff, admin | ถูกใช้ใน courses/exams/makeups/การจอง active → 409 (ให้ปิดใช้งานแทน) |
| `GET /rooms/:code/schedule?date=` | room_staff, academic_staff, system_admin, admin | การใช้ห้องวันนั้น: เรียนปกติ (+`cancelled`) · สอบ · สอนชดเชย · จองห้อง (`booking_id`) เรียงตามเวลา |
| `POST /room-bookings` | room_staff, admin | `room_code, booking_date (ยังไม่ผ่าน), start_time, end_time, purpose?` · `findRoomClash` 409 · `booked_by` = token |
| `GET /room-bookings?date=` | room_staff, system_admin, admin | ทุกการจอง (รวมที่ยกเลิก) + `booked_by_name` |
| `PATCH /room-bookings/:bookingId/cancel` | room_staff, admin | status → `cancelled` (ยกเลิกซ้ำ 400) |

### 7.8 `routes/admin.js` — ผู้ดูแล

| Method Path | สิทธิ์ | สิ่งที่ทำ |
|---|---|---|
| `GET /admin/users` | admin, system_admin | ผู้ใช้ทั้งหมด (ไม่มี password) |
| `POST /admin/users` | admin (ทุก role), academic_staff (เฉพาะ teacher → อื่น 403) | `name` (**ไทย + นามสกุล**), `email` (`isEmail` เข้มเท่ากับสมัครเอง · **ไม่จำกัดโดเมน** แม้ตั้ง `ALLOWED_EMAIL_DOMAINS`), `phone?` (`cleanPhone` + `isPhone` เหมือนสมัครเอง), `password`, `role` · อีเมลที่**ยืนยันแล้ว**ซ้ำ 400 · อีเมลที่มีใบสมัคร**ค้างอยู่ (ยังไม่ยืนยัน)** = **แทนที่ใบสมัครนั้น**: ใน transaction เดียว (ล็อกเบอร์ก่อน) `UPDATE` แถวเดิม `WHERE id = ? AND email_verified = 0` (ถ้า `changes` = 0 = เจ้าของเพิ่งยืนยันพอดี → 400 "อีเมลนี้ถูกใช้ไปแล้ว" · แถวเพิ่งถูกลบ → 409 ให้ลองใหม่) ตั้ง name/phone/password/role ตามที่เจ้าหน้าที่กรอก `status='active'` `email_verified=1` `pending_phone=NULL` แล้วลบ `email_otps` + `user_sessions` ของแถวนั้น (รหัสและรหัสผ่านของผู้สมัครค้างใช้ไม่ได้) · ตอบ `{message (บอกว่าแทนที่ใบสมัครเดิม), userId, replacedPending}` และ audit `details.replacedPendingSignup` · เลือก UPDATE แทนลบ+สร้างใหม่ เพราะไม่ต้องไล่ลบตารางที่อ้างถึงผู้ใช้ และ id คงเดิม · อีเมลใหม่ INSERT ด้วย `ON CONFLICT DO NOTHING` · เบอร์ซ้ำกับบัญชียืนยันแล้ว 400 (ค้างในบัญชีไม่ยืนยัน = **ปล่อยให้บัญชีที่สร้างทันที** เพราะเจ้าหน้าที่ล็อกอินแล้ว ต่างจากสมัครเอง) · **ตั้งเบอร์: `db.lock('phone:' + เบอร์)` ก่อน แล้วเช็คเจ้าของเบอร์ใหม่ใต้ล็อกใน transaction เดียวกับ INSERT** (ชนกับสมัคร/ยืนยันอีเมลที่ตั้งเบอร์เดียวกันพร้อมกัน → ได้ 400 ตามกฎ ไม่ใช่ 500) · **ปล่อยเบอร์ด้วยคำสั่งเดียว** `UPDATE users SET phone = NULL WHERE phone = ? AND email_verified = 0` แล้ว SELECT ว่ายังมีใครถือเบอร์ไหม (มี = บัญชียืนยันแล้ว → 400 "เบอร์โทรนี้ถูกใช้ไปแล้ว") — ผู้ถือที่เพิ่งยืนยันพอดีไม่ถูกแตะ · **ปฏิเสธกลางทางต้อง ROLLBACK (L1):** ทุกทางที่ตอบ error หลังปล่อยเบอร์ไปแล้ว **โยน `CreateUserRejected {status, message}`** แล้ว catch นอก `db.transaction` (ห้าม `return { error }` ออกจาก transaction เพราะ = COMMIT การปล่อยเบอร์ ทำให้บัญชีเดิมเสียเบอร์ถาวรทั้งที่คำขอล้ม) · INSERT/UPDATE ไม่เข้า (`changes` = 0) → `whyNotCreated` ดูของจริงแล้วเลือกข้อความ: อีเมลมีบัญชียืนยันแล้ว 400 "อีเมลนี้ถูกใช้ไปแล้ว" → เบอร์มีคนถือ 400 "เบอร์โทรนี้ถูกใช้ไปแล้ว" → นอกนั้น 409 "มีการสมัครด้วยอีเมลนี้อยู่ กรุณารอสักครู่แล้วลองใหม่" (ข้อความเดียวกับ `/register`) · สร้างเป็น `active` (ไม่ต้องยืนยันอีเมล ไม่ต้องอนุมัติ) |
| `DELETE /admin/users/:userId` | admin | ลบตัวเองไม่ได้ · ยังเป็นเจ้าของวิชา 409 · transaction: ลบ notifications, enrollments, course_teachers, email_otps, user_sessions · `room_bookings.booked_by = NULL` · ลบ users (audit_logs/problem_reports เก็บไว้) |
| `PATCH /admin/users/:userId/role` | admin | `new_role` · เปลี่ยนของตัวเองไม่ได้ · ต้องเหลือ admin active ≥ 1 · อาจารย์ที่ยังสอน (เจ้าของ/ผู้สอนร่วม) เปลี่ยนไม่ได้ 409 |
| `GET /admin/users/pending` | admin | รออนุมัติ (ยืนยันอีเมลแล้วขึ้นก่อน) |
| `PATCH /admin/users/:userId/approve` | admin | ต้อง pending + ยืนยันอีเมลแล้ว → active · 🔔 เจ้าของบัญชี |
| `PATCH /admin/users/:userId/reject` | admin | `reason?` → rejected · 🔔 เจ้าของบัญชี (อีเมลถึงผู้สมัคร) |
| `PATCH /admin/users/:userId/password` | admin, system_admin (**รีเซ็ต admin และ system_admin คนอื่นไม่ได้** → 403 · admin รีเซ็ต system_admin ได้) | `new_password` · ไม่ใช่ตัวเอง · ลบทุก session ของบัญชีนั้น · 🔔 เจ้าของบัญชี (ไม่ใส่รหัสในข้อความ) · หน้าเว็บซ่อนปุ่มรีเซ็ตของบัญชี admin/system_admin เมื่อผู้ดูเป็น system_admin |
| `DELETE /admin/courses/:courseId` | admin | transaction: notifications.course_id = NULL · ลบ enrollments, exams, cancelled_classes, makeup_classes, course_teachers, courses |
| `POST /announcements` | admin, system_admin | `message`, `role?` → ผู้ใช้ active ทั้งหมด/เฉพาะ role · 🔔 "ประกาศ: ..." |
| `GET /audit-logs?from&to&q&emergency=1&before&limit` | admin, system_admin | from/to ตามเวลาไทย (UTC−7 ชม.) · `q` ILIKE ชื่อ/การกระทำ/details · ทีละหน้าด้วย `before=<id>` · limit 1–500 · ตอบ `{logs, hasMore}` |

### 7.9 `routes/dashboard.js` · `routes/reports.js` · `routes/notifications.js`

| Method Path | สิทธิ์ | สิ่งที่ทำ |
|---|---|---|
| `GET /teacher/dashboard?from&to` | teacher | `dashboardRange` (ค่าเริ่ม −90 ถึง +30 วัน, ≤ 800 วัน) · ต่อวิชา: `sessions` (นับวันเรียน), `cancels` (งดล้วนไม่ชดเชย ไม่ฉุกเฉิน), `emergency_cancels`, `makeups`, `exams`, `students` · `totals` · `monthly` |
| `GET /admin/dashboard?from&to` | admin, system_admin | `overview` (จำนวนผู้ใช้/รออนุมัติ/ไม่ยืนยัน/วิชา/สอนร่วม/ลงทะเบียน/ห้อง/จองที่จะถึง) · `usersByRole` · `period` · `topTeachers` (10 คน ตามเจ้าของวิชา) · `recentActivity` (audit 10) · **`reports`** `{open, inProgress, resolved, recent(5)}` |
| `POST /reports` | 🔑 ⏱problemReport 10/ชม./ผู้ใช้ | `category` (bug/schedule/room/account/other), `title` ≤120, `detail` ≤2000, `page?` · เก็บชื่อ/role ผู้แจ้งไว้ในแถว |
| `GET /reports/me` | 🔑 | 50 รายการล่าสุดของตัวเอง + `admin_note` |
| `GET /reports?status=open\|in_progress\|resolved\|active` | admin, system_admin | ≤ 500 รายการ + `counts` |
| `PATCH /reports/:reportId` | admin, system_admin | `status?`, `admin_note?` (≤1000) · ไม่เปลี่ยน = ตอบเฉย ๆ · transaction: อัปเดต + INSERT notification ถึงผู้แจ้ง (ในระบบเท่านั้น ไม่ส่งอีเมล) |
| `GET /notifications/me` | 🔑 | 100 ล่าสุด + `course_name` (+ `read_at`, `kind`, `ref_date`) |
| `GET /notifications/unread-count` | 🔑 | `{ count }` ที่ยังไม่อ่าน (ตัวเลขข้างเมนู) |
| `POST /notifications/read` | 🔑 | ทำเครื่องหมายอ่านแล้วทั้งหมดของตัวเอง → `{ marked }` · **ไม่ลง audit** (`SKIP`) · หน้าเว็บเรียกเมื่อเปิดหน้าการแจ้งเตือน |

---

## 8. Logic สำคัญ (อ่านก่อนแก้กฎ)

> 💡 **อธิบายง่าย ๆ:** หัวข้อนี้คือ "กฎของระบบ" ที่ซ่อนอยู่ในโค้ด เช่น เวลาแบบไหนถือว่าชน (ทับกันแม้นาทีเดียว = ชน · ต่อกันพอดี = ไม่ชน) การสมัคร→ยืนยันอีเมล→ใช้งาน การเข้าสู่ระบบและหมดอายุ การแจ้งเตือน และการจำกัดความถี่กันคนยิงรัว ๆ

### 8.1 การเช็คตารางชน (`services/schedule.js`, `services/rooms.js`)

**ทับกัน** = `toMin(start1) < toMin(end2) && toMin(end1) > toMin(start2)` (ต่อกันพอดี เช่น 09–11 กับ 11–12 **ไม่ชน**)

| ฟังก์ชัน | ใช้ตอน | เช็คอะไร |
|---|---|---|
| `findTeacherClash(teacherId, day, start, end, excludeCourseId?)` | สร้างวิชา · แก้วัน-เวลา (ทุกผู้สอน) · เพิ่มผู้สอนร่วม | คาบประจำของวิชาที่อาจารย์สอน (รวมสอนร่วม) วันเดียวกัน |
| `findStudentConflicts(courseId, day, start, end)` | แก้วัน-เวลาวิชา | คาบประจำของวิชาอื่นที่นักศึกษาในวิชานี้ลงไว้ → `[{studentName, conflictCourseName, conflictTeacherName, conflictDay, conflictTime}]` |
| `findDatedClash(courses, {date, startTime, endTime, skipRegularOf?})` | ภายใน checkDatedSlot · ลงทะเบียน | **ตามวันจริง:** (1) คาบปกติของวันนั้น — **ถ้าถูกงดวันนั้น = ว่าง** (2) คาบชดเชยที่ย้ายมาลงวันนั้น (3) สอบวันนั้น → `{type, course, when}` |
| `checkDatedSlot(course, {date, startTime, endTime, skipOwnRegular=true, what})` | สอบ · ชดเชย · undo งด · undo ชดเชย | ผู้สอน **ทุกคน** (409 + `teacherConflicts[]` ครบทุกคนที่ไม่ว่าง) แล้วนักศึกษา **ทุกคน** (409 + `conflicts[]` มี `studentId, type, conflictCourseId`) · body มี `slot {date, start_time, end_time}` (หน้าเว็บเปิดตารางนักศึกษาที่ชนไปที่สัปดาห์นั้น) · คืน `null` หรือ `{status, body}` |
| `busySlots(course, from, to)` | `GET /courses/:id/busy` | ช่วงที่ผู้สอนทุกคน/นักศึกษาทุกคนของวิชาไม่ว่าง ต่อวัน (กฎเดียวกับ `findDatedClash`, ไม่นับคาบปกติของวิชาตัวเอง) → `[{date, start, end, who, course_name, count}]` ไม่มีรายชื่อ · query รวม (ไม่วนทีละนักศึกษา) |
| `findRoomClash(room, {date \| dayOfWeek, startTime, endTime, excludeCourseId?})` | ทุกที่ที่ใช้ห้อง | (1) คาบประจำในห้อง (ถ้าระบุ date และวิชานั้นงดวันนั้น = ว่าง) (2) สอบ (3) ชดเชย (4) การจอง active · โหมด `dayOfWeek` (ห้องประจำ): ของครั้งเดียวชนถ้าเป็น **วันในอนาคต** ที่ตรงวันในสัปดาห์ · `room` ว่าง = ไม่เช็ค |
| `roomUsageBetween(from, to)` | ตารางห้องรายสัปดาห์ | กระจายคาบประจำลงวันที่ (+`cancelled`/`moved`) + ชดเชย/สอบ/จอง |

### 8.2 วงจรของคาบเรียน 1 ครั้ง

```
คาบปกติ (courses ทุกสัปดาห์)
 ├─ งด 1 ครั้ง ............ cancelled_classes(emergency=0)   undo: DELETE cancel-once (ถ้าไม่ได้ย้ายไปชดเชย ไม่ฉุกเฉิน)
 ├─ ย้ายไปชดเชย ........... cancelled_classes + makeup_classes (transaction)   undo: DELETE makeup (ลบทั้งคู่ใน transaction)
 └─ ฉุกเฉินโดยผู้ดูแล ...... cancelled_classes(emergency=1)   อาจารย์ undo ไม่ได้ (403)
สอบนอกเวลา ................ exams   ยกเลิก: DELETE exams (เฉพาะที่ยังไม่ผ่าน)
```
- "วันงดที่เป็นการย้าย" ดูจาก `makeup_classes.original_date = cancel_date` (หน้าเว็บใช้ `makeupFor()`)
- สถิติ: งด = งดที่ไม่มีชดเชยและไม่ฉุกเฉิน · undo ถูกลบจริงจึงไม่ถูกนับ

### 8.3 การสมัคร → ใช้งาน

```
POST /register (email_verified=0, teacher=pending) → OTP อีเมล (dev: พิมพ์ [OTP-DEV] ใน console)
 → POST /register/verify (OTP + รหัสผ่าน) → email_verified=1 (+ ย้ายเบอร์ที่รอไว้ pending_phone → phone)
     student: ล็อกอินได้เลย · teacher: แจ้ง admin → admin approve → active
ไม่ยืนยันภายใน 7 วัน (UNVERIFIED_ACCOUNT_DAYS) → cleanup ลบบัญชี
```
แอดมิน/ฝ่ายวิชาการสร้างให้ (`POST /admin/users`) = active + verified ทันที (ถ้าอีเมลมีใบสมัครค้าง จะแทนที่ใบสมัครนั้น — รหัส OTP/รหัสผ่านเดิมของผู้สมัครใช้ไม่ได้)

**กฎที่ห้ามพังของการสมัคร/ยืนยัน (ปิดช่อง race แล้ว — แก้ต้องรัน `npm test -- security-fixes`)**
- อีเมลที่ยังไม่ยืนยัน = สมัครทับได้ แต่ UPDATE ต้องมี `AND email_verified = 0` และเช็ค `changes` · ยืนยันต้อง `UPDATE ... WHERE email_verified = 0 AND password = <hash ที่เพิ่งเทียบ>` และเช็ค `changes` (ไม่งั้นผู้ร้ายสมัครทับพร้อมเจ้าของกำลังยืนยัน แล้วยึดบัญชีที่ยืนยันแล้วด้วยรหัสผ่านของตัวเองได้)
- ตัวนับเดา OTP ต้อง atomic (จองสิทธิ์ด้วย `UPDATE ... WHERE attempts < 5 RETURNING` ก่อนเทียบรหัส)
- เบอร์โทรที่ค้างในบัญชีไม่ยืนยัน **ไม่ถูกแย่งตอนสมัคร** (เก็บ `pending_phone`) ย้ายตอนยืนยันสำเร็จเท่านั้น · แอดมินสร้างบัญชีปล่อยเบอร์ทันที
- **ทุกจุดที่ตั้ง `users.phone` ต้อง `db.lock('phone:' + เบอร์)` เป็นอย่างแรกใน transaction แล้วเช็คเจ้าของเบอร์ใหม่ใต้ล็อก** (`/register`, `/register/verify` → `claimPendingPhone`, `POST /admin/users`) — ไม่งั้น 2 คำขอที่ตั้งเบอร์เดียวกันพร้อมกันเห็นเบอร์ว่างทั้งคู่ แล้วชน unique ของ `users.phone` (500) · ผลเมื่อชนกัน: เบอร์เป็นของคนที่ COMMIT ก่อน คนช้ากว่ายืนยันอีเมลสำเร็จโดยเบอร์คง NULL (สมัครหรือแอดมินสร้างด้วยเบอร์ที่เพิ่งถูกยืนยันไป → 400 "เบอร์โทรนี้ถูกใช้ไปแล้ว")
- **ปฏิเสธคำขอกลางทางใน `db.transaction` ต้อง `throw` ไม่ใช่ `return { error }`** เมื่อมีการแก้ข้อมูลไปแล้วก่อนหน้า (เช่น `POST /admin/users` ปล่อยเบอร์ออกจากบัญชีค้างก่อนเช็คอีเมล) — `return` = COMMIT สิ่งที่แก้ไปแล้ว · `/register` ไม่เข้าข่ายเพราะไม่แก้อะไรก่อนจุดที่ `return { error }`
- ตัวล้างบัญชีค้าง (`cleanup.js`) ลบเฉพาะแถวที่ยังเข้าเงื่อนไข "ตอนลบ": ล็อกแถวผู้ใช้ + แถว OTP แล้วตรวจซ้ำก่อนลบ (หัวข้อ 8.10) — แอดมินสร้างบัญชีทับใบสมัครค้างระหว่างทาง บัญชีจึงไม่ถูกลบ
- ส่งอีเมลรหัสยืนยันถูกจำกัด 3 ชั้น (ต่ออีเมล/ทั้งระบบรายชั่วโมง/รายวัน — หัวข้อ 8.7) นับในฐานข้อมูล**ก่อนส่งจริง** ใน handler (`reserveOtpSend`) และจำกัดโดเมนได้ด้วย `ALLOWED_EMAIL_DOMAINS` · **ห้ามย้ายกลับไปเป็น middleware แบบ `skipFailedRequests`** (client ตัดการเชื่อมต่อแล้วตัวนับลด ส่งอีเมลเกินโควตาได้)

### 8.4 Session และ token

- JWT payload `{ id, role, sessionStart, sid, remember? }` อายุ `JWT_EXPIRES_IN` (1h) · ต่ออายุได้ถึง `SESSION_MAX_HOURS` (12) นับจาก `sessionStart` · `issueToken` ตัด `exp` ไม่ให้เกิน `sessionStart` + อายุสูงสุดของ session (ต่อตอนใกล้ครบเวลาแล้ว token ไม่เลยเวลานั้น) · `SESSION_MAX_HOURS` จำกัด 1–168 และ `REMEMBER_DAYS` 1–90 (`parseBoundedInt` ใน `config.js`: ไม่ใช่ตัวเลข/ต่ำกว่าช่วง = ค่าเริ่มต้น, สูงกว่า = ตัดเหลือค่าสูงสุด)
- **จดจำเครื่องนี้** (นักศึกษาเท่านั้น): token อายุ `REMEMBER_DAYS` (30) วัน ต่ออายุได้ถึง 30 วันนับจากล็อกอิน · `services/tokens.js` `issueToken(user, start, sid, {remember})` + `sessionMaxSeconds({remember, role})` · `verifyToken` ปฏิเสธ token จดจำเมื่อบัญชีไม่ใช่นักศึกษาแล้ว · **ข้อแลก:** เครื่องที่ติ๊กไว้ใครหยิบไปก็เข้าได้ 30 วัน (ตัดได้ด้วยเปลี่ยนรหัส/ให้แอดมินรีเซ็ต) — หน้าเข้าสู่ระบบเตือน "อย่าติ๊กบนเครื่องสาธารณะ" · หน้าเว็บจำอีเมลล่าสุด (`lastEmail`) เฉพาะเมื่อ server ตอบ `user.remember` (ล็อกอินแบบอื่นลบค่าเดิมทิ้ง) · กดออกจากระบบเอง = ลบ · ออกอัตโนมัติ (ไม่ได้ใช้งาน/หมดอายุ/ถูกเพิกถอน) = ลบ เว้นแต่เป็นเครื่องที่จดจำไว้ · `logout()` ล้างฟอร์มเข้าสู่ระบบด้วย
- `verifyToken` ทุกคำขอ: JWT ถูก (**รับเฉพาะ HS256** — `jwt.verify(..., { algorithms: ['HS256'] })` และ `issueToken` เซ็น HS256 ชัดเจน) + บัญชี `active` + มีแถว `user_sessions` ที่ `id = sid` และ `expires_at` ยังไม่ผ่าน (ผ่านแล้ว = 401 `SESSION_EXPIRED` แม้ตัวล้างข้อมูลยังไม่ลบแถว) → `req.user = {...decoded, role: role ล่าสุดจาก DB}`
- logout / เปลี่ยนรหัส (ลบ session อื่น) / รีเซ็ตรหัส (ลบทุก session) = token หลุดทันที (`SESSION_REVOKED`)
- หน้าเว็บเก็บ token ใน `localStorage` (ไม่มี cookie → ไม่มี CSRF) · idle 30 นาทีออก (ยกเว้นจดจำเครื่องนี้) · ต่ออายุเมื่อเหลือ < 10 นาทีและยังใช้งานอยู่ · หลายแท็บใช้ร่วมกัน

### 8.5 แจ้งเตือน (`services/notify.js`)

`notifyStudents(users, courseId|null, message, { kind, date }?)` — ชื่อเก่า แต่ใช้กับ **ผู้ใช้ทุก role** · `kind`/`date` ไม่บังคับ (บันทึกเป็น `kind`/`ref_date`)
1. INSERT `notifications` ทุกคนในคำสั่งเดียว (`unnest(?::int[])`) → เมนู "การแจ้งเตือน" เห็นทันที
- `routes/class-changes.js` ใช้ `notifyCourse(courseId, actorId, message, opts, students?)` = นักศึกษา + ผู้สอนคนอื่น แล้วคืน `{ students, teachers }` (จำนวนผู้รับที่ตอบกลับให้หน้าเว็บ) **ข้อความแจ้งเตือนขึ้นต้นด้วยสิ่งที่เกิด** ไม่ใช่ "แจ้งเตือน:" — `งดเรียน:` `ย้ายไปสอนชดเชย:` `สอนชดเชย:` `เพิ่มสอบนอกเวลา:` `ยกเลิกสอบ:` `กลับมาเรียนปกติ:` `ยกเลิกคาบชดเชย:` `ด่วน — งดเรียน:` `ย้ายห้อง:` `แก้ไขวิชา:` `เพิ่มเป็นผู้สอนร่วม:` · ใช้ "คาบถัดไปเรียนตามปกติ" (ไม่ใช่ "สัปดาห์หน้า" — งดล่วงหน้าหลายสัปดาห์ได้) · ฟอร์มหน้าเว็บแสดงตัวอย่างข้อความรูปแบบเดียวกัน (`previewText` ใน courses.js)
- **ข้อความถึงผู้ใช้ใช้วันที่/ชื่อวันภาษาไทยเสมอ**: `thaiDate("2026-10-22")` → "พฤหัส 22 ต.ค. 2569" · `dayThai("Thursday")` → "พฤหัสบดี" (`utils/datetime.js`) — ห้ามใส่ `YYYY-MM-DD` หรือ `Monday` ลงข้อความ error/แจ้งเตือน
2. SMS จำลอง (console) ถ้ามีเบอร์ — **บน production ไม่พิมพ์เบอร์และข้อความ** (พิมพ์แค่ "[จำลอง SMS] 1 ฉบับ") นอก production พิมพ์เต็ม (`utils/privacy.js` `smsLogLine`)
3. อีเมลเข้าคิวในหน่วยความจำ ส่งทีละฉบับเบื้องหลัง (subject "แจ้งเตือนการเปลี่ยนแปลงตารางเรียน", text ล้วน)
- **ช่องทางส่ง:** ตั้ง `GMAIL_CLIENT_ID/SECRET/REFRESH_TOKEN` ครบ = **Gmail API ทาง HTTPS** (`services/gmail-api.js`) · ไม่งั้นใช้ SMTP + `GMAIL_APP_PASSWORD` (timeout 10 วิ) · **Render แผนฟรีปิดพอร์ต SMTP ตั้งแต่ ก.ย. 2568 → บน Render ต้องใช้ Gmail API** (ขั้นตอน docs/DEPLOY-RENDER.md ข้อ 4A)
- ไม่ต้องห่อ try/catch เรื่องอีเมล · ห่อถ้าไม่อยากให้ error ของ INSERT ทำให้คำขอล้ม (หลายที่ห่อแล้วใช้ `console.error`)
- OTP ใช้ `sendEmail` แบบรอผล (ต้องบอกผู้ใช้ว่าส่งได้ไหม) · ไม่ตั้ง Gmail = ไม่ส่ง
- **log ปิดบังอีเมลผู้รับเสมอ** (`maskEmail` → `a***@domain`) ทั้ง `notify.js` และ `gmail-api.js` · ข้อความ error ของ SMTP/Gmail API ที่ย้ำที่อยู่ผู้รับกลับมาผ่าน `maskEmailsIn` ก่อนพิมพ์ด้วย — **ยกเว้นบรรทัด `[OTP-DEV]` ใน `services/otp.js`** ที่คงอีเมลเต็มไว้ (พิมพ์เฉพาะนอก production) เพราะ `tests/helpers.js` `readOtp` อ่านรหัสจากบรรทัดนั้น · ห้ามเพิ่ม log ที่พิมพ์อีเมล/เบอร์/ข้อความแจ้งเตือนของผู้ใช้ตรง ๆ

### 8.6 ตรวจข้อมูลเข้า (`middleware/validate.js`)

- `validateBody` (ทุกคำขอ): body ต้องเป็น object ธรรมดา ค่าแต่ละช่องห้ามเป็น object/array · ความยาวตาม `LIMITS` (`name` 100, `email` 254, `phone` 20, `course_name` 200, `reason`/`note` 500, `purpose` 200, `building` 100, `code`/`room`/`room_code` 30, `title` 120, `detail`/`message` 2000, `admin_note` 1000, `page` 100, อื่น ๆ 1000)
- `idParams(router, 'courseId', ...)` ทุก router ที่มี `:xxxId` · `isId` = จำนวนเต็มบวก ≤ 2147483647
- `normEmail` (trim + lower) ใช้ก่อนบันทึก/ค้นหาอีเมลเสมอ · **`isEmail`** = `^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$` + ยาว ≤ 254 (ตรวจความยาวก่อน regex) — ปฏิเสธ `a<b@x.com`, `x,y@evil.com`, `ชื่อ<a@b.com>` · ใช้เฉพาะตอน **ตั้งอีเมลใหม่** (สมัคร / `POST /admin/users`) ล็อกอินไม่ตรวจรูปแบบ (บัญชีเก่าที่อีเมลแปลกยังเข้าได้) · **`isAllowedEmailDomain(email, domains)`** (ตรงทั้งโดเมน ไม่สนตัวพิมพ์ · `domains` ว่าง = ผ่านหมด) ใช้กับ `/register` เท่านั้น
- **`cleanPhone`** (ตัดช่องว่าง `-` `.`) · **`isPhone`** = `^0\d{8,9}$` · `PHONE_ERROR` = "เบอร์โทรไม่ถูกต้อง (ตัวเลข 9–10 หลัก ขึ้นต้นด้วย 0)" — ใช้ที่ `/register` และ `POST /admin/users` · เบอร์ที่มีอยู่ในฐานข้อมูลแล้วไม่ถูกแปลงย้อนหลัง
- `cleanText` (trim, '' ถ้าไม่ใช่ข้อความ) · **`cleanName`** (trim + รวมช่องว่าง)
- **`isThaiName`**: อักขระ `ก-ฺ` (U+0E01–0E3A), `เ-๎` (U+0E40–0E4E), เว้นวรรค, จุด · **อย่างน้อย 2 คำ** (ชื่อ + นามสกุล) · ทุกคำมีพยัญชนะ · ไม่รับตัวเลขไทย/฿/อังกฤษ · ใช้ที่ `/register`, `POST /admin/users`, `create-admin.js` · ข้อความ `THAI_NAME_ERROR` · หน้าเว็บมี `pattern` เดียวกันใน `index.html` และ `THAI_NAME_INPUT` (ui.js) — **แก้ต้องแก้ทั้ง 3 ที่** · ผู้ใช้เดิมไม่ถูกบังคับย้อนหลัง
- `passwordProblem` ทุกที่ที่ตั้งรหัสผ่าน

### 8.7 Rate limit (`middleware/rate-limit.js` ตัวนับในหน่วยความจำ = server เครื่องเดียว รีสตาร์ทนับใหม่ · ยกเว้นโควตาส่งอีเมลรหัสยืนยันที่นับในฐานข้อมูล)

| ตัว | key | ขีด |
|---|---|---|
| `api` | IP | 300 คำขอ/นาที (ทุก API) |
| `loginPerAccount` | IP+อีเมล | ผิด 5 /15น. |
| `loginPerEmail` | อีเมล | ผิด 10 /15น. |
| `loginPerIp` | IP | ผิด 20 /15น. |
| `register` · `otpResend` | IP | 5 /ชม. |
| `otpVerify` | IP+อีเมล | ผิด 10 /15น. |
| `passwordChange` | ผู้ใช้ | ผิด 5 /15น. |
| `problemReport` | ผู้ใช้ | 10 /ชม. |

**โควตาส่งอีเมลรหัสยืนยัน** (`reserveOtpSend` ใน `services/otp.js`, ค่าใน `OTP_SEND_LIMITS`) — ใช้กับ `POST /register` และ `POST /register/resend` รวมกัน · กันยิงสมัครด้วยอีเมลคนอื่นจนกล่องจดหมายเขาเต็ม และกันโควตาส่งของ Gmail (~500 ฉบับ/วัน) หมด

| เพดาน | นับ | ขีด |
|---|---|---|
| ต่ออีเมล (key `emailQuotaKey`, ไม่สน IP) | แถวใน `otp_sends` ของ key นั้น (alias `+tag` / จุดของ gmail รวมเป็นกล่องเดียว) | **3 ฉบับ / 3 ชม.** (สมัคร + ขอรหัสใหม่ รวมกัน) |
| ทั้งระบบ รายชั่วโมง | ทุกแถว | 60 ฉบับ / ชม. |
| ทั้งระบบ รายวัน | ทุกแถว | 200 ฉบับ / 24 ชม. |

- **วิธีนับ:** ใน `db.transaction` + `db.lock('otp-send')` (ล็อกเดียวทั้งระบบ เพราะเพดานรวมต้องนับข้ามอีเมล) — ดูว่า "ใบที่ N ล่าสุด" ในช่วงนั้นมีไหม (`ORDER BY sent_at DESC LIMIT 1 OFFSET N-1`) ถ้าไม่มีทุกเพดานผ่าน → INSERT 1 แถว · คำขอที่ยิงพร้อมกันต่อคิวทีละคำขอ รวมกันจึงไม่เกินเพดาน · ชนหลายเพดานพร้อมกัน = บอกเวลารอของตัวที่นานสุด
- **นับตรงจุดที่จะส่งจริง** (ไม่ใช่ middleware): `/register` จองเป็นคำสั่งสุดท้ายของ transaction สมัคร/สมัครทับ (เกินโควตา = โยน `OtpQuotaError` ย้อนทั้งหมด ไม่แก้บัญชีใคร) · `/register/resend` จองหลังผ่านด่านรอ 60 วิ · การนับ COMMIT ก่อนส่งอีเมล จึง**ไม่ย้อนกลับเมื่อ client ตัดการเชื่อมต่อ** (ของเดิมใช้ `skipFailedRequests` ซึ่งลดตัวนับเมื่อ client หลุด ส่งได้ 75 ฉบับนับ 1)
- **ไม่กินโควตา:** ข้อมูลผิด (400) · อีเมลซ้ำ/เบอร์ซ้ำ · ยังไม่ครบ 60 วิ (`recentlySent` ของ /register = ตอบ 200 ไม่ส่งซ้ำ · `OTP_COOLDOWN` ของ /resend) · ส่งอีเมลล้มเหลว**นับแล้วไม่คืน** (ไม่รู้ว่าอีเมลออกไปแล้วหรือไม่ — เลือกกันไว้ก่อน)
- **ข้อความ 429** (`code: 'RATE_LIMITED'`, header `Retry-After`): บอกเวลารอเป็นนาที (เกิน 2 ชม. เป็นชั่วโมง `waitTextMs`) · เต็มต่ออีเมล = เพิ่มคำแนะนำ "ถ้าไม่ได้เป็นคนขอรหัสเอง กรุณาแจ้งเจ้าหน้าที่/ผู้ดูแลระบบ — เจ้าหน้าที่สร้างบัญชีให้ได้โดยไม่ต้องรอรหัส" (จริง: `POST /admin/users` แทนที่ใบสมัครค้างของอีเมลนั้นได้) · ไม่ใส่ `retryAfter` ใน JSON (หน้าเว็บเอาไปนับถอยหลังเป็นวินาทีที่ปุ่ม "ส่งรหัสใหม่")
- **ข้อแลกเปลี่ยน:** (1) ต่ออีเมลใช้ช่วงสั้นแทน 5 ครั้ง/24 ชม. เดิม — คนแกล้งยิงอีเมลของเหยื่อทำให้เหยื่อรอได้ไม่เกิน 3 ชม. (เดิม 24 ชม.) แต่กล่องของเหยื่อถูกยิงได้สูงสุด 24 ฉบับ/วัน (เดิม 5) · ผู้ร้ายยิงต่อเนื่องก็ล็อกอีเมลนั้นไว้ได้ตลอด (ทางออก = เจ้าหน้าที่สร้างบัญชีให้) (2) ผู้ยิงถึงเพดานรวมทำให้ผู้สมัครคนอื่นสมัคร/ขอรหัสไม่ได้จนหมดช่วง (ดีกว่าอีเมลแจ้งเตือนจริงส่งไม่ออกทั้งระบบ) (3) **key นับโควตา (`emailQuotaKey` ใน `middleware/validate.js`)**: ตัด `+...` หน้า `@` ทุกโดเมน · `gmail.com`/`googlemail.com` ตัดจุดด้วยและรวมเป็น `gmail.com` · โดเมนอื่นไม่ตัดจุด (`a.b@x.com` ≠ `ab@x.com`) · ส่วนหน้า `@` ว่างหลังตัด = ใช้อีเมลเดิม · ใช้นับเท่านั้น — อีเมลที่เก็บในบัญชี/ใช้ส่งไม่เปลี่ยน · ที่ยังรวมไม่ได้: alias แบบอื่นของผู้ให้บริการเฉพาะราย (เช่นโดเมนเสริมที่ชี้กล่องเดียวกัน) (4) ตาราง `otp_sends` เก็บ key ของอีเมลที่ถูกขอรหัส (รวมของคนที่ไม่มีบัญชี) ไม่เกินราว 25 ชม.: ลบทุกครั้งที่จองโควตา + cleanup ลบทุกชั่วโมง

ตอบ 429 `{error: '... กรุณารอประมาณ N นาที...', code: 'RATE_LIMITED'}` · IP จริงมาจาก `trust proxy` = `TRUST_PROXY` (ค่าเริ่ม 1; เปิด server ตรงต้อง `false` ไม่งั้นปลอม `X-Forwarded-For` หลบได้)

### 8.8 Audit log (`middleware/audit.js`)

- บันทึกอัตโนมัติทุก POST/PUT/PATCH/DELETE ที่ status < 400 + ล็อกอินล้มเหลว (401/403) · ข้าม `POST /auth/refresh` และ `POST /notifications/read` (`SKIP`)
- `action` = `ACTIONS['METHOD /path/:param']` (ไม่มี = เห็นเป็น path) · `details` = params + body (sanitize: key ที่มี pass/otp/token/secret → `***`; route `/register*` ปิด key ที่มี code ด้วย)
- handler เติมได้: `res.locals.audit = { actor, details, emergency, targetId }` (เช่น สมัคร/ล็อกอินที่ยังไม่มี `req.user`)

### 8.9 วันที่และเวลา

- **Server "วันนี้" = `localToday()`** (เวลาไทย `APP_TIMEZONE`) เสมอ — server จริงเป็น UTC · ห้าม `new Date().toLocaleDateString()` ตรง ๆ
- `getDayOfWeekFromDate`/`shiftDate` อ่าน `YYYY-MM-DD` เป็นเที่ยงคืนเวลาเครื่อง → ได้วันในสัปดาห์ถูกทุกเขตเวลา
- `checkUpcomingDate(date, label)` = รูปแบบถูก + ไม่ก่อนวันนี้ (วันนี้ใช้ได้)
- หน้าเว็บใช้ **เวลาไทย** เหมือน server (`format.js` `today()` / `nowTime()` ใช้ `timeZone: Asia/Bangkok`) — เครื่องผู้ใช้ตั้งเขตเวลาอื่นก็ได้ "วันนี้" ตรงกับ server
- ช่วงเวลาที่เลือกได้ในฟอร์ม 06:00–22:00 ทีละ 15 นาที (`TIME_OPTIONS`) · server รับเวลาใดก็ได้ที่ `HH:MM` ถูกและ start < end

### 8.10 ล้างข้อมูลเก่า (`services/cleanup.js`)

รัน 10 วิหลังเปิด server แล้วทุก 24 ชม. (ยกเว้น `otp_sends` ที่มี `setInterval` แยกลบทุก 1 ชม. ด้วย `purgeOtpSends`): session หมดอายุ (เสมอ) · บัญชีไม่ยืนยันอีเมลที่**รหัสล่าสุด**ส่งไปนานกว่า `UNVERIFIED_ACCOUNT_DAYS` (7) — บัญชีที่ยังไม่มีแถว OTP ไม่ลบ (กันชนกับ /register ที่สร้างผู้ใช้ก่อนบันทึกรหัส ซึ่งเคยทำให้ผู้สมัครได้ 500) · **ลบแบบตรวจซ้ำใต้ล็อก (L2):** คัดรายชื่อก่อนโดยไม่ล็อก แล้ว `deleteStaleUnverified` ใน transaction เดียว — (1) ล็อกแถวผู้ใช้ `FOR UPDATE` เรียง id (2) ล็อกแถว `email_otps` `FOR UPDATE` (3) ตรวจเงื่อนไข "ไม่ยืนยัน + รหัสล่าสุดเก่ากว่ากำหนด" ซ้ำ**เป็นคำสั่งแยก** (คำสั่งใหม่ = ข้อมูลล่าสุดหลังรอล็อก · ถ้ารวมกับคำสั่งล็อก subquery `MAX(sent_at)` จะใช้ข้อมูลตอนเริ่มคำสั่ง ยังเห็นรหัสเก่าของบัญชีที่เพิ่งสมัครทับ) แล้วลบเฉพาะ id ที่ยังเข้าเงื่อนไข — ผลคือบัญชีที่แอดมินเพิ่งสร้างทับ / ผู้สมัครเพิ่งยืนยัน / เพิ่งสมัครทับหรือขอรหัสใหม่ **ไม่ถูกลบ** · ช่องที่เหลือ (มิลลิวินาที, ตัวล้างรันวันละครั้ง): `/register` สมัครทับบัญชีที่ค้างเกิน 7 วัน COMMIT แล้วแต่ `issueOtp` ยังไม่บันทึกรหัสใหม่ ถ้าตัวล้างคัดและตรวจซ้ำตรงช่วงนั้นพอดี บัญชีถูกลบ แล้ว `issueOtp` ชน FK → ผู้สมัครเห็น error 500 ให้สมัครใหม่ (ไม่ใช่บัญชีหายเงียบ ๆ) · `/register/resend` ของบัญชีค้างเกิน 7 วันก็เช่นกัน · `purgeOtpSends` ล็อก `'otp-send'` เหมือนตอนจองโควตา · แจ้งเตือน > `NOTIFICATION_RETENTION_DAYS` (365) · audit > `AUDIT_RETENTION_DAYS` (0 = เก็บตลอด) · **`otp_sends` เก่ากว่า 1 วัน (เสมอ ตั้งค่าไม่ได้ เท่าช่วงนับโควตายาวสุด · ลบทุกชั่วโมง + ทุกครั้งที่ `reserveOtpSend` จึงค้างไม่เกินราว 25 ชม.)** — คืนใน `removed.otpSends`

---

## 9. หน้าเว็บ

> 💡 **อธิบายง่าย ๆ:** หน้าเว็บมีไฟล์ HTML เดียว เมื่อกดเมนู JavaScript จะวาดเนื้อหาใหม่ในหน้าเดิม (ไม่โหลดหน้าใหม่) · แต่ละเมนูคือฟังก์ชันหนึ่งใน `public/js/pages/` ที่เรียก API แล้ววาดตาราง/ฟอร์ม · ชิ้นส่วนที่ใช้ซ้ำ (ฟอร์ม หน้าต่าง ตารางสัปดาห์) อยู่ใน `core/` และ `components/`

### 9.1 การเริ่มต้น (`main.js`)
`setUnauthorizedHandler(logout)` + `setRouteHandler(renderRoute)` + `setSlowHandler` (toast รอ server) + `setConflictPeek` → `initUi` (เลือกเวลาเริ่มแล้วตั้งเวลาจบ +1 ชม. · วันที่ พ.ศ. ใต้ช่องวันที่ · modal ถามก่อนปิดถ้ากรอกค้าง · ปิดเมนู "เพิ่มเติม") → `initTheme` → `initAuthForms` → `initSessionWatch` → `initMenuSheet` → ไม่มี session = `showAuth()` · token หมด/idle เกิน (ไม่นับเมื่อจดจำเครื่องนี้) = `logout(reason)` · ไม่งั้น `showApp()`

### 9.2 Router และเมนู (`app/router.js`)
URL = `#<menuId>` (หน้าตาราง `schedule`/`timetable` รับ `#schedule?week=YYYY-MM-DD` = เปิดสัปดาห์นั้น — ลิงก์จากการแจ้งเตือน) · `renderRoute()` หาเมนูของ role (ไม่เจอ = เมนูแรก) → ปิดเมนูมือถือ → ตั้ง `.active` + `aria-current` → ล้าง `el.onclick/onchange` → `LOADING` → เรียกฟังก์ชันหน้า `(el[, week]) => Promise` · error = `errorState()` + ปุ่มลองอีกครั้ง · จบแล้ว**โฟกัสที่ `#view h1`** (ยกเว้นมี dialog เปิด) และ `refreshUnread()` (ตัวเลขการแจ้งเตือน)

**จอ ≤ 576px:** `#tabbar` แถบเมนูล่าง = 4 เมนูแรก (ชื่อสั้นจาก `MENU_SHORT` ใน `core/nav.js`) + "เพิ่มเติม" (`#tabMore`) เปิดเมนูเต็ม (`#app.menu-open #menu`) — role ที่มีเมนู ≤ 5 แสดงครบไม่มีปุ่มเพิ่มเติม · `setMenuBadge` อัปเดตทั้ง `#menu` และ `#tabbar` · แถบบน (`.sidebar`) ไม่ติดจอ แถบค้นหาหน้าลงทะเบียน (`#enrollFilter`) ติดบนจอแทน · เมนูเต็มที่เปิดจาก "เพิ่มเติม" ซ่อนรายการที่อยู่บนแถบล่างแล้ว (`#menu a.in-tab`)

| role | เมนู (id → ฟังก์ชัน) |
|---|---|
| student | schedule→`studentSchedule` · notifications→`viewNotifications` · makeups→`studentMakeups` · exams→`studentExams` · enroll→`studentEnroll` · report→`viewReportProblem` (เรียงตามที่ใช้บ่อย — ลงทะเบียนใช้แค่ต้นเทอม) |
| teacher | courses→`teacherCourses` · notifications · timetable→`teacherTimetable` · students→`teacherStudents` · stats→`teacherDashboard` · roomweek→`viewRoomWeek` · available→`viewAvailableRooms` · report |
| academic_staff | courses→`viewAllCourses` · teachers→`staffCreateTeacher` · rooms→`viewRooms` · roomweek · available · report · notifications |
| room_staff | rooms→`viewRooms` · bookings→`viewBookings` · roomweek · available · report · notifications |
| system_admin | dashboard→`adminDashboard` · reports→`adminReports` · users→`adminUsers` · courses→`viewAllCourses` · rooms · bookings · roomweek · available · announce→`viewAnnouncement` · audit→`viewAuditLogs` · notifications |
| admin | เหมือน system_admin + pending→`adminUsers(el,{pendingOnly:true})` (ลำดับที่ 2) |

ไอคอนเมนู: `MENU_ICONS` ใน `core/nav.js` (ชื่อ Bootstrap Icons)

### 9.3 หน้า → ปุ่ม → API

| หน้า (ไฟล์) | ทำอะไร / เรียก API |
|---|---|
| `studentSchedule(el, week)` (student.js) | `loadStudentWeekData` (4 GET ของนักศึกษา) · การ์ด **คาบถัดไป** (`nextItem`) · คำบรรยายสถานะสัปดาห์ (`weekStatusText`) · `renderWeek` · รายชื่อวิชาที่ลงพับใน `<details>` · ไม่มีวิชา = ปุ่มไปลงทะเบียน · การ์ดคาบถัดไปมี **ห้องตัวใหญ่** + `nextStatus` ("อีก 25 นาที" / "กำลังเรียน · เหลือ …") · รับ `{highlight}` จากลิงก์แจ้งเตือน · หน้าสอบ/ชดเชยว่างบอกเหตุผล (`table(..., emptyMsg)`) |
| `studentEnroll` | `GET /courses` + `GET /schedule/student/:id` · ค้นหา/กรองวัน/ซ่อนที่ลงแล้ว (กรองในเครื่อง) · วิชาที่เวลาประจำชนกับที่ลงไว้ = ป้าย "ชนกับ X" + ปุ่มกดไม่ได้ · ปุ่ม → `confirmDialog` (ลงแล้วถอนเองไม่ได้) → `POST /enroll` แล้ววาดรายการใหม่ (ตัวกรองไม่หาย โฟกัสที่ป้าย "ลงทะเบียนแล้ว") |
| `studentExams` / `studentMakeups` | `GET /exams/student/:id` (สอบที่ผ่านแล้วมีป้าย "ผ่านแล้ว") / `GET /makeup-classes/student/:id` |
| `teacherCourses` (teacher.js) | `GET /courses/teacher/:me` (มี `student_count`, `teacher_count`) · การ์ดวิชา (จุดสีวิชา = สีในตาราง) ปุ่มหลัก: งดเรียน→`showCancelOnce` · สอนชดเชย→`showMoveOnce` · สอบ→`showExams(manage)` · เมนู "เพิ่มเติม" (`moreMenu`): ประวัติการเปลี่ยนแปลง→`showCourseChanges` · ตารางนักศึกษา→`showStudentsSchedule` · ผู้สอนร่วม→`showCourseTeachers` · เปลี่ยนห้องประจำ→`showChangeRoom` · สร้างวิชา→`showCreateCourse` · โหลด `/teacher/schedule-changes` ด้วย → แผง **"วันนี้คุณสอน"** (`todayPanel`: คาบวันนี้ + ปุ่มงด/ชดเชย + **"งดทุกคาบที่เหลือวันนี้"** `cancelAllToday` = `promptDialog` สรุปรายวิชา/จำนวนนักศึกษา แล้ว `POST cancel-once` ทีละวิชา) · การ์ดมีป้าย **การเปลี่ยนแปลงที่จะถึง** (งด/ชดเชย/สอบ กดแล้วเปิดประวัติ · มี `aria-label`) · ปุ่มสร้างวิชาเป็นปุ่มรอง · บันทึกแล้ว `route()` วาดใหม่ |
| `teacherStudents` | `GET /teacher/students` + ค้นหา → `showStudentTimetable` |
| `teacherTimetable(el, week)` | `loadTeacherWeekData` (`/courses/teacher/:me` + `/teacher/schedule-changes`) · `renderWeek(..., {allDays:true, onMove, itemActions, onItemAction})` · **ลากคาบ** → `showMoveOnce(course, prefill, onDone)` แล้ววาดสัปดาห์เดิม · **กด/Enter ที่คาบ** → รายละเอียด + "งดเรียนคาบนี้" / "สอนชดเชยคาบนี้" (คาบที่งดไว้ → `showMoveOnce({convert:true})`) = ทางเลือกของการลากสำหรับคีย์บอร์ด/มือถือ · รับ `{highlight}` · คำอธิบายสีระหว่างลากเป็นสัญลักษณ์ (`.busy-legend`) · วางลงช่องที่ชน → ฟอร์มชดเชยมี `prefill.warn` · คาบวันนี้ที่สอนจบแล้วลาก/งดไม่ได้ |
| `teacherDashboard` | `GET /teacher/dashboard` + ช่วงวันที่ + กราฟ |
| `viewAllCourses` (courses.js) | `GET /courses` (มี `student_count`) · ปุ่มหน้าแถว: นักศึกษา (ทุกคน) · แก้ไข (academic_staff, admin) · เมนู "เพิ่มเติม": ตารางสอบ/ผู้สอน (ทุกคน) · เปลี่ยนห้อง (academic_staff, admin) · ยกเลิกฉุกเฉิน (system_admin, admin) · ลบ (admin → `DELETE /admin/courses/:id`) · สร้าง (academic_staff) |
| modal ใน courses.js | `showCreateCourse` (`GET /rooms`, `GET /teachers`, `POST /courses`) · `showChangeRoom` (`/rooms/available`, `PATCH .../room`) · `showEditCourse` (`PUT /courses/:id`) · `showCancelOnce(course, {date, onDone})` (เลือกวันเรียนแบบปุ่ม `classDatePicker` — วันที่งด/ย้ายแล้วกดไม่ได้ · กล่อง `notifySummary` บอกจำนวนผู้รับ + ตัวอย่างข้อความ · `POST cancel-once` → toast มีปุ่ม "เลิกงด") · `showCourseChanges` (`GET /teacher/schedule-changes` · งดไว้: "สอนชดเชยคาบนี้" (`convert`) / "เลิกงด" `DELETE cancel-once/:id` · ชดเชย: `DELETE makeup/:id`) · `showMoveOnce(course, prefill, onDone)` (วันเดิมแบบปุ่ม หรือคงที่เมื่อ `convert` · **ห้องโหลดจาก `GET /rooms/available?date&start&end` ทุกครั้งที่เปลี่ยนวัน/เวลา** เสนอ "ใช้ห้องเดิม" เฉพาะเมื่อห้องเดิมว่าง · `POST move-once` (+ `convert_cancel`) · กล่อง `.move-summary` เมื่อมาจากการลาก · มีวันเดิมแล้ว = บรรทัด `.orig-line` "งดคาบวันที่ X [เปลี่ยน]" · **แถบช่วงว่างเป็นตัวเลือกเวลาหลัก** ช่องเวลาเริ่ม-จบพับอยู่ใน `<details class="time-manual">` "กำหนดเวลาเอง" · ห้องประจำไม่ว่าง = ตัวเลือกห้องขึ้น "-- เลือกห้องใหม่ --" + ข้อความสีเตือน · ปุ่ม "นัดสอนชดเชยและแจ้งเตือน") · `showCourseTeachers` (`GET/POST/DELETE .../teachers`) · `showEmergencyCancel` (`POST /staff/.../emergency-cancel`) · **แถบช่วงว่าง** `bindDayAvailability` (ฟอร์มชดเชย) · ยืนยันยกเลิกคาบชดเชยบอกวันที่ + จำนวนผู้รับ (danger) · `nextClassDate` ข้ามวันนี้ถ้าสอนจบแล้ว |
| common.js | `viewNotifications` (`GET /notifications/me` แบ่ง "ใหม่"/"ก่อนหน้า" ตาม `read_at` · ไอคอน/สีตาม `kind` · หัวรายการ = ประเภท · **วันที่มีผล** (`ref_date`, "วันนี้/พรุ่งนี้") · วิชา — เวลาที่ส่งอยู่ท้าย "ส่งเมื่อ…" · ลิงก์ "ดูในตาราง" ไป `#schedule|#timetable?week=ref_date` · แล้ว `POST /notifications/read` + ล้างตัวเลข) · `showStudentTimetable` · `showStudentsSchedule` (`GET .../students-schedule`) · `showExams` (`GET exams`, `GET /rooms`, `POST exams`, `DELETE exams/:id` + `promptDialog` เหตุผล) · `showChangePassword` (`PATCH /me/password`) · `showExams(course, {manage, onChange})`: แถบช่วงว่าง + ตัวอย่างข้อความ + ยืนยันยกเลิกสอบบอกวันที่/จำนวนผู้รับ · `showConflictStudents`: เริ่มที่ **"ภาพรวมทุกคน"** (อาจารย์ + มี `slot.date/course_id`: แถบช่วงว่างของวันนั้น + ช่วงที่ทุกคนว่าง) แล้วเลือกดูทีละคน ตารางมีกรอบเส้นประของช่วงที่ต้องการ (`ghost`) · เปิดจากฟอร์มที่มีเวลา + วันเดียวกัน (`showConflictStudents(data, form)`) = ช่วงว่างเป็นปุ่ม กดแล้วกรอกเวลาในฟอร์มและปิดหน้าต่าง |
| rooms.js | `viewAvailableRooms` (`/rooms/available`) · `viewRooms` (`GET /rooms`, `POST/PUT/DELETE /rooms`, ปิด/เปิดใช้งาน — แก้ไข/ปิด-เปิด/ลบ อยู่ใน `moreMenu`) · `showRoomSchedule` (`GET /rooms/:code/schedule`, `POST /room-bookings`, ยกเลิกจอง) · `viewBookings` (`GET /room-bookings`, ยกเลิก) · `viewRoomWeek` (`GET /rooms/weekly`, กดช่องเปิดรายวันได้ถ้า `canOpenRoomDay`) |
| admin.js | `adminUsers` (`GET /admin/users[/pending]`, role select → `PATCH role`, รีเซ็ตรหัส, อนุมัติ (ยังไม่ยืนยันอีเมล = ข้อความ "อนุมัติได้หลังผู้ใช้ยืนยันอีเมล" แทนปุ่มกดไม่ได้), ปฏิเสธ + `promptDialog`, ลบ) · `showCreateUser` (`POST /admin/users`) · `staffCreateTeacher` (`GET /teachers` + ปุ่มสร้าง) · `viewAnnouncement` (`POST /announcements`) · `viewAuditLogs` (`GET /audit-logs` + โหลดเพิ่ม) · `adminDashboard` (`GET /admin/dashboard` + หัวข้อรายงานปัญหา + `setMenuBadge('reports', n)`) |
| reports.js | `viewReportProblem` (`GET /reports/me`, `POST /reports`) · `adminReports` (`GET /reports?status`, chip กรอง) · `manageReport` (`PATCH /reports/:id`) |
| app/auth.js | `POST /login` · `/register` · `/register/verify` (สำเร็จ + บัญชี active = **เข้าสู่ระบบให้ทันที** ด้วยรหัสผ่านในฟอร์ม · อาจารย์รออนุมัติ = กลับหน้าเข้าสู่ระบบพร้อมข้อความ) · `/register/resend` (นับถอยหลัง 60 วิ) · `/auth/logout` (keepalive) · แท็บเข้าสู่ระบบ/สมัคร มี `role=tab` + `aria-selected` + ลูกศรซ้ายขวา · ปุ่มแสดง/ซ่อนรหัสผ่าน (`.pw-toggle`) · กล่อง **"จดจำเครื่องนี้"** (`remember`, มีผลเฉพาะนักศึกษา) · กรอกอีเมลล่าสุดให้ (`lastEmail`/`saveLastEmail` ใน `core/session.js`) แล้วโฟกัสช่องรหัสผ่าน · ข้อความ "ลืมรหัสผ่าน? ติดต่อเจ้าหน้าที่วิชาการของคณะ…" ใต้ฟอร์มเข้าสู่ระบบ · ออกจากระบบถามยืนยันก่อน |

### 9.4 ตัวช่วย UI (`core/ui.js`) — ใช้ของที่มี อย่าเขียนใหม่

- **ข้อมูลจากผู้ใช้/DB ลง HTML ต้อง `esc()` ทุกครั้ง** · ห้าม `onclick=`/สคริปต์ inline (CSP) → ใช้ `el.onclick = e => { const btn = e.target.closest('[data-act]') ... }`
- `bindForm(form, async data => {...})`: กันกดซ้ำ + spinner ในปุ่ม + `aria-busy` · **throw ใน handler = กล่อง `.form-error` เหนือแถวปุ่ม** (ฟอร์ม `.toolbar` ใช้ toast) · `data` = `Object.fromEntries(FormData)` (ค่าข้อความทั้งหมด — ใช้ `clean()` ตัด '' และแปลงตัวเลขเอง)
- `await confirmDialog(msg, {title, confirmText, danger})` → true/false · `await promptDialog(label, {title, message, placeholder, required, confirmText, danger})` → ข้อความหรือ `null` · `await choiceDialog(title, html, [{value, label, primary}])` → value หรือ `null` — **ห้ามใช้ `confirm()`/`prompt()`** · ซ้อนบน modal ได้ · ปุ่มปิดใช้คำว่า **"ปิด"** (ไม่ใช่ "ยกเลิก" — ชนกับปุ่มอย่าง "ยกเลิกสอบ")
- `openModal(title, html, {wide})` คืน `#modal-body` · `closeModal()` (ปิดทันที ใช้หลังบันทึก) · ผู้ใช้ปิดเอง (ปุ่ม `data-close` / กากบาท / พื้นหลัง / Esc) **ถ้ากรอกค้างไว้จะถามก่อน** (`#modal[data-dirty]`)
- `stackDialog(title, html)` → `{ body, close }` หน้าต่างกว้างซ้อนบน `#modal` (ฟอร์มที่กรอกค้างไม่หาย) · `setConflictPeek(fn)` (main.js ลงทะเบียน `showConflictStudents` ของ common.js) → กล่อง error/toast ที่มี `conflicts[].studentId` แสดงปุ่ม **"ดูตารางของนักศึกษาที่ชน"** · `courseRecipients(course)` → counts สำหรับ `notifySummary` · `toast(..., 'warn')` (คำเตือนใกล้ออกจากระบบ) · `#toasts` เป็น `aria-live` ถาวร (error ใช้ `role=alert`) · `timeInput` แบ่ง `<optgroup>` เช้า/บ่าย/เย็น · `table(headers, rows, emptyMsg)` · `#modal` มี `aria-labelledby` · หัวข้อหน้าต่างซ้อน/ยืนยันใช้ id ไม่ซ้ำ (`uid()`) · `openModal` วาดใหม่ขณะเปิดอยู่แล้วโฟกัสหลุด → โฟกัส `#modal-title` · `pageHead` ไม่มีกล่องไอคอนแล้ว
- `toast(html, 'ok'|'err', {action: {label, onClick}, duration})` (role status/alert · สำเร็จ 6 วิ / มีปุ่ม 12 วิ / error 8 วิ / `duration: 0` = อยู่จนปิด · ชี้/โฟกัสค้าง = ไม่หาย · คืน element) · `showError(err)` · `errorHtml(err)` (`teacherConflicts` เป็นรายการ · `conflicts` **จัดกลุ่มตามวิชาที่ชน** ด้วย `conflictGroups` กดดูรายชื่อ · `inUse`)
- `pageHead(title, sub, actionsHtml)` (h1 มี `tabindex=-1` ให้ router โฟกัส) · `table(headers, rows)` (rows = array ของ cells หรือ `{cells, cls}`; จอเล็กกลายเป็นการ์ดด้วย `data-label`) · `field(label, inputHtml, hint)` · `empty(msg, actionHtml?)` · `errorState(msg)` · `LOADING` · `submitRow(label)` · `moreMenu(items)` (ปุ่ม "เพิ่มเติม" `<details>` — ปุ่มข้างในมี `data-act/data-id`) · `notifySummary(counts, preview)` + `recipientsText(counts)` (จำนวนผู้รับก่อน/หลังกด) · `timeInput` · `daySelect` · `dateInput` (มี `<small class="date-echo">` วันที่แบบไทย พ.ศ. + ชื่อวัน ใต้ช่อง — ช่องของเบราว์เซอร์แสดง ค.ศ.; ตั้งค่าด้วยโค้ดแล้วเรียก `syncDateEcho`) · `upcomingDateInput` · `roomSelect(rooms)` · `roomOptions(rooms)` · `THAI_NAME_INPUT`
- หลังบันทึกต้องวาดใหม่ → `route()` จาก `core/nav.js` (**ห้าม import router** = import วนกัน)

### 9.5 ตารางรายสัปดาห์ (`components/timetable.js`)

- item: `{ day, start, end, title, sub, state?: 'cancelled'|'makeup'|'exam', badge?, note?, drag?, course?, date, color, cancel? }`
- `weekItems(data, weekStart, {mark, dragCourses})` รวมคาบปกติ (+ป้ายงด/ย้ายไป) + ชดเชย + สอบของสัปดาห์ · `drag` = คาบปกติที่ไม่ถูกงดและวันที่ ≥ วันนี้ · `color` จาก `courseColors(data.courses)` (เรียงตามรหัสวิชา — 8 วิชาแรกสีไม่ซ้ำ วิชาเดิมสีเดิมทุกหน้า)
- `weekCounts` / `weekStatusText(data)` ("สัปดาห์นี้: งดเรียน 1 · สอบ 1") · `nextItem(data)` คาบถัดไปที่ยังไม่จบและไม่ถูกงด (สัปดาห์นี้/หน้า) · `itemDetailHtml(item)`
- `timetable(items, {weekStart, allDays})` วาด **grid** (`.tt-wrap > .tt`, วัน = แถว `.tt-day` + `.tt-track[data-day][data-date]`, เวลา = คอลัมน์ ช่วง ≥ 08–17, คาบทับกันแยก lane) **และ agenda** (`.tt-agenda > .tta-day > .tta-item`) — CSS แสดง agenda แทน grid ที่จอ ≤ 576px
- สี: class `c0`–`c7` (8 สี — `COURSE_COLORS` ใน `core/format.js`) จาก `item.color` (ไม่มีใช้ `colorOf(title)`) · สถานะ: `.cancelled` `.makeup` `.exam` · **ชุดสีวิชาไม่มีคราม/อำพัน/แดง** (เก็บไว้ให้สถานะ ชดเชย/สอบ/งด) · ป้ายสถานะมีไอคอน (`STATE_ICON`) · คาบชดเชยพื้นครามทั้งก้อน
- ระหว่างลาก: `opts.busyFor(item, weekStart)` (ตารางสอนอาจารย์ = `GET /courses/:id/busy?week=` จำไว้ต่อวิชาต่อสัปดาห์) → `.tt-busy.teacher` (ผู้สอนไม่ว่าง เข้ม) / `.tt-busy.student` (นักศึกษาบางคนไม่ว่าง จาง) และป้ายตอนลากบอก "ชนกับนักศึกษา 12 คน (Bio)" เป็นสีแดง — วางได้ตามเดิม (ฟอร์ม + server เช็คจริง)
- ทุกคาบโฟกัสได้ (`tabindex=0 role=button aria-label`) — grid ใช้ `data-i`, agenda ใช้ `data-k` · กด/Enter → `choiceDialog` รายละเอียด + `opts.itemActions(item)` → `opts.onItemAction(item, value, weekStart)` · หลังลากจริงไม่เปิดรายละเอียด (`data-dragged`)
- agenda สัปดาห์นี้: วันที่ผ่านแล้วพับใน `<details class="tta-past">` ท้ายรายการ (วันนี้อยู่บนสุด)
- ลาก (`enableDrag`): Pointer Events ฟังที่ `window` · ขยับ < 6px ไม่นับ · `dropTime()` ปัด 15 นาที ในช่วง 06:00–22:00 ความยาวเท่าเดิม · ปล่อย → `opts.onMove(item, {date,start,end}, weekStart)` · agenda ลากไม่ได้ (มือถือแนะนำปุ่ม "สอนชดเชย")
- `renderWeek(container, data, {mark, startWeek, allDays, emptyHtml, onMove, itemActions, onItemAction})` = ปุ่มเลื่อนสัปดาห์ (หลังวาดใหม่คืนโฟกัสให้ปุ่มเดิม · ประกาศ "สัปดาห์ X ถึง Y" ผ่าน `.week-live` ที่อยู่ถาวรนอกส่วนที่วาดใหม่) + `weekChanges(..., {hideEmpty:true})` (แทน banner วันนี้เดิม) + ตาราง · `startWeek` เป็นวันใดก็ได้ในสัปดาห์ · `highlight` (วันที่ — คาบวันนั้นมี `data-flash` + เลื่อนให้เห็น) · `ghost` ({date|day, start, end} กรอบเส้นประ) · ป้ายตอนลากบอก "กำลังตรวจตาราง…" / "ตรวจช่องว่างไม่ได้" แทนการบอกว่าว่าง และไม่ล้นจอ · `onMove(item, target, weekStart, clash)` · `weekChanges` หัวข้อตามสัปดาห์ที่ดู ไม่มีวิชา = ไม่แสดง · item มี `room`, `teacher`, `replaces` (หน้ารายละเอียดแยกช่อง)

### 9.6 CSS (`public/css/style.css`)

- **ใช้ตัวแปรสีเสมอ** ที่ `:root` (สว่าง) และ `[data-bs-theme='dark']` (มืด): `--bg --surface --surface-2 --border --text --muted(#5f6580) --label --primary --danger(-soft) --warn(-soft,-text,-border) --ok(-soft) --badge-muted --stripe-1/2 --tt-badge-bg --shadow ...` · ห้ามสีตายตัวที่ไม่รองรับธีมมืด (ยกเว้น `.c0–.c7` ที่มีชุดมืดแยก · เส้นสีวิชา ≥ 3:1 กับพื้น)
- จุดตัด: ≤ 991.98px · **≤ 820px** (เมนูเป็นแถบเลื่อน, ตารางเป็นการ์ด) · 577–820px (การ์ด 2 คอลัมน์) · **≤ 576px** (แถบเมนูล่าง `#tabbar` แทนแถบเลื่อน, agenda แทน grid, modal เกือบเต็มจอ, toast เต็มกว้างเหนือแถบล่าง, `.wide-only` ซ่อน / `.narrow-only` แสดง)
- ตัวแปรเพิ่ม: `--on-danger` / `--on-warn` (ตัวอักษรบนพื้นแดง/อำพัน — ธีมมืดเป็นสีเข้ม) · `--unread-bg` · `--tabbar-h` · ห้าม `text-transform: uppercase`/`letter-spacing` กับข้อความไทย · ห้ามแถบสีหนาด้านซ้ายบนการ์ด/toast (แถบซ้ายของคาบในตารางเป็นรหัสสีวิชา ใช้ได้) · **กรอบโฟกัสกลาง** `:focus-visible` (outline สีคราม) สำหรับ `.btn` ลิงก์ chip แท็บ ฯลฯ — Bootstrap เดิมไม่มีกรอบบน `.btn-soft` · ธีมมืด `--btn-primary-hover: #5458e0` (ขาว 5.46:1) · `--busy-*` · `.day-strip` · `.tt-ghost` · `[data-flash]`
- **ขนาดตัวอักษรใช้ตัวแปรเท่านั้น:** `--fs-xs` 0.8125rem (เล็กสุดสำหรับภาษาไทย) · `--fs-sm` 0.875 · `--fs-base` 0.95 (= `--bs-body-font-size`) · `--fs-md` 1.05 · `--fs-lg` 1.25 · `--fs-xl` 1.5 — ห้ามใส่ `font-size` เป็นตัวเลขตรง ๆ
- `@media (pointer: coarse)` ปุ่ม/เมนู/chip สูง ≥ 44px · `@media (prefers-reduced-motion: reduce)` ปิดแอนิเมชัน
- ตัวอักษรเล็กสุด **0.8125rem** (`--fs-xs`) · คลาสที่ใช้บ่อย: `.panel` `.cards/.card` `.badge(.ok/.warn/.danger/.muted)` `.chip(s)` `.toolbar` `.form-grid` `.form-actions` `.form-error` `.form-warn` `.confirm-dialog` `.hint` `.meta` `.empty` `.week-nav` `.week-changes` `.room-week/.rw-*` `.btn-soft` `.more-menu` `.notify-summary` `.date-echo`

---

## 10. การทดสอบ

> 💡 **อธิบายง่าย ๆ:** `npm test` สร้างฐานข้อมูลจำลองว่าง ๆ ในเครื่อง เปิด server ทดสอบ แล้วลองใช้ระบบแทนคน 1,108 แบบ (สมัคร งดเรียน ลงวิชาที่ชน เดารหัสผ่าน ฯลฯ) แล้วเช็คว่าผลถูก — ไม่แตะฐานข้อมูลจริง ต้องผ่านทั้งหมดก่อนส่งโค้ดทุกครั้ง

- `npm test` → `tests/run.js`: เปิด PostgreSQL ชั่วคราว (`tests/.pgdata`, พอร์ต **54330**) → **ทุกชุด: ล้าง DB → `create-admin.js "ผู้ดูแล ทดสอบ" admin@t.com admin123` → เปิด server พอร์ต **3999** (log ที่ `tests/.logs/server.log`) → รัน → ปิด** · ไม่ส่งอีเมลจริง (OTP อ่านจาก log `[OTP-DEV]`)
- ห้ามมีโปรแกรมอื่นใช้พอร์ต 3999 / 54330 ขณะรัน
- เขียนทดสอบ: `const { call, check, expect, done } = require('./helpers').suite();` · `expect('ข้อความ', await call('POST', '/path', token, body), 200)` คืน data · `check('ข้อความ', เงื่อนไข, รายละเอียดตอนพัง)` · จบด้วย `done()`
- **ชื่อผู้ใช้ในทดสอบต้องเป็นภาษาไทยมีนามสกุล** (เช่น `'อาจารย์หนึ่ง ทดสอบ'`) · รหัสผ่าน ≥ 8 (`pass1234`) · สร้างผู้ใช้ด้วย `POST /admin/users` (สมัครจำกัด 5 ครั้ง/ชม./ชุด) · สมัครแบบยืนยันแล้วใช้ `registerVerified(call, body)`
- วันที่ในทดสอบใช้ "สัปดาห์หน้า" (ระบบไม่รับวันที่ผ่านแล้ว) ดู `tests/room-week.test.js`
- อาจารย์คนเดียวสอนหลายวิชาในชุดทดสอบ → การจัดสอบ/ชดเชยอาจ 409 เพราะอาจารย์ชนเอง — ใช้อาจารย์คนละคนถ้าไม่ได้ตั้งใจทดสอบเรื่องนั้น
- โมดูลหน้าเว็บ: `const app = await importFrontend('components/timetable.js')` (`tests/frontend.js` ตั้ง DOM ปลอม)
- บัคใหม่ที่แก้ต้องมีทดสอบที่จับได้

| ชุด | ครอบคลุม |
|---|---|
| `auth-session` | logout แล้ว token ใช้ไม่ได้, session, audit logout |
| `bugfixes` | B1–B8 (ซ้ำพร้อมกัน, ลงทะเบียนชนสอบ/ชดเชย, อีเมลตัวพิมพ์, role อาจารย์, ลบสอบที่ผ่าน, transaction, validate, cleanup รวม `otp_sends`) + **ชื่อไทย** |
| `course-edit-login-expiry` | `PUT /courses` + หมดอายุล็อกอิน |
| `course-room` | เปลี่ยนห้องประจำ + `GET /rooms` แนบวิชา |
| `dated-clash` | ย้ายไปช่องที่ว่างเพราะคาบเดิมถูกงด/ย้าย (findDatedClash) |
| `features` | audit log, สอนร่วม, break-glass, OTP, dashboard อาจารย์/ผู้ดูแล |
| `rate-limit` | ตัวจำกัดทั้งหมด |
| `coteacher-notify` | ผู้สอนคนอื่นได้แจ้งเมื่อมีการงด/ชดเชย/สอบ/undo/เปลี่ยนห้อง (คนกดไม่ได้) · สร้างวิชาให้อาจารย์ pending ไม่ได้ |
| `register-retry` | สมัครซ้ำหลังไม่ยืนยัน: อีเมลเดิม/อีเมลใหม่+เบอร์เดิม (เบอร์ย้ายตอนยืนยัน ไม่ใช่ตอนสมัคร)/เบอร์ของบัญชียืนยันแล้ว/แอดมินสร้างด้วยเบอร์ค้าง (ใช้ /register ครบ 5 ครั้งพอดี) |
| `security-fixes` | ผลตรวจ security-agent 13 ต.ค. 2569: M1 race สมัครทับ vs ยืนยัน (ถือล็อกแถวใน Postgres ให้คำขอไปรอ = กำหนดจังหวะได้ + Promise.all หลายจังหวะ) · L1 ตัวนับ OTP atomic · M2 ตัวจำกัดอีเมล/โดเมน · L2 เบอร์ + `pending_phone` · L3 `isEmail` · L5 log ปิดบัง · L6 `resolveDatabaseSsl` · JWT HS256 · system_admin รีเซ็ต system_admin ไม่ได้ · **รอบตรวจซ้ำ N1–N4:** N1/N2 โควตาส่งอีเมลใน `otp_sends` (ส่ง POST ผ่าน socket ดิบแล้ว `destroy()` ก่อนได้คำตอบ ต้องยังนับ · ยิงพร้อมกันโดยถือ `db.lock('otp-send')` ไว้ให้คำขอกองรอแล้วปล่อย · คำขอที่ไม่ส่งจริงไม่กินโควตา · 429 ไม่แก้บัญชี · เพดาน 60/ชม. 200/วัน ใส่ประวัติลงตารางตรง ๆ ไม่ sleep) · N3 เบอร์เดียวกันตั้งพร้อมกัน (จำลองอีกคำขอที่ล็อก `phone:` แล้วยังไม่ COMMIT) · N4 `errorHandler` ไม่ log detail/parameters/query string (ปลอม IP ด้วย `X-Forwarded-For` ได้เพราะ `run.js` ตั้ง `TRUST_PROXY=1`) |
| `signup-hardening` | รอบตรวจซ้ำหลัง N1–N4: `emailQuotaKey` (unit + alias `+tag`/จุด gmail/googlemail ได้ 429 ผ่าน API, จุดของโดเมนอื่นไม่รวม, อีเมลที่เก็บไม่เปลี่ยน) · แอดมินสร้างทับใบสมัครค้าง (OTP เดิมใช้ไม่ได้, ล็อกอินด้วยรหัสแอดมิน, สมัครทับตามหลังไม่ได้, แข่งกับ verify หลายจังหวะ) · สมัคร/แอดมินสร้างอีเมลใหม่เดียวกันพร้อมกันไม่ 500 · `reserveOtpSend` ลบ `otp_sends` เก่ากว่า 1 วัน + เพดาน 200/วัน · `startCleanup` มี interval รายชั่วโมง |
| `signup-races` | รอบตรวจซ้ำหลัง S4 (L1, L2) · ทุกจังหวะกำหนดเองโดยถือ transaction ค้างใน Postgres (`raceWithTx`) ให้คำขอ/ตัวล้างไปรอล็อกแล้วค่อย COMMIT · **L1** `POST /admin/users`: INSERT ชนอีเมลที่กำลังสมัครพร้อมกัน → 409 + เบอร์ของบัญชีเดิมไม่หาย (ROLLBACK) · อีเมลนั้นยืนยันแล้ว → 400 อีเมลถูกใช้ · ผู้ถือเบอร์ยืนยันพอดี → 400 เบอร์ถูกใช้ (เดิม 409 ผิดเรื่อง) · เจ้าของใบสมัครยืนยันพอดีตอนแทนที่ → 400 + เบอร์บัญชีอื่นไม่หาย · แทนที่ใบสมัคร + ผู้ถือเบอร์ยืนยันพอดี → 400 ไม่ใช่ 500 · ไม่มี race: ปล่อยเบอร์/แทนที่ใบสมัคร/เบอร์ของบัญชียืนยันแล้ว ทำงานเหมือนเดิม · **L2** `runCleanup`: บัญชีค้างจริงถูกลบพร้อมข้อมูลผูก · แอดมินสร้างทับ / สมัครทับ (รหัสใหม่) / กำลังบันทึกรหัสใหม่ (แก้แถว OTP) / ผู้สมัครยืนยันพอดี ระหว่างตัวล้างคัดกับลบ → บัญชีนั้นไม่ถูกลบ ส่วนบัญชีค้างจริงในรอบเดียวกันยังถูกลบ · `purgeOtpSends` ต่อคิวที่ล็อก `otp-send` |
| `regressions` | บัคเก่าที่เคยแก้: undo งด/ชดเชย, จองห้อง, รีเซ็ตรหัสผ่าน, สิทธิ์ system_admin, ประกาศตาม role |
| `reports` | รายงานปัญหาครบวงจร |
| `room-week` | `/rooms/weekly` |
| `rooms` | ห้อง, ห้องว่าง, จอง, ห้องชน |
| `ux-flows` | ผลรีวิว UX 15 ต.ค. 2569: ข้อความ error/แจ้งเตือนไม่มี `YYYY-MM-DD`/ชื่อวันอังกฤษ · `student_count`/`teacher_count` · งด/สอบ/ชดเชยตอบ `notified` + `cancelId` · `convert_cancel` (สำเร็จ, ไม่ได้งด 400, ฉุกเฉิน 403, ซ้ำ 400, แจ้งครั้งเดียว, เหตุผลเดิม) · `unread-count`/`read` (เฉพาะของตัวเอง, ไม่ลง audit) · `kind`/`ref_date` · ผู้สอนไม่ว่าง 2 คน = `teacherConflicts` 2 · นักศึกษาชนมี `conflictCourseId` · `slot` + `studentId` ใน 409 · `GET /courses/:id/busy` (ผู้สอน 2 คนไม่ว่าง, นักศึกษา 2 คน, ไม่นับคาบตัวเอง, ไม่มีชื่อ, 400/403) · `/rooms/available` `exclude_course_id` · หน้าเว็บ: `conflictGroups`, `errorHtml` escape + ปุ่มดูตารางนักศึกษาที่ชน, `recipientsText`, `today()` เวลาไทย, `courseColors` 8 สี, `busyClash`, `nextItem`, `weekStatusText`, คาบโฟกัสได้ · **รอบ 2 (16 ต.ค.):** ข้อความขึ้นต้นด้วยสิ่งที่เกิด · คาบวันนี้ที่สอนจบแล้วงด/ย้ายไม่ได้ (ข้ามถ้ารันก่อน 00:20) · `slot.course_id` · `freeSlots` · `dayStripHtml` · `nextStatus` · `initial()` · `timeInput` optgroup · ghost/highlight/ไอคอนป้าย · `weekChanges` หัวข้อ |
| `security` | headers, ข้อความล็อกอิน, รหัสผ่าน, TZ, TRUST_PROXY, สิทธิ์แอดมิน |
| `teacher-view` | อาจารย์ดูได้เฉพาะนักศึกษาในวิชาที่สอน (`canViewStudent`, `/teacher/students`) |
| `email` | ส่งอีเมลผ่าน Gmail API ด้วย fetch ปลอม: MIME ไทย, ใช้ token ซ้ำ, 401 ลองใหม่, invalid_grant, timeout |
| `weekly-timetable` | endpoint วันงด + `weekItems/timetable/agenda/dropTime` (frontend) |
| `remember-me` | รอบ 4 (16 ต.ค. 2569): จดจำเครื่องนี้ — นักศึกษา token/session 30 วัน, ไม่ส่ง/ส่งเป็นข้อความ = ไม่จำ, อาจารย์ส่งมาไม่มีผล, ต่ออายุคง `remember`, เกิน 30 วัน `SESSION_MAX`, เปลี่ยน role แล้ว token จดจำ 401 (token ธรรมดาใช้ต่อได้) · หน้าเว็บ: `api()` เน็ตหลุด `NETWORK` / 502 ไม่ใช่ JSON / ข้อความจาก server · `weekChanges` hideEmpty + แถววันนี้ · `dateInput` พ.ศ. · `moreMenu` danger · `lastEmail` |

---

## 11. การตั้งค่า `.env` (ห้าม commit · ห้ามพิมพ์ค่าออกมา — เช็คได้แค่ความยาว)

> 💡 **อธิบายง่าย ๆ:** `.env` คือไฟล์เก็บค่าลับและค่าตั้งค่า (รหัสฐานข้อมูล กุญแจเซ็น token รหัสอีเมล) อยู่ในเครื่อง/บน Render เท่านั้น ไม่ขึ้น git · ค่าที่ไม่ใส่จะใช้ค่าเริ่มต้นในตาราง

| ค่า | จำเป็น | ค่าเริ่มต้น / ความหมาย |
|---|---|---|
| `DATABASE_URL` | ✅ | PostgreSQL (Supabase: Session pooler) |
| `JWT_SECRET` | ✅ | สุ่มยาว ๆ |
| `GMAIL_USER`, `GMAIL_APP_PASSWORD` | | ส่งผ่าน SMTP (ในเครื่อง) · ไม่ใส่ = ไม่ส่งอีเมล (สมัครเองบน production ใช้ไม่ได้) |
| `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`, `GMAIL_REFRESH_TOKEN` | บน Render ✅ | ส่งผ่าน Gmail API แทน SMTP (ครบ 3 ค่า = ใช้ API) · token จาก `npm run gmail-auth` |
| `PORT` | | 3000 |
| `NODE_ENV` | | `production` = ไม่พิมพ์ OTP ใน console, seed-demo ต้อง `--force` |
| `JWT_EXPIRES_IN` · `SESSION_MAX_HOURS` | | `1h` · 12 |
| `REMEMBER_DAYS` | | 30 — นักศึกษาที่ติ๊ก "จดจำเครื่องนี้" |
| `TRUST_PROXY` | | 1 (Railway/Render) · เปิดตรงไม่มี proxy = `false` |
| `APP_TIMEZONE` | | `Asia/Bangkok` |
| `DATABASE_SSL` | | อัตโนมัติ · บังคับ `true`/`false` |
| `DATABASE_CA_CERT` | | เนื้อ PEM ของ CA ฐานข้อมูล (รองรับ `\n` แบบข้อความ) · ใส่ = ตรวจใบรับรองจริง (`rejectUnauthorized: true`) · **ไม่ใส่ = แบบเดิม (เข้ารหัสแต่ไม่ตรวจ)** · ขั้นตอน Supabase ใน docs/DEPLOY-RENDER.md ข้อ 10.1 |
| `ALLOWED_EMAIL_DOMAINS` | | เช่น `mail.xxx.ac.th,xxx.ac.th` · ใส่ = `/register` รับเฉพาะอีเมลโดเมนนั้น (ตรงทั้งโดเมน ไม่สนตัวพิมพ์) · **ไม่ใส่ = ทุกโดเมน** · ไม่กระทบ `POST /admin/users` · ข้อ 10.2 ใน docs/DEPLOY-RENDER.md |
| `UNVERIFIED_ACCOUNT_DAYS` · `NOTIFICATION_RETENTION_DAYS` · `AUDIT_RETENTION_DAYS` | | 7 · 365 · 0 (0 = ไม่ลบ) |

---

## 12. กฎที่ห้ามพัง (Invariants)

> 💡 **อธิบายง่าย ๆ:** ข้อห้ามที่ถ้าทำผิดจะเกิดช่องโหว่หรือข้อมูลเพี้ยน เช่น ห้ามเอาข้อความที่ผู้ใช้พิมพ์ไปต่อเป็นคำสั่งฐานข้อมูลตรง ๆ · "วันนี้" ต้องใช้เวลาไทย · ข้อมูลที่แสดงบนหน้าเว็บต้องผ่าน `esc()` กันการฝังโค้ด

1. SQL ใช้ `?` เท่านั้น ห้ามต่อค่าจากผู้ใช้เข้า SQL (ประกอบได้เฉพาะค่าคงที่ในโค้ด เช่น `TEACHES_SQL`, `LIMIT ${limit}` ที่ clamp แล้ว) · ห้าม `?` ตัวจริงในข้อความ SQL
2. endpoint ใหม่: `verifyToken` + `requireRole(...)` + เช็คความเป็นเจ้าของใน handler · id ผู้ทำรายการ = `req.user.id` ห้ามรับจาก body
3. "วันนี้" ฝั่ง server = `localToday()` · เวลาเทียบด้วย `timeToMinutes()`
4. ตั้งรหัสผ่าน → `passwordProblem()` · เปลี่ยน/รีเซ็ตรหัส → ลบ session
5. ชื่อผู้ใช้ใหม่ → `cleanName()` + `isThaiName()` · อีเมล → `normEmail()` (+ `isEmail()` ตอนตั้งใหม่) · เบอร์โทร → `cleanPhone()` + `isPhone()` · ข้อความ → `cleanText()` · `:xxxId` → `idParams()`
6. หน้าเว็บ: `esc()` ทุกข้อมูล · ไม่มี inline script/`onclick=` · ใช้ `confirmDialog/promptDialog` · ใช้ตัวแปรสี CSS
7. ตารางใหม่: schema.sql `IF NOT EXISTS` + `ENABLE ROW LEVEL SECURITY` + พิจารณาเพิ่มใน `DELETE /admin/users/:id`, `DELETE /admin/courses/:id`, `cleanup.js`
8. หลายคำสั่งที่ต้องสำเร็จพร้อมกัน → `db.transaction()` · ค่าห้ามซ้ำ → unique index + `ON CONFLICT DO NOTHING` + เช็ค `changes`
9. route ที่เปลี่ยนข้อมูล → ชื่อไทยใน `ACTIONS`
10. ข้อความผู้ใช้เห็นเป็นภาษาไทย บอกวิธีแก้ถ้าทำได้ · คอมเมนต์ภาษาไทยสั้น ๆ อธิบาย "ทำไม" · หัว route `// ================= ชื่อ =================`
11. ไม่มีรหัสลับในโค้ด/git

---

## 13. อยากแก้ X → ไปที่ไหน

> 💡 **อธิบายง่าย ๆ:** สารบัญลัด: อยากเปลี่ยนเรื่องไหน ให้ดูคอลัมน์ซ้ายแล้วเปิดไฟล์ทางขวา · ท้ายหัวข้อมีขั้นตอนสำเร็จรูปของงานที่ทำบ่อย (เพิ่มคำสั่ง API เพิ่มหน้า เพิ่มคอลัมน์)

| อยากแก้ | ไฟล์ / จุด |
|---|---|
| กฎตารางชนของอาจารย์/นักศึกษา | `src/services/schedule.js` (+ ทดสอบ `npm test -- dated-clash rooms regressions features`) |
| กฎห้องชน / ห้องว่าง / ตารางห้องรายสัปดาห์ | `src/services/rooms.js` · route ใน `src/routes/rooms.js` |
| ลงทะเบียนวิชา (เงื่อนไข, จำกัดจำนวน, ถอนวิชา) | `src/routes/students.js` `POST /enroll` · หน้า `studentEnroll` |
| งด / ชดเชย / สอบ / undo / ฉุกเฉิน | `src/routes/class-changes.js` · modal ใน `public/js/pages/courses.js`, `common.js` (`showExams`) |
| ใครเป็น "ผู้สอน" ของวิชา | `src/services/teachers.js` (`TEACHES_SQL`, `teachableCourse`, `canManageTeachers`) |
| ใครดูข้อมูลนักศึกษาคนไหนได้ | `src/services/students.js` `canViewStudent` |
| ข้อความแจ้งเตือน (เนื้อหา) | ในแต่ละ route ตรงที่เรียก `notifyStudents(...)` · หัวเรื่องอีเมลใน `services/notify.js` `queueEmails` |
| ช่องทางแจ้งเตือน (SMS จริง, LINE, SMTP คณะ) | `src/services/notify.js` (`sendSMS`, `transporter`) + `src/config.js` + `.env.example` |
| สมัคร / OTP / ล็อกอิน / session | `src/routes/auth.js` · `src/services/otp.js` · `src/services/tokens.js` · `src/middleware/auth.js` · หน้า `public/js/app/auth.js`, `index.html` |
| หมดเวลาใช้งาน / ต่ออายุ token ฝั่งเว็บ | `public/js/core/session.js` (ค่าเวลา) · `public/js/app/session-watch.js` |
| กติการหัสผ่าน | `src/utils/password.js` |
| กติกาชื่อ (ภาษาไทย/นามสกุล) | `src/middleware/validate.js` (`isThaiName`, `THAI_NAME_ERROR`) + `pattern` ใน `public/index.html` + `THAI_NAME_INPUT` ใน `public/js/core/ui.js` |
| รูปแบบอีเมล / เบอร์โทรที่รับ | `src/middleware/validate.js` (`isEmail`, `cleanPhone`, `isPhone`) — ใช้ตอนตั้งใหม่เท่านั้น ไม่ใช้ตอนล็อกอิน |
| จำกัดโดเมนอีเมลที่สมัครเองได้ / จำกัดการส่งอีเมลรหัสยืนยัน | `ALLOWED_EMAIL_DOMAINS` (`src/config.js` `parseEmailDomains` + `isAllowedEmailDomain` ใน `/register`) · เพดานส่งอีเมล: `OTP_SEND_LIMITS` + `reserveOtpSend` ใน `src/services/otp.js` (ข้อความ 429: `quotaExceeded` ใน `src/routes/auth.js`) |
| ป้องกันคำขอพร้อมกันตั้งค่าที่ห้ามซ้ำ (เช่น เบอร์โทร) ชนกัน | `db.lock(key)` ใน `src/db/index.js` — ล็อกก่อนแตะแถวผู้ใช้ แล้วเช็คใหม่ใต้ล็อก (ตัวอย่าง `/register` ใน `src/routes/auth.js`) |
| log ของ error 500 (อะไรพิมพ์ได้/ห้ามพิมพ์) | `src/middleware/error-handler.js` + `errorLogLine` ใน `src/utils/privacy.js` |
| ตรวจใบรับรองฐานข้อมูล (SSL) | `src/db/ssl.js` + `DATABASE_CA_CERT` |
| ความยาวสูงสุดของช่อง | `LIMITS` ใน `src/middleware/validate.js` |
| จำกัดความถี่ | `src/middleware/rate-limit.js` แล้วใส่ใน route |
| ชื่อการกระทำใน audit log | `ACTIONS` ใน `src/middleware/audit.js` · คำอธิบายรายละเอียดหน้าเว็บ `AUDIT_KEY_TH`/`auditSummary` ใน `pages/admin.js` |
| สิทธิ์ของ role กับ endpoint | `requireRole(...)` ในไฟล์ route นั้น + เงื่อนไขใน handler + ปุ่มในหน้าเว็บ (`viewAllCourses`, `canManageRooms`, `canOpenRoomDay` ฯลฯ) |
| เมนูของ role | `MENUS` ใน `public/js/app/router.js` + `MENU_ICONS` ใน `core/nav.js` |
| ชื่อ role/วัน/สถานะภาษาไทย | `public/js/core/constants.js` |
| ผู้ใช้ / อนุมัติ / ลบ / role / รีเซ็ตรหัส | `src/routes/admin.js` · `public/js/pages/admin.js` `adminUsers` |
| ลบผู้ใช้/วิชาแล้วข้อมูลค้าง | transaction ใน `DELETE /admin/users/:userId` และ `DELETE /admin/courses/:courseId` (`src/routes/admin.js`) |
| Dashboard / สถิติ | `src/routes/dashboard.js` + `src/services/stats.js` · หน้า `teacherDashboard`, `adminDashboard` · กราฟ `components/charts.js` |
| รายงานปัญหา | `src/routes/reports.js` · `public/js/pages/reports.js` · หัวข้อในหน้าแรกผู้ดูแล `reportsSection` ใน `pages/admin.js` |
| ตารางรายสัปดาห์ / มุมมองมือถือ / ลากคาบ | `public/js/components/timetable.js` · CSS `.tt*`, `.tta*` |
| หน้าตา สี ธีมมืด จอเล็ก | `public/css/style.css` (ตัวแปร `:root` / `[data-bs-theme='dark']`, media queries ท้ายไฟล์) |
| หน้าต่างยืนยัน / toast / ฟอร์ม / error ในฟอร์ม | `public/js/core/ui.js` |
| security headers / CSP (เช่น จะโหลดของจากโดเมนอื่น) | `src/middleware/security-headers.js` |
| โครงสร้างฐานข้อมูล | `src/db/schema.sql` (ท้ายไฟล์สำหรับ ALTER) |
| ค่าตั้งค่าใหม่ | `src/config.js` + `.env.example` + README/เอกสารนี้หัวข้อ 11 |
| ล้างข้อมูลเก่า | `src/services/cleanup.js` |
| ข้อมูลตัวอย่าง / ห้องเริ่มต้น | `scripts/seed-demo.js` · `scripts/seed-rooms.js` |

### 13.1 สูตรงานที่ทำบ่อย

**เพิ่ม endpoint**
1. ใส่ใน `src/routes/<เรื่อง>.js` ด้วย path เต็ม (ไฟล์ใหม่ → เพิ่มใน `routes` ของ `src/app.js`, เรียก `idParams(router, ...)`)
2. `verifyToken, requireRole(...)` + เช็คความเป็นเจ้าของ + ตรวจข้อมูล (`checkUpcomingDate`, `isValidTimeRange`, `cleanText` ...) + เช็คชนถ้าเกี่ยวกับเวลา/ห้อง
3. เปลี่ยนข้อมูล → ชื่อไทยใน `ACTIONS` (key ต้องตรง `METHOD /path/:param` ที่ประกาศ)
4. เสี่ยงโดนยิงรัว → limiter ใน `rate-limit.js`
5. แจ้งเตือน → `notifyStudents(users, courseId, message)`
6. ทดสอบใน `tests/<เรื่อง>.test.js` (run.js หาไฟล์ `*.test.js` เอง) · อัปเดตเอกสารนี้หัวข้อ 7

**เพิ่มหน้า/เมนู**
1. `export async function viewXxx(el)` ใน `public/js/pages/<กลุ่ม>.js` วาดด้วย `pageHead/table/field` · ผูก event ด้วย `el.onclick` + `data-act`
2. เพิ่มใน `MENUS` (ต่อ role) + `MENU_ICONS`
3. ฟอร์มใช้ `bindForm` · ยืนยันใช้ `confirmDialog` · วาดใหม่ใช้ `route()`
4. ตรวจธีมมืด + จอ ≤ 820px และ ≤ 576px

**เพิ่มคอลัมน์/ตาราง** → หัวข้อ 6.3 · อย่าลืม RLS + ลบตามผู้ใช้/วิชา

**เพิ่ม role ใหม่** (แตะหลายที่): CHECK ใน `schema.sql` (ต้อง ALTER constraint) · `validRoles` 3 จุดใน `src/routes/admin.js` (role, สร้างบัญชี, ประกาศ) · ทุก `requireRole(...)` ที่ควรได้ · `canViewStudent` (`services/students.js`) · `canManageTeachers` (`services/teachers.js`) · `ROLE_TH` (`constants.js`) · `MENUS` (`router.js`) · เงื่อนไขปุ่มใน `pages/courses.js`, `pages/rooms.js`, `pages/admin.js` · `scripts/seed-demo.js`

---

## 14. ปัญหาที่รู้แล้ว / ข้อจำกัด / พฤติกรรมที่อาจทำให้แปลกใจ

> 💡 **อธิบายง่าย ๆ:** สิ่งที่รู้อยู่แล้วว่ายังไม่ได้ทำหรือทำงานแบบนี้โดยตั้งใจ — อ่านก่อนจะคิดว่าเป็นบัค

**ยังไม่แก้ (จาก PRD ข้อ 7)**
- **B9** Gmail ส่วนตัวส่งได้ ~500 ฉบับ/วัน — ใช้จริงทั้งคณะต้องใช้ SMTP คณะ/บริการส่งอีเมล
- **B10** นักศึกษาถอนรายวิชาไม่ได้ · ไม่จำกัดจำนวนคนลงวิชา · อาจารย์ที่ถูกปฏิเสธสมัครใหม่ด้วยอีเมลเดิมไม่ได้ (อีเมลยืนยันแล้ว)
- **B11** LINE (ต้อง HTTPS) · SMS จริง · ผู้ใช้แก้ชื่อตัวเองไม่ได้
- **B12** จองห้อง/จัดสอบ 2 รายการเวลาทับกันในห้องเดียว **พร้อมกันพอดี** ผ่านได้ทั้งคู่ (ต้องใช้ lock)

**พฤติกรรมที่เห็นจากโค้ด (ไม่ใช่บัคเสมอไป แต่ควรรู้)**
- ทุกการเปลี่ยนแปลงคาบ (งด/ชดเชย/สอบ/undo/เปลี่ยนห้อง) แจ้ง **นักศึกษา + ผู้สอนคนอื่นของวิชา** ผ่าน `otherTeachers(courseId, req.user.id)` (คนที่กดเองไม่ได้แจ้ง) · ยกเลิกฉุกเฉินและแก้วิชาโดยเจ้าหน้าที่ แจ้งผู้สอนทุกคน
- `GET /courses/:id/students-schedule` เรียงตาม `day_of_week` แบบข้อความ (Friday ก่อน Monday)
- `room_staff` เรียก `GET /courses` ไม่ได้ (เห็นวิชาผ่าน `GET /rooms` แทน)
- แจ้งเตือนแสดง 100 ล่าสุด · เปิดหน้าการแจ้งเตือน = ทำเครื่องหมายอ่านแล้ว**ทั้งหมด**ในครั้งเดียว (ไม่มีอ่านทีละรายการ) · คอลัมน์ชื่อ `student_id` แต่เป็นผู้รับทุก role
- อัปเดตรายงานปัญหาแจ้งผู้แจ้งในระบบเท่านั้น (INSERT ตรง ไม่ผ่าน `notifyStudents` → ไม่ส่งอีเมล)
- ลบผู้ใช้: `cancelled_classes.cancelled_by`, `audit_logs`, `problem_reports` ยังอ้าง id เดิม (ไม่มี FK, ตั้งใจเก็บประวัติ)
- `topTeachers` ใน dashboard นับตามเจ้าของวิชาเท่านั้น
- Rate limit และคิวอีเมลอยู่ในหน่วยความจำ: รีสตาร์ท = นับใหม่ / อีเมลค้างคิวหาย (แจ้งเตือนในระบบไม่หาย) · ใช้ได้กับ server เครื่องเดียว
- `findRoomClash` โหมดคาบประจำ (`dayOfWeek`) นับของครั้งเดียวเฉพาะวันที่ ≥ วันนี้
- Supabase อยู่สิงคโปร์ → เรื่อง PDPA ต้องได้ความเห็นชอบก่อนใช้จริง · บัญชี seed-demo (`demo1234`) ต้องลบก่อนเปิดใช้จริง

**ข้อแลกเปลี่ยนด้านความปลอดภัยที่ตัดสินใจแล้ว (ผลตรวจ security-agent 13 ต.ค. 2569)**
- **L4 สมัคร/สร้างบัญชีแล้วบอกตรง ๆ ว่า "อีเมลนี้ถูกใช้ไปแล้ว" / "เบอร์โทรนี้ถูกใช้ไปแล้ว" (ไล่เช็คได้ว่าอีเมล/เบอร์ไหนมีบัญชี) = ตั้งใจ ไม่แก้** — ผู้ใช้ต้องรู้ว่าต้องไปล็อกอินหรือใช้เบอร์อื่น · จำกัดความถี่ด้วย `register` 5/ชม./IP อยู่แล้ว (ล็อกอินยังตอบข้อความเดียวไม่บอกว่าผิดที่อีเมลหรือรหัสผ่าน)
- โควตาส่งอีเมลต่ออีเมลนับด้วย `emailQuotaKey` (รวม `+tag` ทุกโดเมน และจุด/`googlemail` ของ Gmail) · alias แบบอื่นที่ชี้กล่องเดียวกัน (เช่นโดเมนเสริมของผู้ให้บริการ) ยังหลบเพดานต่ออีเมลได้ → กันได้ด้วยเพดานรวมทั้งระบบ + `register` ต่อ IP (ถ้าต้องการเข้มกว่านี้ใช้ `ALLOWED_EMAIL_DOMAINS`)
- คนที่รู้อีเมลของผู้สมัครที่ยังไม่ยืนยัน สมัครทับ/เดารหัสผิด 5 ครั้งเพื่อกวนได้ (เจ้าของต้องสมัครใหม่/กดส่งรหัสใหม่) แต่**ยึดบัญชีไม่ได้** เพราะการยืนยันต้องมีทั้ง OTP จากอีเมลและรหัสผ่านที่ตั้งไว้ ณ ตอนนั้น (และถูกเช็คแบบ atomic)
- ยังไม่ได้ทำ (เป็นฟีเจอร์ใหม่): บังคับเปลี่ยนรหัสผ่านครั้งแรกสำหรับบัญชีที่แอดมินสร้าง/รีเซ็ตให้

---

## 15. Gotchas ตอนพัฒนา (Windows)

> 💡 **อธิบายง่าย ๆ:** เรื่องจุกจิกที่เจอตอนพัฒนาบน Windows และกติกาการใช้ git ของโปรเจกต์นี้

- Git Bash: `curl` ส่งภาษาไทยใน argument เพี้ยนเป็น `?` → ทดสอบ API ภาษาไทยด้วย Node `fetch` · ค่า env ที่มี `/` (`TZ=Asia/Bangkok`) อาจถูกแปลงเป็น path
- เขียนสคริปต์ Node ผ่าน heredoc/`node -e` ใน Bash: `\s`, `ก` ใน template literal ถูกกินเป็นอักขระธรรมดา → เขียนไฟล์ด้วยเครื่องมือแก้ไฟล์แล้วตรวจผลด้วยการทดสอบ (`isThaiName` ในโค้ดเก็บเป็นตัวอักษรไทยจริงในช่วง regex — ถูกต้องและตั้งใจ)
- `TRUST_PROXY` ค่าเริ่ม 1 — เปิด server ตรงในเครื่องเพื่อทดสอบ rate limit ต้องตั้ง `false`
- ระบบเคยลองติดตั้งบน NAS Synology DSM 7.1 แล้วเลิก — งานส่วนนั้นอยู่ branch `backup/nas-reports-security` (ไม่ใช้แล้ว) · branch อื่นที่ค้าง: `admin-tools`, `backup/room-week-features`, `refactor`
- ผู้ดูแล repo เพิ่งเริ่มใช้ git: ถามก่อน commit/push ทุกครั้ง · ห้าม force push/ลบ branch/rewrite history โดยไม่ยืนยัน · ก่อน commit ตรวจว่าไม่มี `.env`, `data/`, `backups/`, `tests/.pgdata` และค่าใน `.env` ไม่อยู่ใน diff · ข้อความ commit ภาษาไทย
- ห้าม deploy หรือแก้ฐานข้อมูลจริง (Supabase: `db:init`, seed) โดยไม่ได้รับคำสั่ง
