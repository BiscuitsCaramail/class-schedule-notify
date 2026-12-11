# สรุปโปรเจคฉบับสมบูรณ์: ระบบแจ้งเตือนตารางเรียน

> อัปเดตล่าสุด: 5 ตุลาคม 2569 — จัดระเบียบโค้ดเป็นโฟลเดอร์ `src/` · `public/js/` · `tests/` · `docs/` (branch `refactor`)
> ประเภท: Web Application (Client-Server, REST API)
> ตำแหน่งโปรเจคในเครื่อง: `C:\xampp\htdocs\class-schedule-app`

---

## สารบัญ

1. Requirement เริ่มต้น
2. คำแนะนำจากอาจารย์ที่ปรึกษา
3. การตัดสินใจสำคัญ (Decision Log)
4. Tech Stack
5. โครงสร้างไฟล์
6. ฐานข้อมูล (Schema ปัจจุบัน)
7. บทบาทผู้ใช้ (6 Roles) และ Workflow
8. ตารางสิทธิ์แบบละเอียด
9. Endpoint ทั้งหมด + สถานะ JWT
10. Logic สำคัญของระบบ
11. ระบบแจ้งเตือน
12. ระบบความปลอดภัย (JWT)
13. ประวัติ Bug ที่เจอและแก้แล้ว
14. ปัญหาที่ค้างอยู่ (คิวรอแก้)
15. ฟีเจอร์ที่วางแผนไว้ (ยังไม่ทำ)
16. แผน Deploy ขึ้นใช้งานจริง
17. เอกสารออกแบบที่ทำแล้ว
18. วิธีทดสอบด้วย Postman + ชุดข้อมูลทดสอบ
19. ลำดับงานถัดไป

---

## 1. Requirement เริ่มต้น

1. อาจารย์สร้างรายวิชาและกำหนดเวลาเรียน
2. นักศึกษามีตารางเปล่า 1 ตาราง เพิ่มวิชาโดยนำวิชาที่อาจารย์สร้างมาลงในตารางตัวเอง
3. อาจารย์ดูตารางของนักศึกษาที่ลงทะเบียนวิชาตัวเองได้ และย้ายไปวันอื่นที่ไม่ทับกัน
4. ทุกครั้งที่มีการย้ายวัน/ยกคลาส แจ้งผ่าน SMS และ Gmail และดูตารางที่เปลี่ยนแล้วได้

**สถานะ: ครบทั้ง 4 ข้อ** (Email ส่งจริง, SMS จำลองด้วย console log เพราะยังไม่มีงบ Twilio)

### ฟีเจอร์ที่เพิ่มเองระหว่างพัฒนา
- บอกรายละเอียดวิชาที่ชน (ชื่อวิชา, อาจารย์ผู้สอน, วัน-เวลา) ตอนย้ายไม่ได้
- ใส่ห้องเรียนและหมายเหตุในข้อความแจ้งเตือน
- อาจารย์ดูตารางเต็มของนักศึกษาทุกคนในวิชาก่อนตัดสินใจย้าย
- Role admin
- สอบนอกเวลา (เพิ่ม/ดู/ยกเลิก)
- ยกเลิกเรียน 1 ครั้ง (ไม่ชดเชย)
- ย้ายเรียนชดเชย 1 ครั้ง (เรียนเสร็จแล้วตารางกลับเป็นเหมือนเดิม)
- อาจารย์สมัครเองได้ แต่ต้องให้ admin อนุมัติ + แจ้ง admin ทางอีเมล

---

## 2. คำแนะนำจากอาจารย์ที่ปรึกษา

### รอบที่ 1
1. แจ้งเตือนผ่าน LINE
2. ความปลอดภัยของระบบ + กันล็อกอินด้วยอีเมล/เบอร์ซ้ำ
3. Dashboard อาจารย์ สรุปจำนวนยกคลาส/เรียนชดเชยต่อเทอม (ไม่นับการกดพลาด)
4. ระบบเลือกห้องสอนที่ไม่ทับกับห้องที่มีการเรียนการสอนอยู่แล้ว + ยกเลิกห้องได้เมื่อไม่ใช้
5. เพิ่ม role staff ดูแลส่วนต่าง ๆ ของระบบ เช่น จัดการห้องเรียน
6. ระบบสอนร่วม — อาจารย์ประจำวิชาเพิ่มผู้สอนร่วม ซึ่งมีสิทธิ์เหมือนอาจารย์ประจำวิชา

### รอบที่ 2
- ต้องมีเจ้าหน้าที่ดูแลระบบ
- กำหนดสิทธิ์การเข้าถึงแต่ละ role ให้ดี

### รอบที่ 3
1. Role อาจารย์ไม่ต้องสมัครเอง ให้ staff สร้างให้
2. วิชามีพร้อมผู้สอนอยู่แล้ว
3. Staff เป็นคนคีย์ตารางสอนให้อาจารย์ (อาจารย์ส่งหน้าตารางสอนมา staff ใส่ให้)

### ข้อเสนอเพิ่มเติมจากผู้ช่วย (ผู้พัฒนาเลือกรับ 4 ข้อ)
- Refresh Token / Session timeout
- Audit Log (ประวัติว่าใครทำอะไร เมื่อไหร่)
- Verification/OTP ยืนยันอีเมล/เบอร์โทร
- Rate Limiting กัน brute-force

(ข้อที่ไม่เลือก: นักศึกษาถอนวิชา, จำกัดจำนวนที่นั่งต่อวิชา)

---

## 3. การตัดสินใจสำคัญ (Decision Log)

| เรื่อง | การตัดสินใจ | เหตุผล |
|---|---|---|
| ตารางนักศึกษา | อ้างอิงวิชาผ่าน `enrollments` ไม่ copy เวลามาเก็บซ้ำ | อาจารย์ย้ายวิชาครั้งเดียว นักศึกษาทุกคนเห็นเวลาใหม่ทันที |
| ฐานข้อมูลช่วงพัฒนา | SQLite | ไฟล์เดียว ไม่ต้องติดตั้ง server เหมาะกับมือใหม่ |
| SMS | จำลองด้วย console log ไว้ก่อน | ยังไม่มีงบ Twilio โครงสร้างโค้ดพร้อมสลับเป็นของจริง |
| JWT | ทำแบบครบ (แก้ทุก endpoint) | ปิดช่องโหว่ปลอมตัวจริง ไม่ต้องกลับมาแก้ซ้ำ |
| Role staff | แยกเป็น academic_staff / room_staff / system_admin | หลัก Least Privilege — ให้สิทธิ์เท่าที่จำเป็นต่อหน้าที่ |
| system_admin vs admin | system_admin ช่วยเหลือ/ฉุกเฉินได้ แต่ลบผู้ใช้/เปลี่ยน role ไม่ได้ | ลดความเสียหายถ้าบัญชีถูกใช้ผิด |
| ตั้งต้นวิชา | academic_staff คีย์ตารางสอนเริ่มต้นก่อนเปิดเทอม | ตามคำแนะนำอาจารย์ รอบ 3 |
| ระหว่างเทอม | อาจารย์ย้าย/ยกเลิก/ชดเชยคาบเองได้ตามปกติ | staff แค่คีย์ครั้งแรก |
| อาจารย์ลบวิชาเอง | **ตัดออก** | ลบข้อมูลวงกว้าง เสี่ยงกดพลาด และขัดกับ workflow ที่ staff สร้างวิชา — ให้ admin ลบแทน |
| อาจารย์สมัครเอง | สมัครได้ แต่สถานะ `pending` ต้องรอ admin อนุมัติ | สะดวก + กันแอบอ้างเป็นอาจารย์ |
| แจ้ง admin เมื่อมีอาจารย์สมัคร | ส่งอีเมลอัตโนมัติ | admin รู้ทันทีไม่ต้องคอยเช็ค |
| ฐานข้อมูลตอนแก้ schema | ลบ `schedule.db` สร้างใหม่ | ข้อมูลทดสอบไม่สำคัญ ง่ายกว่าเขียน migration |
| ฐานข้อมูลตอน deploy | แนะนำย้ายไป PostgreSQL | SQLite บน hosting ฟรีมักรีเซ็ตไฟล์ ข้อมูลหาย |
| ฐานข้อมูล (4 ต.ค. 2569) | **ย้ายไป PostgreSQL แล้ว** (branch `postgres`) ผ่านตัวกลางใน `db.js` — SQL ยังเขียนด้วย `?` | ผู้พัฒนาเลือกทาง B: มาตรฐานงานจริง รองรับผู้ใช้พร้อมกันได้มากกว่า |
| Frontend | ผู้ช่วยออกแบบหน้าเว็บให้ (หลังทำ JWT ครบ) | ผู้พัฒนาขอเพิ่ม |
| อาจารย์ดูตารางนักศึกษา | เห็นตาราง**ทุกวิชา**ของนักศึกษาที่ลงวิชาตัวเอง (รวมวิชาของอาจารย์คนอื่น) | ต้องเห็นภาพรวมก่อนตัดสินใจงด/ชดเชย/จัดสอบ ว่าชนกับอะไร — ดูนักศึกษาที่ไม่ได้ลงวิชาตัวเองไม่ได้ |
| ย้ายวันเรียนถาวร | **ตัดออก** — อาจารย์ใช้งดเรียน/สอนชดเชยแทน ส่วนแก้วัน-เวลาวิชาให้ academic_staff/admin ทำ (`PUT /courses/:id`) | ลดการเปลี่ยนตารางถาวรโดยอาจารย์ |
| ระบบห้องเรียน | ใช้แบบ `room-staff.md` (`/rooms`, `is_active`, ยกเลิกจองเก็บประวัติ) + ค้นห้องว่างรายสัปดาห์ | เก็บประวัติไว้ทำ Audit Log / Dashboard |

