// ================= ตรวจข้อมูลที่ส่งเข้ามา (ใช้ทุกคำขอ) =================
// - body ต้องเป็นค่าธรรมดา (ข้อความ ตัวเลข true/false null) ไม่มี endpoint ไหนรับ object/array ซ้อน
//   (เดิมส่ง {course_id: [1]} มา -> ฐานข้อมูล error -> 500)
// - ความยาวข้อความไม่เกินที่กำหนด (กันข้อมูลยาวผิดปกติ เช่น ชื่อ 30,000 ตัว)
// - รหัส (id) ใน URL ต้องเป็นจำนวนเต็มบวก (เดิม /courses/abc/... -> 500)

// ความยาวสูงสุดต่อช่อง (ตัวอักษร) — ช่องที่ไม่อยู่ในรายการใช้ DEFAULT_MAX
const LIMITS = {
  name: [100, 'ชื่อ'],
  email: [254, 'อีเมล'],
  phone: [20, 'เบอร์โทร'],
  course_name: [200, 'ชื่อวิชา'],
  reason: [500, 'เหตุผล'],
  note: [500, 'หมายเหตุ'],
  purpose: [200, 'วัตถุประสงค์'],
  building: [100, 'อาคาร'],
  code: [30, 'รหัสห้อง'],
  room: [30, 'ห้อง'],
  room_code: [30, 'ห้อง'],
  title: [120, 'หัวข้อ'],
  detail: [2000, 'รายละเอียด'],
  message: [2000, 'ข้อความ'],
  admin_note: [1000, 'คำตอบ'],
  page: [100, 'หน้า']
};
const DEFAULT_MAX = 1000;

function validateBody(req, res, next) {
  const body = req.body;
  if (body === undefined || body === null) return next();
  if (typeof body !== 'object' || Array.isArray(body)) {
    return res.status(400).json({ error: 'ข้อมูลที่ส่งมาไม่ถูกต้อง' });
  }
  for (const [key, value] of Object.entries(body)) {
    if (value !== null && typeof value === 'object') {
      return res.status(400).json({ error: 'ข้อมูลที่ส่งมาไม่ถูกต้อง' });
    }
    if (typeof value === 'string') {
      const [max, label] = LIMITS[key] || [DEFAULT_MAX, key];
      if (value.length > max) {
        return res.status(400).json({ error: `${label}ยาวเกินไป (ไม่เกิน ${max.toLocaleString('th-TH')} ตัวอักษร)` });
      }
    }
  }
  next();
}

// รหัสใน URL ต้องเป็นจำนวนเต็มบวก — ใช้: idParams(router, 'courseId', 'examId')
const isId = v => /^[1-9]\d{0,9}$/.test(String(v)) && Number(v) <= 2147483647;
function idParams(router, ...names) {
  for (const name of names) {
    router.param(name, (req, res, next, value) =>
      isId(value) ? next() : res.status(400).json({ error: 'รหัสไม่ถูกต้อง' })
    );
  }
}

// อีเมล: เก็บ/ค้นหาเป็นตัวพิมพ์เล็กเสมอ (A@x.com กับ a@x.com = บัญชีเดียวกัน)
const normEmail = v =>
  String(v ?? '')
    .trim()
    .toLowerCase();
// "key นับโควตา" ของอีเมล — ใช้นับเพดานส่งรหัสยืนยันเท่านั้น ห้ามเอาไปเก็บเป็นอีเมลบัญชีหรือใช้ส่งจริง
// alias ที่เข้ากล่องเดียวกันต้องได้ key เดียวกัน ไม่งั้นหลบเพดานต่ออีเมลได้: ตัด +tag ทุกโดเมน (Gmail / Workspace / Microsoft 365)
// และ gmail.com / googlemail.com ตัดจุดด้วย + รวมเป็น gmail.com · โดเมนอื่นไม่ตัดจุด (a.b@x.com กับ ab@x.com คนละกล่อง)
// ส่วนหน้า @ ว่างหลังตัด (เช่น +abc@x.com) = ใช้อีเมลเดิม
const emailQuotaKey = v => {
  const email = normEmail(v);
  const at = email.lastIndexOf('@');
  if (at < 0) return email;
  let local = email.slice(0, at);
  let domain = email.slice(at + 1);
  if (domain === 'googlemail.com') domain = 'gmail.com';
  local = local.split('+')[0];
  if (domain === 'gmail.com') local = local.replace(/\./g, '');
  return local ? `${local}@${domain}` : email;
};
// ใช้ตอนตั้งอีเมลใหม่ (สมัคร / แอดมินสร้างบัญชี) — ไม่ใช้ตอนล็อกอิน · รับเฉพาะอักขระที่อีเมลทั่วไปใช้
// (กัน < > , " ที่ถูกเอาไปแทรกใน header/ข้อความอีเมลที่ระบบส่ง) · ตรวจความยาวก่อน regex
const EMAIL_PATTERN = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/;
const isEmail = v => typeof v === 'string' && v.length <= 254 && EMAIL_PATTERN.test(v);

