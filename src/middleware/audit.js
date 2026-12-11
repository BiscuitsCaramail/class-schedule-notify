// ================= Audit Log: ใครทำอะไร เมื่อไหร่ =================
// middleware ตัวเดียวบันทึกทุกคำขอที่ "เปลี่ยนข้อมูล" (POST/PUT/PATCH/DELETE) ที่ทำสำเร็จ
// + ล็อกอินที่ล้มเหลว — endpoint ใหม่ถูกบันทึกอัตโนมัติ ไม่ต้องตามใส่ทีละจุด
// handler ใส่ข้อมูลเพิ่มได้ทาง res.locals.audit = { actor, details, emergency, targetId }
const db = require('../db');

// ชื่อการกระทำ (ภาษาไทย) ตาม "METHOD path ของ route"
const ACTIONS = {
  'POST /register': 'สมัครสมาชิก',
  'POST /register/verify': 'ยืนยันอีเมล (OTP)',
  'POST /register/resend': 'ขอรหัส OTP ใหม่',
  'POST /login': 'เข้าสู่ระบบ',
  'POST /auth/logout': 'ออกจากระบบ',
  'POST /courses': 'สร้างวิชา',
  'PUT /courses/:courseId': 'แก้ไขวิชา',
  'PATCH /courses/:courseId/room': 'เปลี่ยนห้องประจำวิชา',
  'POST /courses/:courseId/teachers': 'เพิ่มผู้สอนร่วม',
  'DELETE /courses/:courseId/teachers/:teacherId': 'ลบผู้สอนร่วม',
  'POST /enroll': 'ลงทะเบียนวิชา',
  'POST /courses/:courseId/exams': 'เพิ่มสอบนอกเวลา',
  'DELETE /courses/:courseId/exams/:examId': 'ยกเลิกสอบนอกเวลา',
  'POST /courses/:courseId/cancel-once': 'งดเรียน 1 ครั้ง',
  'DELETE /courses/:courseId/cancel-once/:cancelId': 'ยกเลิกการงดเรียน',
  'POST /courses/:courseId/move-once': 'สอนชดเชย',
  'DELETE /courses/:courseId/makeup/:makeupId': 'ยกเลิกคาบชดเชย',
  'POST /staff/courses/:courseId/emergency-cancel': 'ยกเลิกคาบกรณีฉุกเฉิน',
  'POST /admin/users': 'สร้างบัญชีผู้ใช้',
  'DELETE /admin/users/:userId': 'ลบผู้ใช้',
  'PATCH /admin/users/:userId/role': 'เปลี่ยน role ผู้ใช้',
  'PATCH /admin/users/:userId/approve': 'อนุมัติอาจารย์',
  'PATCH /admin/users/:userId/reject': 'ปฏิเสธอาจารย์',
  'PATCH /admin/users/:userId/password': 'รีเซ็ตรหัสผ่านผู้อื่น',
  'PATCH /me/password': 'เปลี่ยนรหัสผ่านตัวเอง',
  'DELETE /admin/courses/:courseId': 'ลบวิชา',
  'POST /announcements': 'ส่งประกาศ',
  'POST /rooms': 'เพิ่มห้อง',
  'PUT /rooms/:roomId': 'แก้ไขห้อง',
  'DELETE /rooms/:roomId': 'ลบห้อง',
  'POST /room-bookings': 'จองห้อง',
  'PATCH /room-bookings/:bookingId/cancel': 'ยกเลิกการจองห้อง',
  'POST /reports': 'รายงานปัญหา',
  'PATCH /reports/:reportId': 'อัปเดตรายงานปัญหา'
};

// ไม่บันทึก (เกิดอัตโนมัติบ่อย ไม่ใช่การกระทำของผู้ใช้)
// POST /notifications/read = เปิดหน้าการแจ้งเตือนแล้วระบบทำเครื่องหมายอ่านแล้วให้เอง
const SKIP = new Set(['POST /auth/refresh', 'POST /notifications/read']);

// ห้ามเก็บรหัสผ่าน / OTP / token ลง log
// "code" ปิดเฉพาะ route สมัคร/ยืนยันอีเมล (= รหัส OTP) — ที่อื่น code คือรหัสห้อง เช่น A101 ต้องเห็นได้
const SECRET_KEY = /pass|otp|token|secret/i;
function sanitize(value, maskCode = false) {
  if (Array.isArray(value)) return value.map(v => sanitize(v, maskCode));
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [
        k,
        SECRET_KEY.test(k) || (maskCode && /code/i.test(k)) ? '***' : sanitize(v, maskCode)
      ])
    );
  }
  return value;
}

function auditMiddleware(req, res, next) {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();

  res.on('finish', () => {
    const route = req.route?.path;
    if (!route) return; // ไม่ตรง route ไหน (404)
    const key = `${req.method} ${route}`;
    if (SKIP.has(key)) return;

    const ok = res.statusCode < 400;
    const failedLogin = key === 'POST /login' && (res.statusCode === 401 || res.statusCode === 403);
    if (!ok && !failedLogin) return;

    const extra = res.locals.audit || {};
    const actor = extra.actor || req.user || null;
    const details = sanitize(
      {
        ...(Object.keys(req.params || {}).length ? { params: req.params } : {}),
        ...(req.body && Object.keys(req.body).length ? { body: req.body } : {}),
        ...(extra.details || {})
      },
      route.startsWith('/register')
    );
    const action = (ACTIONS[key] || key) + (failedLogin ? ' (ไม่สำเร็จ)' : '');
    const targetId = extra.targetId ?? Object.values(req.params || {})[0] ?? null;

    db.run(
      `
      INSERT INTO audit_logs (user_id, user_name, user_role, action, method, path, target_id, details, status, ip, emergency)
      VALUES (?, COALESCE(?, (SELECT name FROM users WHERE id = ?)), ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
      actor?.id ?? null,
      actor?.name ?? null,
      actor?.id ?? null,
      actor?.role ?? null,
      action,
      req.method,
      req.originalUrl.split('?')[0],
      targetId == null ? null : String(targetId),
      JSON.stringify(details).slice(0, 4000),
      res.statusCode,
      req.ip,
      extra.emergency ? 1 : 0
    ).catch(err => console.error('บันทึก audit log ไม่สำเร็จ:', err.message));
  });
  next();
}

module.exports = { auditMiddleware, ACTIONS };