---

## 4. Tech Stack

| ส่วนประกอบ | เทคโนโลยี |
|---|---|
| Runtime | Node.js (v24) |
| Backend Framework | Express.js |
| Database | **PostgreSQL** ผ่าน `pg` (ตัวกลางใน `db.js`: `db.get/all/run/transaction`, แปลง `?` เป็น `$1..` ให้เอง) — ฐานข้อมูลต้องเป็น UTF8 |
| เข้ารหัสรหัสผ่าน | `bcrypt` |
| ยืนยันตัวตน | `jsonwebtoken` (JWT) |
| ส่งอีเมล | `nodemailer` ผ่าน Gmail App Password |
| ค่าลับ | `dotenv` |
| Auto-restart (dev) | `nodemon` |
| Frontend | HTML/CSS/JS ล้วน (single-page) + **Bootstrap 5.3** + Bootstrap Icons (ติดตั้งผ่าน npm, server เสิร์ฟที่ `/vendor/...` ไม่พึ่ง CDN) · ฟอนต์ IBM Plex Sans Thai · ธีมมืด/สว่าง |
| ทดสอบ API | Postman (ทดลองเอง) + ชุดทดสอบอัตโนมัติ `npm test` (334 เคส, embedded-postgres) |
| คุณภาพโค้ด | ESLint (`npm run lint`) + Prettier (`npm run format`) |
| Editor | VS Code |

**คำสั่งรัน:** `npm run dev` (= `nodemon server.js`) · บน hosting ใช้ `npm start` · ทดสอบ `npm test` (ดูคำสั่งทั้งหมดในข้อ 5)
**ต้องมีใน .env:** `DATABASE_URL` (ดู `.env.example`)
**สร้างตาราง:** `npm run db:init` (server สร้างให้เองตอนเปิดด้วย — รันซ้ำได้ ไม่ลบข้อมูล · โครงสร้างอยู่ใน `src/db/schema.sql`)

---

## 5. โครงสร้างไฟล์

> จัดระเบียบใหม่ 5 ต.ค. 2569 (branch `refactor`) — แยก `server.js` (2,088 บรรทัด) และ `public/app.js` (1,883 บรรทัด) เป็นไฟล์ตามหน้าที่ · การทำงานของระบบเหมือนเดิมทุกอย่าง (ทดสอบอัตโนมัติ 334 เคส + เปิดทุกหน้าใน Chrome)

```
class-schedule-app/
├── server.js              ← จุดเริ่มต้น: ตรวจค่า .env → เตรียมฐานข้อมูล → เปิด server
├── src/                   ← โค้ดฝั่ง server
│   ├── app.js             ← ประกอบ Express: middleware, หน้าเว็บ, route ทั้งหมด, ตัวจัดการ error
│   ├── config.js          ← อ่าน .env ที่เดียว (ไฟล์อื่นใช้ config.xxx)
│   ├── db/
│   │   ├── index.js       ← ตัวเชื่อม PostgreSQL: db.get / all / run / transaction
│   │   └── schema.sql     ← โครงสร้างตารางทั้งหมด (รันซ้ำได้)
│   ├── middleware/        ← auth.js (JWT + role), rate-limit.js, audit.js
│   ├── services/          ← logic ที่ใช้ซ้ำ: schedule (เช็คตารางชน), rooms (เช็คห้องชน), teachers (ผู้สอนร่วม),
│   │                         students, notify (อีเมล/SMS), otp, tokens, stats (Dashboard)
│   ├── utils/datetime.js  ← วันที่/เวลา (timeToMinutes, isValidDate, ...)
│   ├── utils/password.js  ← กติการหัสผ่าน (อย่างน้อย 8 ตัว)
│   └── routes/            ← API แยกตามเรื่อง (11 ไฟล์ 59 endpoint)
│       ├── auth.js            สมัคร / OTP / login / refresh / logout / เปลี่ยนรหัสผ่าน
│       ├── courses.js         วิชา: สร้าง แก้ไข ดู เปลี่ยนห้อง ตารางนักศึกษาในวิชา
│       ├── course-teachers.js ผู้สอนร่วม
│       ├── class-changes.js   สอบนอกเวลา งดเรียน สอนชดเชย undo ยกเลิกฉุกเฉิน
│       ├── students.js        ลงทะเบียน + ตารางของนักศึกษา
│       ├── teachers.js        ข้อมูลสำหรับอาจารย์
│       ├── admin.js           ผู้ใช้ อนุมัติ ลบวิชา รีเซ็ตรหัสผ่าน ประกาศ Audit Log
│       ├── dashboard.js       Dashboard อาจารย์ / admin
│       ├── notifications.js   การแจ้งเตือนของฉัน
│       ├── reports.js         รายงานปัญหา (แจ้ง / ดูของตัวเอง / ผู้ดูแลอัปเดตสถานะ)
│       └── rooms.js           ห้อง ห้องว่าง ตารางใช้ห้อง การจอง
├── public/                ← หน้าเว็บ (ไม่ต้อง build — ใช้ ES modules ของเบราว์เซอร์)
│   ├── index.html
│   ├── css/style.css
│   └── js/
│       ├── main.js        ← จุดเริ่มต้นหน้าเว็บ
│       ├── core/          ← constants, dom, format, session, api, ui, nav
│       ├── components/    ← timetable (ตารางรายสัปดาห์), charts, date-range
│       ├── pages/         ← student, teacher, courses, rooms, admin, common
│       └── app/           ← router, auth (หน้าเข้าสู่ระบบ), session-watch, theme
├── scripts/               ← create-admin.js, seed-rooms.js, init-db.js
├── tests/                 ← ชุดทดสอบอัตโนมัติ 10 ชุด 334 เคส (npm test)
├── docs/                  ← เอกสาร (ไฟล์นี้ + system-design.md)
├── eslint.config.js · .prettierrc.json · .editorconfig · .gitattributes
├── .env.example           ← ตัวอย่างค่าตั้งค่า (.env จริงไม่ขึ้น git)
└── package.json
```

### คำสั่งที่ใช้บ่อย
| คำสั่ง | ทำอะไร |
|---|---|
| `npm run dev` | เปิด server แบบพัฒนา (แก้โค้ดฝั่ง server แล้วรีสตาร์ทเอง) |
| `npm start` | เปิด server (ใช้งานจริง / hosting) |
| `npm test` | รันชุดทดสอบทั้งหมด (เปิดฐานข้อมูลทดสอบในเครื่องเอง ไม่แตะ Supabase ไม่ส่งอีเมลจริง) |
| `npm run lint` | ตรวจโค้ดด้วย ESLint (จับตัวแปรที่ไม่ได้ประกาศ/import ขาด) |
| `npm run format` | จัดรูปแบบโค้ดด้วย Prettier |
| `npm run db:init` | สร้าง/อัปเดตตาราง |
| `npm run create-admin -- "ชื่อ" อีเมล รหัสผ่าน` | สร้าง admin คนแรก |
| `npm run seed:rooms` | เพิ่มห้องเริ่มต้น 7 ห้อง |

---

## 6. ฐานข้อมูล (Schema ปัจจุบัน — 14 ตาราง, PostgreSQL)

### `users`
| คอลัมน์ | ชนิด | หมายเหตุ |
|---|---|---|
| id | INTEGER PK AUTOINCREMENT | |
| name | TEXT NOT NULL | |
| email | TEXT NOT NULL UNIQUE | กันอีเมลซ้ำ |
| phone | TEXT UNIQUE | กันเบอร์ซ้ำ (ไม่ใส่เบอร์ = NULL ซ้ำกันได้) |
| password | TEXT NOT NULL | เข้ารหัส bcrypt |
| role | TEXT NOT NULL | CHECK: student, teacher, academic_staff, room_staff, system_admin, admin |
| status | TEXT NOT NULL DEFAULT 'active' | CHECK: active, pending, rejected |
| email_verified | INTEGER NOT NULL DEFAULT 1 | 0 = สมัครเองแต่ยังไม่กรอก OTP (ล็อกอิน/อนุมัติไม่ได้) · บัญชีที่ staff สร้าง และบัญชีเดิมถือว่ายืนยันแล้ว |

