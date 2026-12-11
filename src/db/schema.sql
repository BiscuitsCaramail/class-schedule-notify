-- โครงสร้างฐานข้อมูลทั้งหมด (PostgreSQL)
-- รันทุกครั้งที่ server เปิด: ใช้ IF NOT EXISTS / ADD COLUMN IF NOT EXISTS จึงรันซ้ำได้ ข้อมูลเดิมไม่หาย
-- แก้โครงสร้างตารางที่มีอยู่แล้ว ให้เพิ่มคำสั่ง ALTER TABLE ... IF NOT EXISTS ต่อท้าย (แก้ CREATE TABLE เฉย ๆ ไม่มีผลกับตารางเดิม)

CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  phone TEXT UNIQUE,
  password TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('student', 'teacher', 'academic_staff', 'room_staff', 'system_admin', 'admin')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'pending', 'rejected'))
);

CREATE TABLE IF NOT EXISTS courses (
  id SERIAL PRIMARY KEY,
  course_name TEXT NOT NULL,
  teacher_id INTEGER NOT NULL REFERENCES users(id),
  day_of_week TEXT NOT NULL,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  room TEXT
);

CREATE TABLE IF NOT EXISTS enrollments (
  id SERIAL PRIMARY KEY,
  student_id INTEGER NOT NULL REFERENCES users(id),
  course_id INTEGER NOT NULL REFERENCES courses(id)
);

-- sent_at เก็บเป็นข้อความเวลา UTC "YYYY-MM-DD HH:MM:SS" (รูปแบบเดียวกับที่หน้าเว็บอ่าน)
CREATE TABLE IF NOT EXISTS notifications (
  id SERIAL PRIMARY KEY,
  student_id INTEGER NOT NULL REFERENCES users(id),
  course_id INTEGER REFERENCES courses(id),
  message TEXT NOT NULL,
  sent_at TEXT DEFAULT to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')
);

-- สอบนอกเวลา
CREATE TABLE IF NOT EXISTS exams (
  id SERIAL PRIMARY KEY,
  course_id INTEGER NOT NULL REFERENCES courses(id),
  exam_date TEXT NOT NULL,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  room TEXT,
  note TEXT
);

-- งดเรียนครั้งเดียว
CREATE TABLE IF NOT EXISTS cancelled_classes (
  id SERIAL PRIMARY KEY,
  course_id INTEGER NOT NULL REFERENCES courses(id),
  cancel_date TEXT NOT NULL,
  reason TEXT
);

-- คาบสอนชดเชย (ย้ายครั้งเดียว)
CREATE TABLE IF NOT EXISTS makeup_classes (
  id SERIAL PRIMARY KEY,
  course_id INTEGER NOT NULL REFERENCES courses(id),
  original_date TEXT NOT NULL,
  new_date TEXT NOT NULL,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  room TEXT,
  reason TEXT
);

-- ห้องเรียน (room_staff / admin จัดการ) — รหัสห้องไม่สนตัวพิมพ์เล็ก-ใหญ่ (unique index บน LOWER(code))
CREATE TABLE IF NOT EXISTS rooms (
  id SERIAL PRIMARY KEY,
  code TEXT NOT NULL,
  building TEXT,
  capacity INTEGER,
  is_active INTEGER NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX IF NOT EXISTS rooms_code_lower_idx ON rooms (LOWER(code));

-- การจองห้องครั้งเดียว — ยกเลิกแล้วเปลี่ยน status ไม่ลบทิ้ง
CREATE TABLE IF NOT EXISTS room_bookings (
  id SERIAL PRIMARY KEY,
  room_code TEXT NOT NULL,
  booked_by INTEGER REFERENCES users(id),
  booking_date TEXT NOT NULL,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  purpose TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'cancelled')),
  created_at TEXT DEFAULT to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')
);

-- ผู้สอนร่วม (เจ้าของวิชาอยู่ที่ courses.teacher_id, ตารางนี้เก็บเฉพาะผู้สอนร่วม)
CREATE TABLE IF NOT EXISTS course_teachers (
  course_id INTEGER NOT NULL REFERENCES courses(id),
  teacher_id INTEGER NOT NULL REFERENCES users(id),
  added_at TEXT DEFAULT to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'),
  PRIMARY KEY (course_id, teacher_id)
);

-- Audit Log: ใครทำอะไร เมื่อไหร่ (ไม่ผูก FK กับ users เพื่อให้ log อยู่ครบแม้ผู้ใช้ถูกลบ)
CREATE TABLE IF NOT EXISTS audit_logs (
  id SERIAL PRIMARY KEY,
  user_id INTEGER,
  user_name TEXT,
  user_role TEXT,
  action TEXT NOT NULL,
  method TEXT,
  path TEXT,
  target_id TEXT,
  details TEXT,
  status INTEGER,
  ip TEXT,
  emergency INTEGER NOT NULL DEFAULT 0,
  created_at TEXT DEFAULT to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')
);
CREATE INDEX IF NOT EXISTS audit_logs_created_idx ON audit_logs (id DESC);