// สมัครเองได้เฉพาะโดเมนที่กำหนด (ALLOWED_EMAIL_DOMAINS) — domains ว่าง/ไม่ส่ง = ไม่จำกัด
// เทียบทั้งโดเมนแบบไม่สนตัวพิมพ์ (sub.xxx.ac.th ไม่ใช่ xxx.ac.th)
const emailDomain = email => {
  const text = String(email);
  return text.slice(text.lastIndexOf('@') + 1).toLowerCase();
};
const isAllowedEmailDomain = (email, domains) => !domains?.length || domains.includes(emailDomain(email));

// ข้อความที่ต้องไม่ว่าง (ตัดช่องว่างหัวท้าย) — คืน '' ถ้าไม่ใช่ข้อความ
const cleanText = v => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '');

// เบอร์โทร: ตัดช่องว่าง ขีด จุด ออก (081-234 5678 -> 0812345678) · ว่าง = ไม่กรอก (ไม่บังคับ)
// รูปแบบที่รับ: ตัวเลข 9–10 หลักขึ้นต้นด้วย 0 (เบอร์ไทย) — เบอร์ที่มีอยู่ในฐานข้อมูลแล้วไม่ถูกแปลงย้อนหลัง
const cleanPhone = v => cleanText(v).replace(/[\s.-]/g, '');
const isPhone = v => /^0\d{8,9}$/.test(v);
const PHONE_ERROR = 'เบอร์โทรไม่ถูกต้อง (ตัวเลข 9–10 หลัก ขึ้นต้นด้วย 0)';

// ชื่อผู้ใช้ (สมัครเอง + แอดมินสร้างให้): ภาษาไทยเท่านั้น (พยัญชนะ สระ วรรณยุกต์ ไม้ยมก) เว้นวรรค และจุดสำหรับคำย่อ เช่น ม.ร.ว.
// ไม่รับตัวเลขไทย ฿ และอักขระอังกฤษ · ต้องมีชื่อและนามสกุล (คั่นด้วยเว้นวรรค) ทุกคำมีพยัญชนะไทย (กันกรอกแต่จุด/วรรณยุกต์)
// ก–ฺ (U+0E01–0E3A) = พยัญชนะ สระ · เ–๎ (U+0E40–0E4E) = สระหน้า ไม้ยมก วรรณยุกต์ การันต์
const THAI_NAME = /^[ก-ฺเ-๎ .]+$/;
const isThaiName = v => {
  const words = String(v).trim().split(/\s+/);
  return THAI_NAME.test(v) && words.length >= 2 && words.every(w => /[ก-ฮ]/.test(w));
};
// ข้อความ error เดียวกันทุกที่ที่ตั้งชื่อผู้ใช้ (สมัครเอง / แอดมินสร้างให้ / สคริปต์สร้าง admin)
const THAI_NAME_ERROR = 'กรุณากรอกชื่อและนามสกุลเป็นภาษาไทย เว้นวรรคระหว่างชื่อกับนามสกุล เช่น สมชาย ใจดี';
// รวมช่องว่างที่ติดกันเหลือช่องเดียว ("สมชาย   ใจดี" -> "สมชาย ใจดี")
const cleanName = v => cleanText(v).replace(/\s+/g, ' ');

module.exports = {
  validateBody,
  idParams,
  isId,
  normEmail,
  emailQuotaKey,
  isEmail,
  isAllowedEmailDomain,
  cleanText,
  cleanPhone,
  isPhone,
  PHONE_ERROR,
  cleanName,
  isThaiName,
  THAI_NAME_ERROR,
  LIMITS
};