### `courses`
| คอลัมน์ | ชนิด | หมายเหตุ |
|---|---|---|
| id | INTEGER PK | |
| course_name | TEXT NOT NULL | |
| teacher_id | INTEGER NOT NULL FK → users.id | |
| day_of_week | TEXT NOT NULL | เช่น Monday |
| start_time | TEXT NOT NULL | HH:MM |
| end_time | TEXT NOT NULL | HH:MM |
| room | TEXT | |

### `enrollments`
| id PK | student_id FK → users.id | course_id FK → courses.id |

### `notifications`
| id PK | student_id NOT NULL FK | course_id **(เป็น NULL ได้ — แก้แล้ว)** FK | message NOT NULL | sent_at DEFAULT CURRENT_TIMESTAMP |

### `exams` (สอบนอกเวลา)
| id PK | course_id FK | exam_date (YYYY-MM-DD) | start_time | end_time | room | note |

### `cancelled_classes` (ยกเลิกเรียน 1 ครั้ง)
| id PK | course_id FK | cancel_date | reason | emergency (1 = ผู้ดูแลระบบยกเลิกฉุกเฉิน — อาจารย์ undo เองไม่ได้) | cancelled_by FK → users.id |

### `makeup_classes` (ย้ายชดเชย 1 ครั้ง)
| id PK | course_id FK | original_date | new_date | start_time | end_time | room | reason |

### `rooms` (ห้องเรียน — room_staff / admin จัดการ) — ตามแบบ room-staff.md
| id PK | code TEXT UNIQUE (ไม่สนตัวพิมพ์) | building | capacity | is_active (1/0, DEFAULT 1) |

### `room_bookings` (จองห้องครั้งเดียว)
| id PK | room_code TEXT | booked_by FK → users.id (NULL ได้ — ผู้จองถูกลบบัญชี) | booking_date | start_time | end_time | purpose | status (`active`/`cancelled`) | created_at |

> `courses.room`, `exams.room`, `makeup_classes.room`, `room_bookings.room_code` เก็บเป็น**รหัสห้อง** (TEXT) ไม่ใช่ FK → จึง**แก้รหัสห้องไม่ได้** · ห้องที่เคยใช้งานลบไม่ได้ ให้ปิดใช้งาน (`is_active = 0`) แทน · ยกเลิกจองเปลี่ยน `status` ไม่ลบทิ้ง (เก็บประวัติ)
> `db.js` ย้ายตารางห้องแบบเก่า (คอลัมน์ `name`/`room_id`) เป็นแบบใหม่ให้อัตโนมัติ — ล้างเฉพาะ 2 ตารางนี้ ข้อมูลอื่นไม่หาย

### `course_teachers` (ผู้สอนร่วม — สิทธิ์เท่าเจ้าของวิชา)
| course_id FK | teacher_id FK | added_at | PK (course_id, teacher_id) |

> เจ้าของวิชายังอยู่ที่ `courses.teacher_id` · การเช็คสิทธิ์ใช้ `TEACHES_SQL` = "เป็นเจ้าของ **หรือ** อยู่ใน course_teachers" · การเช็คอาจารย์สอนซ้อนเวลาเช็คผู้สอนทุกคน

### `audit_logs` (ประวัติการใช้งาน — อ่านอย่างเดียว)
| id PK | user_id | user_name | user_role | action (ภาษาไทย) | method | path | target_id | details (JSON, ปิดรหัสผ่าน/OTP/token เป็น `***`) | status | ip | emergency | created_at (UTC) |

> บันทึกอัตโนมัติด้วย `auditMiddleware` (`audit.js`) ทุกคำขอที่เปลี่ยนข้อมูลและสำเร็จ + ล็อกอินที่ล้มเหลว · ไม่บันทึก GET และ `/auth/refresh`

### `email_otps` (รหัสยืนยันอีเมล)
| user_id PK FK | code_hash (bcrypt) | expires_at (10 นาที) | attempts (ผิดได้ 5 ครั้ง) | sent_at (ขอใหม่ได้ทุก 60 วินาที) |

### `user_sessions` (session การล็อกอิน)
| id TEXT PK (สุ่ม UUID) | user_id FK | created_at (วินาที) | expires_at (= ล็อกอิน + `SESSION_MAX_HOURS`) |

> token ฝัง `sid` · `verifyToken` ตรวจว่า session ยังอยู่ทุกคำขอ · ออกจากระบบ (`POST /auth/logout`) = ลบแถว → token นั้นใช้ไม่ได้ทันที · session ที่หมดอายุถูกล้างตอนผู้ใช้ล็อกอินครั้งถัดไป · ลบผู้ใช้ = ลบ session ทั้งหมด

### `problem_reports` (รายงานปัญหาจากผู้ใช้)
| id PK | user_id (ไม่ผูก FK) | user_name, user_role (เก็บตอนแจ้ง) | category: bug / schedule / room / account / other | title (≤ 120) | detail (≤ 2000) | page | status: open / in_progress / resolved | admin_note | handled_by_name | created_at, updated_at |

> เหมือน `audit_logs`: เก็บชื่อผู้แจ้งไว้ในตัว ลบผู้ใช้แล้วรายงานยังอยู่

### ความสัมพันธ์
- `users` (teacher) 1 — N `courses` (เจ้าของ) และ N — N `courses` ผ่าน `course_teachers` (ผู้สอนร่วม)
- `users` (student) N — N `courses` ผ่าน `enrollments`
- `courses` 1 — N `exams` / `cancelled_classes` / `makeup_classes` / `notifications`
- `users` 1 — N `notifications`

---

## 7. บทบาทผู้ใช้ (6 Roles) และ Workflow

| Role | หน้าที่หลัก |
|---|---|
| **student** | ดู/ลงทะเบียนวิชา, ดูตารางเรียน/สอบ/ชดเชยของตัวเอง, รับแจ้งเตือน |
| **teacher** | ย้าย/ยกเลิก/ชดเชยคาบ, จัดการสอบนอกเวลา ของวิชาตัวเอง |
| **academic_staff** | ตั้งต้นก่อนเปิดเทอม: สร้างบัญชีอาจารย์, สร้างวิชา + ผูกอาจารย์, คีย์ตารางสอนเริ่มต้น |
| **room_staff** | จัดการห้องเรียน: เพิ่ม/แก้/ปิดใช้งาน/ลบห้อง, จอง/ยกเลิกจอง (admin ทำแทนได้) |
| **system_admin** | Support ผู้ใช้, ยกเลิก/ย้ายคาบแทนอาจารย์เฉพาะฉุกเฉิน (break-glass + บังคับ log), ดู audit log/รายงาน |
| **admin** | สิทธิ์สูงสุด: อนุมัติอาจารย์, ลบผู้ใช้, เปลี่ยน role, ลบวิชาใดก็ได้ |

### Workflow ตามช่วงเวลา
| ช่วง | ใครทำ | ทำอะไร |
|---|---|---|
| สมัครสมาชิก | อาจารย์ | สมัครเอง → `pending` → admin ได้อีเมล → admin อนุมัติ → `active` (หรือ academic_staff สร้างให้ผ่าน `POST /admin/users` ใช้ได้ทันที) |
| สร้างบัญชี staff | admin | `POST /admin/users` (admin คนแรกสร้างด้วย `npm run create-admin`) |
| ก่อนเปิดเทอม | academic_staff | สร้างวิชา + ผูก teacher_id + คีย์วัน/เวลา/ห้อง |
| ระหว่างเทอม | teacher | cancel-once / move-once / exams (+ ยกเลิกการงด/ชดเชยที่ยังไม่ถึงวัน) — **ย้ายวันเรียนถาวรถูกนำออกแล้ว** |
| ฉุกเฉิน | system_admin | ยกเลิกคาบแทน (ยังไม่ implement) |

> 💡 Endpoint ย้าย/ยกเลิกของอาจารย์เช็คแค่ว่า `courses.teacher_id` ตรงกับคนที่ล็อกอิน ไม่สนว่าใครสร้างวิชา จึงรองรับ workflow ที่ staff สร้างวิชาได้โดยไม่ต้องแก้ logic

---

## 8. ตารางสิทธิ์แบบละเอียด