-- OTP ยืนยันอีเมลตอนสมัคร (เก็บรหัสแบบ hash, เวลาเป็นมิลลิวินาที)
CREATE TABLE IF NOT EXISTS email_otps (
  user_id INTEGER PRIMARY KEY REFERENCES users(id),
  code_hash TEXT NOT NULL,
  expires_at BIGINT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  sent_at BIGINT NOT NULL
);

-- ประวัติการส่งอีเมลรหัสยืนยัน ใช้นับโควตา (ต่ออีเมล / ทั้งระบบต่อชั่วโมง / ต่อวัน) — เวลาเป็นมิลลิวินาที
-- เก็บในฐานข้อมูลแทนหน่วยความจำ เพราะ server ที่ hosting แผนฟรีหลับ/รีสตาร์ทบ่อย ตัวนับในหน่วยความจำจะเริ่มใหม่ทุกครั้ง
-- ไม่ผูก user_id (สมัครด้วยอีเมลที่ยังไม่มีบัญชีก็นับ) · คอลัมน์ email เก็บ "key นับโควตา" (emailQuotaKey: ตัด +tag / จุดของ gmail) ไม่ใช่อีเมลจริง
-- แถวเก่ากว่า 1 วันถูกลบทุกครั้งที่จองโควตา และ cleanup ลบทุกชั่วโมง (ข้อมูลไม่ค้างเกินราว 25 ชม.)
CREATE TABLE IF NOT EXISTS otp_sends (
  id SERIAL PRIMARY KEY,
  email TEXT NOT NULL,
  sent_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS otp_sends_email_idx ON otp_sends (email, sent_at);
CREATE INDEX IF NOT EXISTS otp_sends_sent_idx ON otp_sends (sent_at);

-- session การล็อกอิน: token ฝังเลข session ไว้ ออกจากระบบ = ลบแถว -> token นั้นใช้ไม่ได้ทันที
-- (เวลาเป็นวินาที, expires_at = เวลาล็อกอิน + SESSION_MAX_HOURS)
CREATE TABLE IF NOT EXISTS user_sessions (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  created_at BIGINT NOT NULL,
  expires_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS user_sessions_user_idx ON user_sessions (user_id);

-- คอลัมน์ที่เพิ่มทีหลัง (ADD COLUMN IF NOT EXISTS = ฐานข้อมูลเดิมไม่ต้องล้าง)
-- บัญชีเดิมทั้งหมดถือว่ายืนยันอีเมลแล้ว (DEFAULT 1) — สมัครเองใหม่จะตั้งเป็น 0
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified INTEGER NOT NULL DEFAULT 1;
-- งดเรียนที่ผู้ดูแลระบบสั่งกรณีฉุกเฉิน (break-glass)
ALTER TABLE cancelled_classes ADD COLUMN IF NOT EXISTS emergency INTEGER NOT NULL DEFAULT 0;
ALTER TABLE cancelled_classes ADD COLUMN IF NOT EXISTS cancelled_by INTEGER;

-- รายงานปัญหาจากผู้ใช้ (ทุก role แจ้งได้ / admin, system_admin ดูและอัปเดตสถานะ)
-- ไม่ผูก FK กับ users และเก็บชื่อ/role ตอนแจ้งไว้ เพื่อให้รายงานอยู่ครบแม้ผู้ใช้ถูกลบ
CREATE TABLE IF NOT EXISTS problem_reports (
  id SERIAL PRIMARY KEY,
  user_id INTEGER,
  user_name TEXT,
  user_role TEXT,
  category TEXT NOT NULL CHECK (category IN ('bug', 'schedule', 'room', 'account', 'other')),
  title TEXT NOT NULL,
  detail TEXT NOT NULL,
  page TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'resolved')),
  admin_note TEXT,
  handled_by_name TEXT,
  created_at TEXT DEFAULT to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'),
  updated_at TEXT
);
CREATE INDEX IF NOT EXISTS problem_reports_status_idx ON problem_reports (status, id DESC);
CREATE INDEX IF NOT EXISTS problem_reports_user_idx ON problem_reports (user_id);