| ความสามารถ | student | teacher | academic_staff | room_staff | system_admin | admin |
|---|:---:|:---:|:---:|:---:|:---:|:---:|
| **บัญชีผู้ใช้** | | | | | | |
| สมัครเอง | ✅ | ✅ (รออนุมัติ) | ❌ | ❌ | ❌ | ❌ (ใช้สคริปต์) |
| เข้าสู่ระบบ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| สร้างบัญชี staff / admin | ❌ | ❌ | ❌ | ❌ | ❌ | ✅ |
| สร้างบัญชีอาจารย์แทน | ❌ | - | ✅ | ❌ | ❌ | ✅ |
| อนุมัติ/ปฏิเสธอาจารย์ | ❌ | ❌ | ❌ | ❌ | ❌ | ✅ |
| ดูข้อมูลผู้ใช้คนอื่น | ❌ | ❌ | ❌ | ❌ | ✅ ดูอย่างเดียว | ✅ |
| ลบผู้ใช้ / เปลี่ยน role | ❌ | ❌ | ❌ | ❌ | ❌ | ✅ |
| รีเซ็ตรหัสผ่านให้ผู้อื่น | ❌ | ❌ | ❌ | ❌ | ✅ (ยกเว้น admin) | ✅ |
| **วิชา** | | | | | | |
| สร้างวิชา + ผูกอาจารย์ | ❌ | ✅ (ของตัวเอง)* | ✅ | ❌ | ❌ | ❌ |
| ลบวิชา | ❌ | ❌ | ❌ | ❌ | ❌ | ✅ |
| ลบผู้ใช้ที่ยังเป็นผู้สอนวิชาอยู่ / ลบตัวเอง | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ |
| ดูวิชาทั้งหมด | ✅ | ✅ | ✅ | ❌ | ✅ | ✅ |
| ดูวิชาของอาจารย์คนหนึ่ง | ❌ | ✅ (ของตัวเอง) | ✅ | ❌ | ✅ | ✅ |
| **ตารางเรียน (ระหว่างเทอม)** | | | | | | |
| ยกเลิก 1 ครั้ง / ชดเชย 1 ครั้ง / undo ทั้งสองอย่าง | ❌ | ✅ (ของตัวเอง) | ❌ | ❌ | ❌ | ❌ |
| เปลี่ยนรหัสผ่านตัวเอง | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| ยกเลิก/ย้ายแทนอาจารย์ (ฉุกเฉิน) | ❌ | ❌ | ❌ | ❌ | ✅ + บังคับ log | ✅ |
| ดูตารางเต็มนักศึกษาในวิชา | ❌ | ✅ (วิชาตัวเอง) | ✅ | ❌ | ✅ | ✅ |
| **ลงทะเบียน** | | | | | | |
| ลงทะเบียนวิชา | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| ดูตารางเรียน/สอบ/ชดเชยของนักศึกษา | ✅ (ของตัวเอง) | ✅ (นักศึกษาที่ลงวิชาตัวเอง) | ✅ | ❌ | ✅ | ✅ |
| ดูตารางสอบของวิชาหนึ่ง | ✅ (วิชาที่ลง) | ✅ (วิชาตัวเอง) | ✅ | ❌ | ✅ | ✅ |
| **สอบนอกเวลา** | | | | | | |
| เพิ่ม/ยกเลิกสอบ | ❌ | ✅ (วิชาตัวเอง) | ❌ | ❌ | ❌ | ❌ |
| ดูตารางสอบทั้งระบบ | ❌ | ❌ | ✅ | ❌ | ✅ | ✅ |
| **ห้องเรียน** | | | | | | |
| เพิ่ม/แก้/ลบ/ปิดใช้งานห้อง, จอง/ยกเลิกจอง | ❌ | ❌ | ❌ | ✅ | ❌ | ✅ (สำรองตอน room_staff ไม่อยู่) |
| ดูรายชื่อห้อง / ค้นห้องว่าง | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| ดูตารางการใช้ห้องรายวัน | ❌ | ❌ | ✅ | ✅ | ✅ | ✅ |
| ดูรายการจองทั้งหมด | ❌ | ❌ | ❌ | ✅ | ✅ | ✅ |
| **แจ้งเตือน / ตรวจสอบ** | | | | | | |
| รับแจ้งเตือน | ✅ | ✅ | ❌ | ❌ | ❌ | ✅ (อาจารย์สมัครใหม่) |
| ส่งประกาศทั่วไป | ❌ | ❌ | ❌ | ❌ | ✅ | ✅ |
| ดู log แจ้งเตือน / Audit Log / รายงาน | ❌ | ❌ | ❌ | ❌ | ✅ | ✅ |

\* โค้ดปัจจุบันของ `POST /courses` อนุญาตทั้ง teacher และ academic_staff

---

## 9. Endpoint ทั้งหมด + สถานะ JWT (24 endpoints)

สัญลักษณ์: ✅ ใช้ JWT แล้ว และทดสอบผ่าน

### Authentication
| Method | Endpoint | สิทธิ์ | สถานะ |
|---|---|---|---|
| POST | `/register` | เปิดสาธารณะ แต่สมัครได้แค่ student / teacher (teacher → pending + แจ้ง admin) · เช็คอีเมล/เบอร์ซ้ำ | ✅ |
| POST | `/login` | เปิดสาธารณะ (ออก token, บล็อก pending/rejected) | ✅ |

### วิชา (Courses)
| Method | Endpoint | สิทธิ์ | สถานะ |
|---|---|---|---|
| POST | `/courses` | teacher, academic_staff (เช็คเวลาถูกต้อง + อาจารย์สอนซ้อนเวลา) | ✅ |
| GET | `/courses` | ทุก role ยกเว้น room_staff | ✅ |
| GET | `/courses/teacher/:teacherId` | teacher (ของตัวเอง), academic_staff, system_admin, admin | ✅ |
| ~~PUT~~ | ~~`/courses/:courseId/reschedule`~~ | **นำออกแล้ว** (ไม่มีการย้ายวันเรียนถาวร) | ❌ |
| DELETE | `/courses/:courseId/cancel-once/:cancelId` | teacher เจ้าของวิชา — ยกเลิกการงดเรียน (ยังไม่ถึงวัน, ห้องต้องว่าง) | ✅ |
| DELETE | `/courses/:courseId/makeup/:makeupId` | teacher เจ้าของวิชา — ยกเลิกคาบชดเชย วันเดิมกลับมาเรียน | ✅ |
| PATCH | `/me/password` | ทุก role — เปลี่ยนรหัสผ่านตัวเอง | ✅ |
| PATCH | `/admin/users/:userId/password` | admin, system_admin (ยกเว้นบัญชี admin) — รีเซ็ตรหัสผ่าน | ✅ |
| POST | `/announcements` | admin, system_admin — ส่งประกาศถึงทุกคน หรือเฉพาะ role | ✅ |
| GET | `/courses/:courseId/students-schedule` | teacher เจ้าของวิชา, academic_staff, system_admin, admin | ✅ |
| POST | `/courses/:courseId/cancel-once` | teacher เจ้าของวิชา | ✅ |
| POST | `/courses/:courseId/move-once` | teacher เจ้าของวิชา | ✅ |
| ~~DELETE~~ | ~~`/courses/:courseId`~~ | **ตัดออกแล้ว** | ❌ |

### ลงทะเบียน
| Method | Endpoint | สิทธิ์ | สถานะ |
|---|---|---|---|
| POST | `/enroll` | student (ใช้ id จาก token ส่งแค่ `course_id`) | ✅ |
| GET | `/schedule/student/:studentId` | student (ของตัวเอง), teacher (นักศึกษาที่ลงวิชาตัวเอง), academic_staff, system_admin, admin | ✅ |
| GET | `/cancelled-classes/student/:studentId` | สิทธิ์เดียวกับดูตารางเรียน — วันงดเรียนทุกวิชาที่ลง (รวมวันที่ย้ายไปสอนชดเชย) | ✅ |
| GET | `/teacher/schedule-changes` | teacher — วันงดเรียน / คาบชดเชย / สอบ ของวิชาที่ตนสอน (ใช้ทำตารางสอนรายสัปดาห์) | ✅ |
| GET | `/teacher/students` | teacher — รายชื่อนักศึกษาทุกคนที่ตนสอน + วิชาที่เรียนด้วย | ✅ |
| GET | `/notifications/me` | ทุก role — การแจ้งเตือนของตัวเอง 100 รายการล่าสุด | ✅ |
| GET | `/teachers` | academic_staff, system_admin, admin — รายชื่ออาจารย์ที่ใช้งานได้ | ✅ |

### สอบนอกเวลา
| Method | Endpoint | สิทธิ์ | สถานะ |
|---|---|---|---|
| POST | `/courses/:courseId/exams` | teacher เจ้าของวิชา (ไม่ต้องส่ง `teacher_id`) | ✅ |
| GET | `/courses/:courseId/exams` | teacher เจ้าของวิชา, student ที่ลงวิชา, academic_staff, system_admin, admin | ✅ |
| GET | `/exams/student/:studentId` | student (ของตัวเอง), academic_staff, system_admin, admin | ✅ |
| DELETE | `/courses/:courseId/exams/:examId` | teacher เจ้าของวิชา (ไม่ต้องส่ง `teacher_id`) | ✅ |

### คาบสอนชดเชย
| Method | Endpoint | สิทธิ์ | สถานะ |
|---|---|---|---|
| GET | `/makeup-classes/student/:studentId` | student (ของตัวเอง), academic_staff, system_admin, admin | ✅ |

### Admin
| Method | Endpoint | สถานะ |
|---|---|---|
| GET | `/admin/users` | ✅ (แสดง status ด้วย) |
| POST | `/admin/users` | ✅ **ใหม่** — admin สร้างได้ทุก role, academic_staff สร้างได้แค่ teacher (active ทันที) |
| DELETE | `/admin/users/:userId` | ✅ (ลบ notifications + enrollments ใน transaction · ห้ามลบตัวเอง · ห้ามลบอาจารย์ที่ยังมีวิชา) |
| PATCH | `/admin/users/:userId/role` | ✅ (รองรับ 6 role) |
| DELETE | `/admin/courses/:courseId` | ✅ (transaction: ลบ enrollments, exams, cancelled_classes, makeup_classes · ตั้ง notifications.course_id = NULL เก็บประวัติไว้) |
| GET | `/admin/users/pending` | ✅ |
| PATCH | `/admin/users/:userId/approve` | ✅ (เฉพาะ pending · แจ้งอาจารย์ทางอีเมล) |
| PATCH | `/admin/users/:userId/reject` | ✅ (เฉพาะ pending · แจ้งอาจารย์ + เหตุผล) |

### ห้องเรียน
| Method | Endpoint | สิทธิ์ |
|---|---|---|
| GET | `/rooms` | ทุกคนที่ login — แต่ละห้องแนบ `courses` (วิชาที่ใช้ห้องนี้เป็นห้องประจำ) |
| PUT | `/courses/:courseId` | academic_staff, admin — แก้ชื่อ / วัน / เวลา (ช่องที่ไม่ส่งใช้ค่าเดิม) · เช็คอาจารย์สอนซ้อน, ห้องว่าง, ตารางนักศึกษา · ห้ามเปลี่ยนวัน-เวลาถ้ามีงด/ชดเชยที่ยังไม่ถึงวัน · แจ้งนักศึกษา + อาจารย์ |
| POST | `/auth/refresh` | ทุก role — ต่ออายุ token (ไม่เกิน `SESSION_MAX_HOURS` นับจากล็อกอิน) |
| POST | `/auth/logout` | ทุก role — ยกเลิก session ปัจจุบัน token ใช้ไม่ได้ทันที (บันทึก "ออกจากระบบ" ใน Audit Log) |
| PATCH | `/courses/:courseId/room` | teacher (วิชาตัวเอง), academic_staff, admin — เปลี่ยนห้องประจำ (`room`, `note`) ห้องต้องเปิดใช้งานและว่างทุกสัปดาห์ในเวลาเรียน · แจ้งนักศึกษา |
| GET | `/rooms/available?date=&start=&end=` (หรือ `?day_of_week=` แทน `date`, กรอง `&min_capacity=` ได้) | ทุกคนที่ login — เฉพาะห้องเปิดใช้งาน |
| POST | `/rooms` | room_staff, admin (`code`, `building`, `capacity`) |
| PUT | `/rooms/:roomId` | room_staff, admin (`building`, `capacity`, `is_active`) — แก้ `code` ไม่ได้ |
| DELETE | `/rooms/:roomId` | room_staff, admin — เฉพาะห้องที่ไม่เคยถูกใช้ ไม่งั้น 409 ให้ปิดใช้งานแทน |
| GET | `/rooms/:code/schedule?date=` | room_staff, academic_staff, system_admin, admin — ตารางรายวันเรียงตามเวลา มี `cancelled` |
| POST | `/room-bookings` | room_staff, admin (`room_code`, `booking_date`, `start_time`, `end_time`, `purpose`) |
| GET | `/room-bookings?date=` | room_staff, system_admin, admin |
| PATCH | `/room-bookings/:bookingId/cancel` | room_staff, admin — เปลี่ยน status เป็น cancelled (เก็บประวัติ) |

> path เดิม `/staff/rooms...` ถูกแทนที่ทั้งหมดแล้ว

### ฟีเจอร์ใหม่ 5 ต.ค. 2569 (branch `admin-tools`)
| Method | Endpoint | สิทธิ์ / หมายเหตุ |
|---|---|---|
| POST | `/register/verify` (7 ต.ค.) | **เปลี่ยน** — ต้องส่ง `email`, `code` และ `password` (รหัสผ่านที่ตั้งตอนสมัคร) · สมัครซ้ำด้วยอีเมลที่ยังไม่ยืนยัน = สมัครทับ (ไม่ตอบ 409 แล้ว) |
| POST | `/register` | **เปลี่ยน** — สร้างบัญชี `email_verified = 0` แล้วส่ง OTP 6 หลักทางอีเมล (ตอบ `needsVerification: true`) · อีเมลที่สมัครไว้แต่ยังไม่ยืนยัน → 409 `EMAIL_NOT_VERIFIED` |
| POST | `/register/verify` | สาธารณะ (`email`, `code`) — ผิดได้ 5 ครั้ง, หมดอายุ 10 นาที · ยืนยันแล้วถ้าเป็นอาจารย์จึงแจ้ง admin ให้อนุมัติ |
| POST | `/register/resend` | สาธารณะ (`email`) — ขอรหัสใหม่ได้ทุก 60 วินาที (rate limit 5 ครั้ง/ชม.) |
| POST | `/login` | **เปลี่ยน** — บัญชีที่ยังไม่ยืนยันอีเมล → 403 `EMAIL_NOT_VERIFIED` (หน้าเว็บพาไปกรอกรหัส) |
| GET | `/courses/:courseId/teachers` | ผู้สอนของวิชานั้น, academic_staff, system_admin, admin |
| POST | `/courses/:courseId/teachers` | เจ้าของวิชา, academic_staff, admin (`teacher_id`) — อาจารย์ต้องว่างทุกสัปดาห์ในเวลาเรียน · แจ้งอาจารย์ที่ถูกเพิ่ม |
| DELETE | `/courses/:courseId/teachers/:teacherId` | เจ้าของวิชา, academic_staff, admin — ลบเจ้าของวิชาไม่ได้ |
| POST | `/staff/courses/:courseId/emergency-cancel` | system_admin, admin (`cancel_date`, `reason` ≥ 10 ตัวอักษร) — แจ้งนักศึกษา + อาจารย์ทุกคน "แจ้งเตือนด่วน" · log ติดป้ายฉุกเฉิน · อาจารย์ undo ไม่ได้ |
| GET | `/audit-logs?from&to&q&emergency=1&before&limit` | admin, system_admin — อ่านอย่างเดียว, แบ่งหน้าด้วย `before` |
| GET | `/teacher/dashboard?from&to` | teacher — จำนวนคาบ, งด, ชดเชย, ฉุกเฉิน, สอบ ต่อวิชา + รายเดือน (รวมวิชาที่สอนร่วม) · ไม่ใส่ช่วง = 90 วันก่อน ถึง 30 วันหลังวันนี้ |
| GET | `/admin/dashboard?from&to` | admin, system_admin — ภาพรวมระบบ, ผู้ใช้แยก role, สถิติในช่วง, อาจารย์ที่งด/ชดเชยมากสุด, กิจกรรมล่าสุด |

### รายงานปัญหา (7 ต.ค. 2569)
| Method | Endpoint | สิทธิ์ / หมายเหตุ |
|---|---|---|
| POST | `/reports` | ทุก role (`category`, `title`, `detail`, `page`) — rate limit 10 ครั้ง/ชม. ต่อผู้ใช้ |
| GET | `/reports/me` | ทุก role — รายงานของตัวเอง 50 รายการล่าสุด พร้อมสถานะและคำตอบ |
| GET | `/reports?status=open\|in_progress\|resolved\|active` | admin, system_admin — รายการ + จำนวนแยกตามสถานะ |
| PATCH | `/reports/:reportId` | admin, system_admin (`status`, `admin_note`) — แจ้งผู้แจ้งในเมนูการแจ้งเตือน (ไม่ส่งอีเมล) |

`GET /admin/dashboard` คืน `reports: { open, inProgress, resolved, recent }` เพิ่ม → หน้าแรกของผู้ดูแลมีหัวข้อ "รายงานปัญหา" (จำนวนตามสถานะ + เรื่องที่ยังไม่แก้ไข) และแถบแจ้งเตือนเมื่อมีเรื่องใหม่

> "เทอม" = ช่วงวันที่ที่ผู้ใช้เลือกเอง (หน้าเว็บจำช่วงล่าสุดไว้ในเครื่อง) · งดที่มีชดเชยนับเป็น "ชดเชย" ไม่นับซ้ำเป็น "งด" · รายการที่ undo ถูกลบจึงไม่ถูกนับ

**สรุป:** JWT ครบทุก endpoint · ตัดออก 2 (`DELETE /courses/:courseId`, `PUT /courses/:courseId/reschedule`)

---

## 10. Logic สำคัญของระบบ