-- Row Level Security: ปิดทางเข้าข้อมูลจากช่องทางอื่นนอกจากตัวระบบ (เช่น API สาธารณะของ Supabase ที่ใช้ role anon)
-- เปิด RLS โดยไม่สร้าง policy = role อื่นอ่าน/เขียนไม่ได้เลย · ตัวระบบไม่กระทบ เพราะต่อด้วยเจ้าของตาราง
-- (Docker / PostgreSQL ทั่วไป) หรือ role ที่ข้าม RLS ได้ (postgres ของ Supabase) — สร้างตารางใหม่ให้เพิ่มบรรทัดที่นี่ด้วย
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE courses ENABLE ROW LEVEL SECURITY;
ALTER TABLE enrollments ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE exams ENABLE ROW LEVEL SECURITY;
ALTER TABLE cancelled_classes ENABLE ROW LEVEL SECURITY;
ALTER TABLE makeup_classes ENABLE ROW LEVEL SECURITY;
ALTER TABLE rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE room_bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE course_teachers ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE email_otps ENABLE ROW LEVEL SECURITY;
ALTER TABLE otp_sends ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE problem_reports ENABLE ROW LEVEL SECURITY;

-- กันข้อมูลซ้ำเมื่อมีคำขอเข้ามาพร้อมกัน (กดซ้ำ / เน็ตช้า) — เช็คในโค้ดอย่างเดียวไม่พอ ต้องให้ฐานข้อมูลบังคับ
-- ลบแถวซ้ำที่อาจเกิดไปแล้วก่อน (เก็บแถวแรก) แล้วสร้าง unique index · รันซ้ำได้
DELETE FROM enrollments a USING enrollments b
  WHERE a.student_id = b.student_id AND a.course_id = b.course_id AND a.id > b.id;
CREATE UNIQUE INDEX IF NOT EXISTS enrollments_student_course_idx ON enrollments (student_id, course_id);
DELETE FROM cancelled_classes a USING cancelled_classes b
  WHERE a.course_id = b.course_id AND a.cancel_date = b.cancel_date AND a.id > b.id;
CREATE UNIQUE INDEX IF NOT EXISTS cancelled_classes_course_date_idx ON cancelled_classes (course_id, cancel_date);
DELETE FROM makeup_classes a USING makeup_classes b
  WHERE a.course_id = b.course_id AND a.original_date = b.original_date AND a.id > b.id;
CREATE UNIQUE INDEX IF NOT EXISTS makeup_classes_course_original_idx ON makeup_classes (course_id, original_date);

-- อีเมลไม่สนตัวพิมพ์เล็ก-ใหญ่ (A@x.com = a@x.com): เก็บเป็นตัวพิมพ์เล็ก + unique บน LOWER(email)
-- ถ้ามีบัญชีที่อีเมลซ้ำกันแบบไม่สนตัวพิมพ์อยู่แล้ว จะข้ามไว้ก่อน (ห้ามลบบัญชีอัตโนมัติ) — แอดมินต้องลบบัญชีที่ซ้ำเอง
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM users GROUP BY LOWER(TRIM(email)) HAVING COUNT(*) > 1) THEN
    RAISE WARNING 'users: มีอีเมลซ้ำกันเมื่อไม่สนตัวพิมพ์เล็ก-ใหญ่ ยังไม่สร้าง unique index (ลบบัญชีที่ซ้ำก่อน)';
  ELSE
    UPDATE users SET email = LOWER(TRIM(email)) WHERE email <> LOWER(TRIM(email));
    CREATE UNIQUE INDEX IF NOT EXISTS users_email_lower_idx ON users (LOWER(email));
  END IF;
END $$;

-- เบอร์ที่ผู้สมัครขอใช้ แต่ยังค้างอยู่ในบัญชีอื่นที่สมัครไว้แล้วไม่ยืนยันอีเมล
-- ตอนสมัครไม่แย่งเบอร์ (กันคนอื่นสมัครด้วยเบอร์เรา แล้วดึงเบอร์ไปจากบัญชีที่เจ้าของกำลังจะยืนยัน)
-- ยืนยันอีเมลสำเร็จแล้วค่อยย้ายเบอร์มา (routes/auth.js) · ไม่ส่งออกทาง API
ALTER TABLE users ADD COLUMN IF NOT EXISTS pending_phone TEXT;

-- การแจ้งเตือน: สถานะอ่านแล้ว (ตัวเลขข้างเมนู) + ประเภทและวันที่ที่มีผล (หน้าเว็บแสดงไอคอน/สี และพาไปสัปดาห์นั้นในตาราง)
-- kind: cancel / makeup / exam / exam_cancel / restore / room / course · ว่าง = ประกาศหรือข้อความทั่วไป
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS read_at TEXT;
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS kind TEXT;
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS ref_date TEXT;
-- นับที่ยังไม่อ่านทุกครั้งที่เปิดหน้าเว็บ — index เฉพาะแถวที่ยังไม่อ่าน (เล็กเสมอ)
CREATE INDEX IF NOT EXISTS notifications_unread_idx ON notifications (student_id) WHERE read_at IS NULL;