### Helper functions (อยู่ใน `src/services/` และ `src/utils/datetime.js`)
```javascript
// แปลง "HH:MM" เป็นนาที เพื่อเทียบเวลาแบบตัวเลข
function timeToMinutes(timeStr) { ... }

// แปลงวันที่ "YYYY-MM-DD" เป็นชื่อวัน เช่น "Monday"
function getDayOfWeekFromDate(dateStr) { ... }

// เช็ครูปแบบ HH:MM และเวลาเริ่มต้องก่อนเวลาจบ
function isValidTimeRange(startTime, endTime) { ... }

// หาวิชาของอาจารย์ที่เวลาทับกัน (ไม่นับวิชาตัวเอง)
function findTeacherClash(teacherId, dayOfWeek, startTime, endTime, excludeCourseId) { ... }

// นักศึกษาดูได้แค่ของตัวเอง, academic_staff/system_admin/admin ดูได้ทุกคน
function canViewStudent(user, studentId) { ... }
```

### สูตรเช็คช่วงเวลาทับกัน
```
วันเดียวกัน (toLowerCase) && start ใหม่ < end เดิม && end ใหม่ > start เดิม
```
(เทียบด้วย `timeToMinutes()` ทุกครั้ง ห้ามเทียบ string ตรง ๆ)

### จุดที่มีการเช็คชน
| ที่ไหน | เช็คกับอะไร |
|---|---|
| `POST /courses` | วิชาอื่นของอาจารย์คนเดียวกัน |
| `/enroll` | วิชาอื่นที่นักศึกษาคนนั้นลงไว้แล้ว |
| `/exams` (POST) | คาบเรียนปกติ (เทียบ day_of_week ของวันสอบ) + สอบอื่นวันเดียวกัน |
| `/move-once` | วิชาอื่นของอาจารย์เองในวันใหม่ + คาบเรียนปกติของนักศึกษาในวันใหม่ |

ทุกจุดที่รับเวลา (สร้างวิชา, reschedule, move-once, exams) เช็ค `isValidTimeRange()` ก่อน — รูปแบบต้องเป็น HH:MM และเวลาเริ่มต้องก่อนเวลาจบ

### เช็คห้องชน — `findRoomClash()`
ใช้ใน สร้างวิชา, move-once, เพิ่มสอบ, จองห้อง, ค้นห้องว่าง, undo งด/ชดเชย — เช็คกับ 4 อย่าง: คาบประจำ, สอบ, ชดเชย, การจองห้อง (เฉพาะ `status = 'active'`)
- ถ้าส่ง `room` มา ห้องต้องมีในตาราง `rooms` และ**เปิดใช้งาน** (`findActiveRoom()`, ไม่งั้น 400) · ไม่ส่ง = ใช้ห้องเดิมของวิชา (ยังเช็คว่าว่าง) · บันทึกเป็นรหัสตามที่อยู่ในตาราง rooms (พิมพ์ `a101` → เก็บ `A101`)
- move-once และสอบ ไม่นับคาบเรียนของวิชาตัวเอง (จัดสอบในห้อง/เวลาเรียนของวิชานั้นได้)
- วันที่วิชางดเรียน (`cancelled_classes`) ห้องของวิชานั้นนับว่าว่าง
- คาบประจำ (ทุกสัปดาห์) จะชนกับสอบ/ชดเชย/จอง**ในอนาคต**ที่ตรงวันในสัปดาห์นั้น

### 3 แบบของการเปลี่ยนตาราง
| แบบ | ผลต่อฐานข้อมูล | สัปดาห์ถัดไป |
|---|---|---|
| cancel-once | INSERT `cancelled_classes` (ไม่แตะ courses) | กลับปกติ |
| move-once | INSERT `cancelled_classes` + `makeup_classes` (ไม่แตะ courses) | กลับปกติ |

---

## 11. ระบบแจ้งเตือน (`notify.js`)

- `sendEmail()` — ส่งจริงผ่าน Gmail (nodemailer + App Password)
- `sendSMS()` — จำลอง: `console.log('📱 [จำลอง SMS] ...')` พร้อมสลับเป็น Twilio
- `notifyStudents(users, courseId, message)` — วนส่ง Email + SMS + บันทึกลง `notifications` (ใช้ส่งให้ admin/อาจารย์ได้ด้วย ไม่ใช่แค่นักศึกษา; `courseId` เป็น `null` ได้)

### จุดที่ส่งแจ้งเตือนอัตโนมัติ
- ยกเลิกการงดเรียน / ยกเลิกคาบชดเชย (กลับมาเรียนตามปกติ)
- รีเซ็ตรหัสผ่าน → แจ้งเจ้าของบัญชี (ไม่ส่งรหัสผ่านในข้อความ)
- ประกาศจาก admin / system_admin
- ยกเลิกเรียน 1 ครั้ง
- ย้ายชดเชย 1 ครั้ง
- เพิ่ม/ยกเลิกสอบนอกเวลา
- อาจารย์สมัครใหม่ → แจ้ง admin ทุกคน
- admin อนุมัติ/ปฏิเสธ → แจ้งอาจารย์

---

## 12. ระบบความปลอดภัย (JWT)

- `/register` สมัครเองได้แค่ student / teacher — role อื่นต้องให้ admin สร้างผ่าน `POST /admin/users` (admin คนแรกใช้ `npm run create-admin`)
- `/login` ออก token ฝัง `{ id, role, sessionStart }` เซ็นด้วย `JWT_SECRET` (ฟังก์ชัน `issueToken()`)
- **การหมดอายุล็อกอิน** (3 ชั้น)
  | ชั้น | ค่าเริ่มต้น | ตั้งค่า | ทำงานที่ |
  |---|---|---|---|
  | token อายุสั้น | 1 ชั่วโมง | env `JWT_EXPIRES_IN` | server |
  | ต่ออายุอัตโนมัติ (`POST /auth/refresh`) ระหว่างใช้งาน แต่ไม่เกินเวลาสูงสุดนับจากล็อกอิน | 12 ชั่วโมง | env `SESSION_MAX_HOURS` | server (code `SESSION_MAX`) |
  | ไม่มีการใช้งาน → ออกจากระบบ (เตือนก่อน 2 นาที, นับร่วมทุกแท็บ) | 30 นาที | `IDLE_LIMIT_MS` ใน `public/app.js` | หน้าเว็บ |
  - ออกจากระบบแล้วหน้า login บอกเหตุผล · ออกจากแท็บหนึ่ง แท็บอื่นออกตาม
  - **ออกจากระบบแล้วตัด token ทันที** (5 ต.ค. 2569): ล็อกอินสร้างแถวใน `user_sessions` และฝัง `sid` ใน token · `POST /auth/logout` ลบแถวนั้น → token เดิม (รวมตัวที่ต่ออายุแล้ว) ได้ 401 `SESSION_REVOKED` · เครื่องอื่นของผู้ใช้คนเดียวกันไม่โดน · หน้าเว็บเรียกให้เองตอนกดออก/ไม่ได้ใช้งาน 30 นาที · token รุ่นเก่าที่ไม่มี `sid` ต้องล็อกอินใหม่ 1 ครั้ง
- `auth.js`
  - `verifyToken` — อ่าน `Authorization: Bearer <token>` → ถอดรหัส → **เช็คบัญชีในฐานข้อมูลทุกครั้ง** (ถูกลบ/ไม่ active → 401 `ACCOUNT_DISABLED` ทันที) → เก็บใน `req.user` โดยใช้ role ล่าสุดจากฐานข้อมูล (เปลี่ยน role มีผลทันที) · token หมดอายุ → 401 `TOKEN_EXPIRED`
  - `requireRole(...roles)` — บล็อก role ที่ไม่อยู่ในรายการ (403)
- Endpoint ที่แก้แล้วใช้ `req.user.id` แทนการรับ `teacher_id`/`admin_id` จาก body/query
- รหัสผ่านเข้ารหัส bcrypt
- บัญชี `pending`/`rejected` ล็อกอินไม่ได้

### ปิดช่องโหว่จากการตรวจความปลอดภัย (7 ต.ค. 2569)
| เรื่อง | แก้อย่างไร |
|---|---|
| ไลบรารีมีช่องโหว่ (nodemailer high, proxy-addr critical, qs moderate) | อัปเดต nodemailer 9 → 10 (ต้อง Node 20+) และ `npm audit fix` → `npm audit --omit=dev` เหลือ 0 |
| รหัสผ่านอ่อน (สมัครไม่มีขั้นต่ำ / ที่อื่น 4 ตัว) | กติกาเดียวทุกจุดใน `src/utils/password.js`: อย่างน้อย 8 ตัว ไม่เกิน 72 ไบต์ (ขีดจำกัดของ bcrypt) — ใช้กับสมัคร, เปลี่ยนรหัส, รีเซ็ต, admin สร้างบัญชี, `create-admin` |
| เปลี่ยน/รีเซ็ตรหัสผ่านแล้ว session เดิมยังใช้ได้ | `PATCH /me/password` ลบ session อื่นทั้งหมด (เครื่องนี้ใช้ต่อได้) · รีเซ็ตโดยผู้ดูแลลบทุก session ของบัญชีนั้น → 401 `SESSION_REVOKED` |
| ไม่มี security headers | `src/middleware/security-headers.js`: CSP (`script-src 'self'`, `frame-ancestors 'none'`), X-Frame-Options, nosniff, Referrer-Policy, Permissions-Policy, COOP, HSTS (เฉพาะเมื่อเข้าผ่าน HTTPS) · ปิด `X-Powered-By` · ย้ายสคริปต์ตั้งธีมใน `index.html` ไปไฟล์ `public/js/theme-init.js` |
| จองอีเมลคนอื่นไว้ก่อน แล้วรอเจ้าของยืนยัน OTP ให้ | สมัครทับอีเมลที่ยังไม่ยืนยันได้ (ไม่ตอบ 409 แล้ว) · `POST /register/verify` ต้องส่ง `password` ด้วย ผิดรหัส OTP หรือรหัสผ่านนับเป็น 1 ครั้ง · สมัครทับภายใน 60 วินาทีไม่ส่งอีเมลซ้ำ |
| ข้อความล็อกอินบอกว่ามีอีเมลนี้หรือไม่ | ตอบ "อีเมลหรือรหัสผ่านไม่ถูกต้อง" ทั้งสองกรณี และเทียบรหัสกับ hash หลอกเมื่อไม่พบอีเมล ให้เวลาตอบเท่ากัน |

ชุดทดสอบ: `tests/security.test.js` + กรณีจองอีเมลใน `tests/features.test.js`

---

## 13. ประวัติ Bug ที่เจอและแก้แล้ว

| # | อาการ | สาเหตุ | วิธีแก้ |
|---|---|---|---|
| 1 | `Cannot GET /` | ลบ route หน้าแรกออก | ไม่ใช่ bug — ใช้ Postman ยิง POST |
| 2 | `ECONNREFUSED` | ลืมรัน server | รัน `npx nodemon server.js` |
| 3 | ย้าย friday → Friday ไม่เจอชน | `===` แยกตัวพิมพ์เล็ก-ใหญ่ | ใช้ `.toLowerCase()` |
| 4 | "7:00" กับ "12:00" ไม่เจอชน | เทียบเวลาแบบ string | `timeToMinutes()` |
| 5 | ส่งอีเมลไป `undefined` | query นักศึกษาไม่ได้ SELECT email/phone | เพิ่ม `users.email, users.phone` |
| 6 | สมัคร admin ขึ้น "อีเมลถูกใช้แล้ว" | `db.js` แก้แล้วแต่ `schedule.db` ยังใช้ CHECK เก่า + catch ดักทุก error | ลบ db สร้างใหม่ |
| 7 | `verifyToken has already been declared` | วางโค้ดซ้ำใน `auth.js` | ลบให้เหลือชุดเดียว |
| 8 | `Cannot find module index.js` | พิมพ์ `node .` | ใช้ `npx nodemon server.js` |
| 9 | ย้ายไปวันซ้ำได้ | ยังไม่มีนักศึกษาลงทะเบียน | ไม่ใช่ bug |
| 10 | `/admin/users` 403 ทั้งที่แนบ token | endpoint ยังไม่ได้แก้เป็น JWT | แก้เป็น JWT |
| 11 | อาจารย์สมัครสำเร็จแต่ขึ้น "อีเมลถูกใช้แล้ว" | `notifications.course_id NOT NULL` แต่ส่ง `null` → insert log พัง → catch แสดง error ผิด | ลบ `NOT NULL` + แยก try/catch การแจ้งเตือนออกจากการสมัคร |
| 12 | ลบผู้ใช้ที่เคยลงทะเบียน/ได้รับแจ้งเตือนไม่ได้ (`FOREIGN KEY constraint failed`) | `notifications`/`enrollments` ยังอ้างถึงผู้ใช้ | ลบข้อมูลที่ผูกอยู่ก่อนใน transaction + ห้ามลบตัวเอง/อาจารย์ที่ยังมีวิชา |
| 13 | ลบวิชาที่เคยส่งแจ้งเตือนไม่ได้ | `notifications` ยังอ้างถึง `course_id` | ตั้ง `course_id = NULL` (เก็บประวัติ) ใน transaction |
| 14 | ใครก็สมัครเป็น admin / staff ได้ | `/register` รับ role อะไรก็ได้ | จำกัด student/teacher + `create-admin.js` + `POST /admin/users` |
| 15 | เบอร์โทรซ้ำได้ + catch ตอบ "อีเมลถูกใช้แล้ว" ทุกกรณี | ไม่มี UNIQUE + catch ก้อนเดียว | `phone TEXT UNIQUE` + เช็คซ้ำก่อน insert + catch ตอบ 500 พร้อม log |
| 16 | อาจารย์มีวิชาเวลาซ้อนกันเองได้ | เช็คชนแค่กับตารางนักศึกษา | `findTeacherClash()` ใน create / reschedule / move-once |
| 17 | ใส่เวลาเริ่ม ≥ เวลาจบได้ | ไม่ตรวจรูปแบบเวลา | `isValidTimeRange()` ใน 4 endpoint |
| 18 | approve/reject คนที่ไม่ได้ pending ได้ + อีเมลพังแล้ว request พัง | ไม่เช็ค status + ไม่มี try/catch | เช็ค `pending` + try/catch แยก |
| 19 | กดงดเรียน/ชดเชยพลาดแล้วแก้กลับไม่ได้ | ไม่มี undo | `DELETE /courses/:id/cancel-once/:cancelId`, `DELETE /courses/:id/makeup/:makeupId` — เฉพาะที่ยังไม่ถึงวัน, เช็คห้องว่างก่อนคืนคาบ (ชดเชยใช้ transaction ย้อนกลับถ้าห้องไม่ว่าง), แจ้งนักศึกษา |
| 20 | รับวันที่ผิดรูปแบบ / ผ่านไปแล้ว / ไม่ตรงวันเรียน | ไม่ตรวจวันที่ | `isValidDate()`, `checkUpcomingDate()` ใน cancel-once, move-once, exams, จองห้อง + วันงด/วันเดิมต้องตรงวันเรียนของวิชา + ห้ามงดวันเดิมซ้ำ · `getDayOfWeekFromDate` อ่านเป็นเวลาท้องถิ่น |
| 21 | system_admin ไม่มีเครื่องมือ | ยังไม่มี endpoint | ดูผู้ใช้ (อ่านอย่างเดียว), รีเซ็ตรหัสผ่าน (ยกเว้น admin), ส่งประกาศ |
| 22 | เปลี่ยน/รีเซ็ตรหัสผ่านไม่ได้ | ยังไม่มี endpoint | `PATCH /me/password` (ทุก role), `PATCH /admin/users/:id/password` (admin, system_admin) |

**บทเรียน:** อย่าใช้ catch เดียวแปะ error message เดียวกับทุกกรณี — ซ่อนสาเหตุจริง

---

## 14. ปัญหาที่ค้างอยู่ (คิวรอแก้)

| # | ปัญหา | ความสำคัญ |
|---|---|---|
| - | ไม่มีปัญหาค้าง | |

> ข้อที่แก้แล้ว (อาจารย์สอนซ้อนเวลา, สมัครเป็น admin ได้, staff สร้างบัญชีอาจารย์, try/catch approve/reject, เบอร์ซ้ำ) ย้ายไปอยู่ในข้อ 13 แล้ว · ห้องเรียนชนกัน แก้แล้วด้วยระบบห้องเรียน · undo / ตรวจวันที่ / system_admin / รหัสผ่าน แก้แล้ว (ข้อ 13 #19-22)

---

## 15. ฟีเจอร์ที่วางแผนไว้ (ยังไม่ทำ)

1. ~~JWT ให้ครบ 7 endpoint ที่เหลือ~~ ✅ เสร็จแล้ว
2. ~~Refresh Token / Session timeout~~ ✅ เสร็จแล้ว (ดูข้อ 12)
3. ~~Rate Limiting~~ ✅ เสร็จแล้ว (`rate-limit.js` — login ผิด 5 ครั้ง/15 นาที ต่อบัญชี, 20 ครั้ง/15 นาที ต่อ IP, สมัคร 5 ครั้ง/ชม., เปลี่ยนรหัสผ่านผิด 5 ครั้ง/15 นาที, API 300 ครั้ง/นาที)
4. ~~Verification/OTP ยืนยันอีเมล~~ ✅ เสร็จแล้ว (ทุกคนที่สมัครเอง) — OTP ทางเบอร์ยังไม่ทำ
5. ~~room_staff — ตาราง `rooms` + endpoint จัดการห้อง~~ ✅ เสร็จแล้ว (ดูข้อ 9)
6. ~~เช็คห้องชน + ยกเลิกการจองห้อง~~ ✅ เสร็จแล้ว + ค้นห้องว่าง `GET /rooms/available`
7. ~~ระบบสอนร่วม (`course_teachers`)~~ ✅ เสร็จแล้ว — เพิ่ม/ลบได้: เจ้าของวิชา + academic_staff + admin
8. ~~Break-glass~~ ✅ เสร็จแล้ว (system_admin + admin)
9. ~~Audit Log~~ ✅ เสร็จแล้ว (admin + system_admin อ่านอย่างเดียว)
10. ~~Dashboard อาจารย์ + Dashboard admin~~ ✅ เสร็จแล้ว (การ์ดตัวเลข + กราฟรายเดือน + ดูเป็นตาราง)
11. แจ้งเตือนผ่าน LINE — เพิ่ม `line_user_id` ใน users + `sendLine()`
12. SMS จริงผ่าน Twilio (เมื่อมีงบ)
13. ~~**Frontend** — แยกหน้าตาม role~~ ✅ เสร็จแล้ว (Bootstrap 5 + ธีมมืด/สว่าง + รองรับมือถือ) — ยังต้องทดสอบคลิกจริงในเบราว์เซอร์ครบทุก role

---

## 16. แผน Deploy ขึ้นใช้งานจริง

1. ทำ JWT ให้ครบ + แก้ปัญหาในคิว
2. ~~**ย้ายฐานข้อมูลไป PostgreSQL**~~ ✅ เสร็จแล้ว (branch `postgres`, ทดสอบ 200 เคสผ่าน) — เหตุผล: SQLite บน hosting ฟรีมักรีเซ็ตไฟล์ทุกครั้งที่ deploy/restart ข้อมูลหาย และรองรับผู้ใช้พร้อมกันได้จำกัด
   - ทางเลือกสำรอง: SQLite + Persistent Volume บน Railway (ไม่ต้องแก้โค้ด)
3. ~~สร้าง `.gitignore` แล้วอัปขึ้น GitHub~~ ✅ https://github.com/BiscuitsCaramail/class-schedule (private)
4. Deploy ผ่าน **Railway** (แนะนำ) หรือ Render — เชื่อม GitHub repo
5. ตั้ง Environment Variables บนเว็บ hosting: `JWT_SECRET`, `GMAIL_USER`, `GMAIL_APP_PASSWORD`, `DATABASE_URL` (Railway ใส่ให้เองถ้าเพิ่ม Postgres ในโปรเจคเดียวกัน) · ไม่บังคับ: `JWT_EXPIRES_IN` (ค่าเริ่มต้น `1h`), `SESSION_MAX_HOURS` (ค่าเริ่มต้น `12`)
6. ทดสอบบน URL จริง

---

## 17. เอกสารออกแบบที่ทำแล้ว

| ไฟล์ / เอกสาร | เนื้อหา |
|---|---|
| ER Diagram (แสดงในแชท) | 7 ตาราง + ความสัมพันธ์ (ยังไม่มีคอลัมน์ `status` — ควรอัปเดต) |
| `design-spec.html` | Sitemap (4 กลุ่มผู้ใช้), User Flow แบบ flowchart (นักศึกษาลงทะเบียน, อาจารย์ย้ายวัน, staff จองห้อง, admin จัดการผู้ใช้) พร้อม Entry Point / Steps / Decision / Goal, Wireframe 4 หน้า |
| `project-summary.md` | สรุปโปรเจครอบก่อน (endpoint, database, roles) |
| `system-summary.md` | สรุปทำแล้ว/จะทำ + ตารางสิทธิ์ 6 role |
| `system-overview.md` | คำอธิบายความสามารถของระบบแบบเนื้อความ |
| `project-full-summary.md` | **ไฟล์นี้** — สรุปทุกอย่างฉบับสมบูรณ์ (บันทึกการพัฒนา) |
| `system-design.md` | เอกสารออกแบบสำหรับรายงาน: สรุประบบ, สิทธิ์, Sitemap, User Flow, Activity Diagram, ER Diagram 13 ตาราง (Mermaid) — **แทน Sitemap/User Flow ใน `design-spec.html` ที่ล้าสมัยแล้ว** |

> ⚠️ Sitemap/User Flow/Wireframe ยังเป็นเวอร์ชันก่อนแยก 6 role และก่อนระบบอนุมัติอาจารย์ — ต้องอัปเดตตอนออกแบบ frontend

---

## 18. วิธีทดสอบด้วย Postman + ชุดข้อมูลทดสอบ

### วิธีแนบ token
1. `POST /login` → ก็อป `token`
2. แท็บ **Headers** → Key: `Authorization` · Value: `Bearer <token>`
3. Body: raw + JSON (endpoint ที่แก้แล้ว **ไม่ต้องใส่** `teacher_id`/`admin_id`)

### ลำดับนำเข้าข้อมูลหลังล้างฐานข้อมูล
0. ล้างฐานข้อมูล: ลบตารางทั้งหมดใน Postgres (หรือสร้าง database ใหม่) → `npm run db:init`
1. `npm run create-admin -- "แอดมิน" admin@example.com admin123` → login เก็บ `<TOKEN_ADMIN>`
2. `POST /admin/users` (ใช้ `<TOKEN_ADMIN>`) สร้าง academic_staff (`academic@example.com` / `1234`) → login เก็บ `<TOKEN_STAFF>`
3. สร้าง teacher ได้ 2 ทาง:
   - `POST /admin/users` ด้วย `<TOKEN_STAFF>` role `teacher` → ใช้งานได้ทันที
   - หรือ `POST /register` role `teacher` (`somchai@example.com` / `1234`) → pending → `PATCH /admin/users/:id/approve`
4. login อาจารย์ เก็บ `<TOKEN_TEACHER>`
4.5 ห้องเริ่มต้น: `npm run seed:rooms` (A101, A102, B203, B205, C301, D101, Hall A — รันซ้ำได้) หรือ `POST /admin/users` สร้าง room_staff → login เก็บ `<TOKEN_ROOM>` → `POST /rooms` body `{ "code": "A101", "building": "อาคาร A", "capacity": 40 }` (ต้องมีห้องก่อนสร้างวิชาที่ระบุห้อง) — ชุดทดสอบละเอียดดู `room-staff.md` ส่วนที่ 5 (ข้าม 5.4 / 5.8 ที่ใช้ reschedule)
5. สร้างวิชา 2 วิชา (คณิตศาสตร์พื้นฐาน Mon 09:00-11:00 A101 · ฟิสิกส์ 1 Wed 13:00-15:00 B203)
6. `POST /register` นักศึกษา 2 คน (`b@example.com`, `c@example.com`) → login เก็บ `<TOKEN_STUDENT>`
7. `POST /enroll` ด้วย `<TOKEN_STUDENT>` body `{ "course_id": 1 }` (ไม่ต้องส่ง `student_id`)

### ข้อควรจำ
- แก้ `CREATE TABLE` ใน `db.js` แล้ว ตารางที่มีอยู่แล้วจะไม่เปลี่ยนเอง (`IF NOT EXISTS`) ต้อง `ALTER TABLE` หรือล้างฐานข้อมูลใหม่
- ผลลัพธ์ใน Postman อาจค้างจาก request ก่อน — กด Send ใหม่ทุกครั้ง
- ช่อง URL ห้ามมีคำว่า `GET`/`POST` ปน
- เลือก method ให้ถูก (สร้างสอบ = POST, ดูสอบ = GET)

---

## 19. ลำดับงานถัดไป

```
✅ 1–4. JWT ครบทุก endpoint (กลุ่ม B, C, D)
✅ 5.   แก้คิวปัญหา 7 บัค (bug-fixes.md) — ทดสอบผ่านแล้ว
▶ 6.   ฟีเจอร์ใหม่ตามแผน (#15)
       ✅ ระบบห้องเรียน + room_staff + เช็คห้องชน (เปลี่ยนเป็นแบบ room-staff.md: /rooms, is_active, ยกเลิกจองเก็บประวัติ)
       ✅ หน้าเว็บทุก role (public/index.html, app.js, style.css) + ตารางรายสัปดาห์แสดงงด/ชดเชย/สอบ
       ✅ undo งด/ชดเชย, ตรวจวันที่, system_admin, เปลี่ยน/รีเซ็ตรหัสผ่าน, นำย้ายถาวรออก
       ✅ Rate Limiting ✅ ย้ายไป PostgreSQL (Supabase)
       ✅ สอนร่วม · Dashboard อาจารย์/admin · Audit Log · Break-glass · OTP ยืนยันอีเมล (merge เข้า main + push แล้ว `dab9f2a`)
       ✅ ออกจากระบบแล้วตัด token ทันที (`user_sessions`, push แล้ว `8b0db48`) — ทดสอบอัตโนมัติรวม 334 เคสผ่าน
       ✅ เอกสารออกแบบ `system-design.md` (สรุประบบ, Sitemap, User Flow 8 เรื่อง, Activity Diagram 7 เรื่อง, ER Diagram — Mermaid)
       ▶ ผู้พัฒนาทดสอบคลิกจริงในเบราว์เซอร์
       ⏸ Deploy (Railway) — ผู้พัฒนาขอเลื่อนไว้ก่อน (ยังปรับปรุงระบบอยู่) → แจ้งเตือน LINE (Messaging API) หลัง deploy
  7.   ออกแบบ + พัฒนา Frontend
  ✅   ย้ายไป PostgreSQL (branch postgres) · GitHub
  8.   Deploy (Railway: web service + PostgreSQL)
```
