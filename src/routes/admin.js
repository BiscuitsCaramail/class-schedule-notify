// ================= ผู้ดูแล: จัดการผู้ใช้ อนุมัติอาจารย์ ลบวิชา รีเซ็ตรหัสผ่าน ส่งประกาศ และ Audit Log =================
const express = require('express');
const bcrypt = require('bcrypt');
const db = require('../db');
const { verifyToken, requireRole } = require('../middleware/auth');
const {
  idParams,
  isId,
  normEmail,
  isEmail,
  cleanPhone,
  isPhone,
  PHONE_ERROR,
  cleanName,
  isThaiName,
  THAI_NAME_ERROR
} = require('../middleware/validate');
const { notifyStudents } = require('../services/notify');
const { isValidDate } = require('../utils/datetime');
const { passwordProblem } = require('../utils/password');

const router = express.Router();
idParams(router, 'userId', 'courseId'); // รหัสใน URL ต้องเป็นตัวเลข (ไม่งั้นตอบ 400)

// ปฏิเสธคำขอสร้างบัญชีกลางทางใน transaction: ต้อง "โยน" ไม่ใช่ return { error } ออกจาก db.transaction
// เพราะ return = COMMIT สิ่งที่ทำไปแล้ว (เช่น ปล่อยเบอร์ออกจากบัญชีค้าง) ทั้งที่คำขอนี้ล้มเหลว · catch นอก transaction แล้วตอบตาม status
class CreateUserRejected extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}
const EMAIL_TAKEN = 'อีเมลนี้ถูกใช้ไปแล้ว';
const PHONE_TAKEN = 'เบอร์โทรนี้ถูกใช้ไปแล้ว';

// INSERT/UPDATE ของบัญชีใหม่ไม่เข้า (ON CONFLICT DO NOTHING ไม่บอกว่าชน unique ตัวไหน) -> ดูของจริงตอนนี้แล้วเลือกข้อความให้ถูกเรื่อง
// เรียกใน transaction เดียวกับที่เพิ่งพลาด แล้ว throw ผลที่ได้ (ผู้เรียกต้องการ ROLLBACK)
async function whyNotCreated(email, phone) {
  const owner = await db.get('SELECT email_verified FROM users WHERE email = ?', email);
  if (owner?.email_verified) return new CreateUserRejected(EMAIL_TAKEN);
  if (phone && (await db.get('SELECT id FROM users WHERE phone = ?', phone)))
    return new CreateUserRejected(PHONE_TAKEN);
  // อีเมลนี้เพิ่งมีคนสมัครค้างไว้พร้อมกัน (หรือแถวที่เจอเมื่อกี้เพิ่งถูกลบ) -> ให้ลองใหม่ ครั้งหน้าจะเข้าทางแทนที่ใบสมัครค้าง
  return new CreateUserRejected('มีการสมัครด้วยอีเมลนี้อยู่ กรุณารอสักครู่แล้วลองใหม่', 409);
}

// ================= ADMIN: ดูผู้ใช้ทั้งหมดในระบบ =================
router.get('/admin/users', verifyToken, requireRole('admin', 'system_admin'), async (req, res) => {
  const users = await db.all('SELECT id, name, email, phone, role, status, email_verified FROM users ORDER BY id');
  res.json(users);
});

// ================= ADMIN: ลบผู้ใช้ =================
router.delete('/admin/users/:userId', verifyToken, requireRole('admin'), async (req, res) => {
  const { userId } = req.params;

  if (parseInt(userId) === req.user.id) {
    return res.status(400).json({ error: 'ไม่สามารถลบบัญชีของตัวเองได้' });
  }

  const targetUser = await db.get('SELECT * FROM users WHERE id = ?', userId);
  if (!targetUser) {
    return res.status(404).json({ error: 'ไม่พบผู้ใช้นี้' });
  }

  // อาจารย์ที่ยังมีวิชาอยู่ ห้ามลบ ไม่งั้นวิชาจะไม่มีผู้สอน
  const { n } = await db.get('SELECT COUNT(*) AS n FROM courses WHERE teacher_id = ?', userId);
  if (n > 0) {
    return res.status(409).json({ error: `ผู้ใช้นี้เป็นผู้สอน ${n} วิชา กรุณาลบวิชาเหล่านั้นก่อน` });
  }

  // ลบข้อมูลที่ผูกอยู่ก่อน แล้วค่อยลบผู้ใช้ ถ้าพังกลางทางจะยกเลิกทั้งหมด
  await db.transaction(async () => {
    await db.run('DELETE FROM notifications WHERE student_id = ?', userId);
    await db.run('DELETE FROM enrollments WHERE student_id = ?', userId);
    await db.run('DELETE FROM course_teachers WHERE teacher_id = ?', userId);
    await db.run('DELETE FROM email_otps WHERE user_id = ?', userId);
    await db.run('DELETE FROM user_sessions WHERE user_id = ?', userId);
    // เก็บการจองห้องไว้ แค่ตัดการอ้างถึงคนจองออก
    await db.run('UPDATE room_bookings SET booked_by = NULL WHERE booked_by = ?', userId);
    await db.run('DELETE FROM users WHERE id = ?', userId);
  });

  res.json({ message: `ลบผู้ใช้ ${targetUser.name} สำเร็จ` });
});

// ================= ADMIN: แก้ role ของผู้ใช้ =================
router.patch('/admin/users/:userId/role', verifyToken, requireRole('admin'), async (req, res) => {
  const { userId } = req.params;
  const { new_role } = req.body;

  const validRoles = ['student', 'teacher', 'academic_staff', 'room_staff', 'system_admin', 'admin'];
  if (!validRoles.includes(new_role)) {
    return res.status(400).json({ error: 'role ไม่ถูกต้อง' });
  }

  const targetUser = await db.get('SELECT * FROM users WHERE id = ?', userId);
  if (!targetUser) {
    return res.status(404).json({ error: 'ไม่พบผู้ใช้นี้' });
  }

  // กันแอดมินล็อกตัวเองออก: เปลี่ยน role ตัวเองไม่ได้ และต้องเหลือแอดมินที่ใช้งานได้อย่างน้อย 1 คนเสมอ
  if (targetUser.id === req.user.id) {
    return res.status(400).json({ error: 'เปลี่ยน role ของตัวเองไม่ได้ ให้แอดมินคนอื่นเปลี่ยนให้' });
  }
  if (targetUser.role === 'admin' && new_role !== 'admin') {
    const { n } = await db.get(
      "SELECT COUNT(*)::int AS n FROM users WHERE role = 'admin' AND status = 'active' AND id <> ?",
      targetUser.id
    );
    if (n === 0) {
      return res.status(400).json({ error: 'ต้องมีแอดมินที่ใช้งานได้อย่างน้อย 1 คน' });
    }
  }

  // อาจารย์ที่ยังสอนอยู่เปลี่ยนเป็น role อื่นไม่ได้ — ไม่งั้นวิชาจะไม่มีอาจารย์ที่จัดการ (งด/ชดเชย/สอบ) ได้
  if (targetUser.role === 'teacher' && new_role !== 'teacher') {
    const { owned, coTaught } = await db.get(
      `SELECT (SELECT COUNT(*)::int FROM courses WHERE teacher_id = ?) AS owned,
              (SELECT COUNT(*)::int FROM course_teachers WHERE teacher_id = ?) AS "coTaught"`,
      targetUser.id,
      targetUser.id
    );
    if (owned || coTaught) {
      return res.status(409).json({
        error: `${targetUser.name} ยังสอนอยู่ (เจ้าของ ${owned} วิชา, ผู้สอนร่วม ${coTaught} วิชา) — นำออกจากผู้สอนร่วมและลบ/ย้ายวิชาก่อนจึงเปลี่ยน role ได้`
      });
    }
  }

  await db.run('UPDATE users SET role = ? WHERE id = ?', new_role, userId);
  res.json({ message: 'เปลี่ยน role สำเร็จ' });
});

// ================= ADMIN: ลบวิชา (กรณีสร้างผิด/ซ้ำ) =================
router.delete('/admin/courses/:courseId', verifyToken, requireRole('admin'), async (req, res) => {
  const { courseId } = req.params;

  const course = await db.get('SELECT * FROM courses WHERE id = ?', courseId);
  if (!course) {
    return res.status(404).json({ error: 'ไม่พบวิชานี้' });
  }

  // ลบข้อมูลที่เกี่ยวข้องทั้งหมดก่อน (กันข้อมูลค้าง) — เพิ่มตารางที่มีตอนหลัง
  await db.transaction(async () => {
    // เก็บประวัติแจ้งเตือนไว้ แค่ตัดการอ้างถึงวิชาออก
    await db.run('UPDATE notifications SET course_id = NULL WHERE course_id = ?', courseId);
    await db.run('DELETE FROM enrollments WHERE course_id = ?', courseId);
    await db.run('DELETE FROM exams WHERE course_id = ?', courseId);
    await db.run('DELETE FROM cancelled_classes WHERE course_id = ?', courseId);
    await db.run('DELETE FROM makeup_classes WHERE course_id = ?', courseId);
    await db.run('DELETE FROM course_teachers WHERE course_id = ?', courseId);
    await db.run('DELETE FROM courses WHERE id = ?', courseId);
  });

  res.json({ message: `ลบวิชา ${course.course_name} สำเร็จ` });
});

// ================= ADMIN: ดูรายชื่ออาจารย์ที่รออนุมัติ =================
router.get('/admin/users/pending', verifyToken, requireRole('admin'), async (req, res) => {
  const pendingUsers = await db.all(`
    SELECT id, name, email, phone, role, email_verified FROM users WHERE status = 'pending' ORDER BY email_verified DESC, id
  `);
  res.json(pendingUsers);
});

// ================= ADMIN: อนุมัติอาจารย์ =================
router.patch('/admin/users/:userId/approve', verifyToken, requireRole('admin'), async (req, res) => {
  const { userId } = req.params;

  const user = await db.get('SELECT * FROM users WHERE id = ?', userId);
  if (!user) {
    return res.status(404).json({ error: 'ไม่พบผู้ใช้นี้' });
  }

  if (user.status !== 'pending') {
    return res.status(400).json({ error: 'ผู้ใช้นี้ไม่ได้อยู่ในสถานะรออนุมัติ' });
  }
  if (!user.email_verified) {
    return res.status(400).json({ error: 'ผู้ใช้นี้ยังไม่ได้ยืนยันอีเมล อนุมัติไม่ได้' });
  }

  await db.run('UPDATE users SET status = ? WHERE id = ?', 'active', userId);

  // แจ้งอาจารย์ว่าอนุมัติแล้ว (ส่งไม่สำเร็จก็ไม่ทำให้การอนุมัติ fail)
  try {
    await notifyStudents([user], null, `บัญชีของคุณได้รับการอนุมัติแล้ว สามารถเข้าสู่ระบบได้ทันที`);
  } catch (err) {
    console.error('แจ้งเตือนไม่สำเร็จ:', err.message);
  }

  res.json({ message: `อนุมัติ ${user.name} สำเร็จ` });
});

// ================= ADMIN: ปฏิเสธอาจารย์ =================
router.patch('/admin/users/:userId/reject', verifyToken, requireRole('admin'), async (req, res) => {
  const { userId } = req.params;
  const { reason } = req.body;

  const user = await db.get('SELECT * FROM users WHERE id = ?', userId);
  if (!user) {
    return res.status(404).json({ error: 'ไม่พบผู้ใช้นี้' });
  }

  if (user.status !== 'pending') {
    return res.status(400).json({ error: 'ผู้ใช้นี้ไม่ได้อยู่ในสถานะรออนุมัติ' });
  }

  await db.run('UPDATE users SET status = ? WHERE id = ?', 'rejected', userId);

  const reasonText = reason ? `\nเหตุผล: ${reason}` : '';
  try {
    await notifyStudents([user], null, `บัญชีของคุณไม่ได้รับการอนุมัติ${reasonText}`);
  } catch (err) {
    console.error('แจ้งเตือนไม่สำเร็จ:', err.message);
  }

  res.json({ message: `ปฏิเสธ ${user.name} สำเร็จ` });
});

// ================= สร้างบัญชีแทน (admin สร้างได้ทุก role, academic_staff สร้างได้แค่อาจารย์) =================
router.post('/admin/users', verifyToken, requireRole('admin', 'academic_staff'), async (req, res) => {
  const { password, role } = req.body;
  const name = cleanName(req.body.name);
  const email = normEmail(req.body.email);
  const phone = cleanPhone(req.body.phone);

  if (!name || !email || !password || !role) {
    return res.status(400).json({ error: 'กรุณากรอกข้อมูลให้ครบ' });
  }
  if (!isThaiName(name)) {
    return res.status(400).json({ error: THAI_NAME_ERROR });
  }
  if (!isEmail(email)) {
    return res.status(400).json({ error: 'รูปแบบอีเมลไม่ถูกต้อง' });
  }
  if (phone && !isPhone(phone)) {
    return res.status(400).json({ error: PHONE_ERROR });
  }

  const validRoles = ['student', 'teacher', 'academic_staff', 'room_staff', 'system_admin', 'admin'];
  if (!validRoles.includes(role)) {
    return res.status(400).json({ error: 'role ไม่ถูกต้อง' });
  }

  if (req.user.role === 'academic_staff' && role !== 'teacher') {
    return res.status(403).json({ error: 'เจ้าหน้าที่ฝ่ายวิชาการสร้างได้เฉพาะบัญชีอาจารย์' });
  }

  const pwProblem = passwordProblem(password);
  if (pwProblem) {
    return res.status(400).json({ error: pwProblem });
  }

  const existing = await db.get('SELECT id, email_verified FROM users WHERE email = ?', email);
  if (existing?.email_verified) {
    return res.status(400).json({ error: EMAIL_TAKEN });
  }
  const hashed = await bcrypt.hash(password, 10);

  // บัญชีที่เจ้าหน้าที่สร้างให้ ใช้งานได้ทันที ไม่ต้องรออนุมัติ
  // ทุกทางที่ปฏิเสธคำขอหลังเริ่มแก้ข้อมูลแล้ว (ปล่อยเบอร์ไปแล้ว) ต้องโยน CreateUserRejected เพื่อ ROLLBACK คืนเบอร์ให้เจ้าของเดิม
  let outcome;
  try {
    outcome = await db.transaction(async () => {
      if (phone) {
        // ล็อกเบอร์ก่อนแล้วค่อยเช็คใต้ล็อก: ไม่งั้นคำขออื่นที่ตั้งเบอร์เดียวกันพร้อมกัน (สมัคร / ยืนยันอีเมล) จะเห็นเบอร์ว่างทั้งคู่ แล้วชน unique (500)
        await db.lock('phone:' + phone);
        // เบอร์ค้างอยู่ในบัญชีที่สมัครไว้แต่ไม่ยืนยันอีเมล = ปล่อยเบอร์ให้บัญชีที่สร้างใหม่ (เหมือนตอนสมัครเอง)
        // คำสั่งเดียวที่เช็คกับปล่อยพร้อมกัน: ผู้ถือที่เพิ่งยืนยันอีเมลพอดีจะไม่ถูกแตะ (รอล็อกแถวแล้วเช็คเงื่อนไขใหม่ -> ไม่ตรง)
        await db.run('UPDATE users SET phone = NULL WHERE phone = ? AND email_verified = 0', phone);
        // ปล่อยแล้วยังมีคนถือ = บัญชีที่ยืนยันแล้ว (ยืนยันมาก่อน หรือเพิ่งยืนยันระหว่างที่เรารอ) · โยนเพื่อคืนเบอร์ที่เพิ่งปล่อยกลับไป
        if (await db.get('SELECT id FROM users WHERE phone = ?', phone)) throw new CreateUserRejected(PHONE_TAKEN);
      }

      if (existing) {
        // แทนที่ใบสมัครที่ค้างไว้ (ยังไม่ยืนยันอีเมล) ด้วยบัญชีที่เจ้าหน้าที่ตั้ง: UPDATE แถวเดิมแทนลบแล้วสร้างใหม่
        // เพราะไม่ต้องไล่ลบตารางที่อ้างถึงผู้ใช้ และ id คงเดิม · เงื่อนไข email_verified = 0 กันกรณีเจ้าของเพิ่งยืนยันสำเร็จพอดี
        // (changes = 0 -> ห้ามเขียนทับบัญชีที่ยืนยันแล้ว) · ผู้สมัครที่กด verify พร้อมกันยึดบัญชีไม่ได้เพราะ verify เช็ค password เดิมตอน UPDATE
        // และ /register สมัครทับหลังจากนี้ไม่ผ่านเพราะ email_verified = 1 แล้ว
        const updated = await db.run(
          `UPDATE users SET name = ?, phone = ?, pending_phone = NULL, password = ?, role = ?, status = 'active', email_verified = 1
           WHERE id = ? AND email_verified = 0`,
          name,
          phone || null,
          hashed,
          role,
          existing.id
        );
        if (!updated.changes) throw await whyNotCreated(email, phone);
        // รหัสยืนยันที่ผู้สมัครค้างได้ไปต้องใช้ไม่ได้ · session เก่าของแถวนี้ (ถ้ามี) ต้องหมดอายุ
        await db.run('DELETE FROM email_otps WHERE user_id = ?', existing.id);
        await db.run('DELETE FROM user_sessions WHERE user_id = ?', existing.id);
        return { userId: existing.id, replaced: true };
      }

      // ON CONFLICT: มีคนสมัครด้วยอีเมลนี้พร้อมกันพอดี ต้องไม่ชน unique แล้วได้ 500 (ไม่ระบุคอลัมน์ เพราะ email มี unique 2 ตัว: คอลัมน์ + LOWER(email))
      const inserted = await db.run(
        `
        INSERT INTO users (name, email, phone, password, role, status)
        VALUES (?, ?, ?, ?, ?, 'active')
        ON CONFLICT DO NOTHING
      `,
        name,
        email,
        phone || null,
        hashed,
        role
      );
      if (!inserted.changes) throw await whyNotCreated(email, phone);
      return { userId: inserted.lastInsertRowid };
    });
  } catch (err) {
    if (err instanceof CreateUserRejected) return res.status(err.status).json({ error: err.message });
    throw err;
  }

  res.locals.audit = { targetId: outcome.userId, details: outcome.replaced ? { replacedPendingSignup: true } : {} };
  res.json({
    message: outcome.replaced
      ? 'สร้างบัญชีสำเร็จ (แทนที่ใบสมัครเดิมของอีเมลนี้ที่ยังไม่ได้ยืนยัน รหัสยืนยันและรหัสผ่านที่ผู้สมัครตั้งไว้ใช้ไม่ได้แล้ว)'
      : 'สร้างบัญชีสำเร็จ',
    userId: outcome.userId,
    replacedPending: !!outcome.replaced
  });
});

// ================= รีเซ็ตรหัสผ่านให้ผู้อื่น (admin ทุกคน, system_admin ยกเว้นบัญชี admin และ system_admin ด้วยกัน) =================
router.patch('/admin/users/:userId/password', verifyToken, requireRole('admin', 'system_admin'), async (req, res) => {
  const { userId } = req.params;
  const { new_password } = req.body;

  const pwProblem = passwordProblem(new_password);
  if (pwProblem) {
    return res.status(400).json({ error: pwProblem });
  }

  const user = await db.get('SELECT * FROM users WHERE id = ?', userId);
  if (!user) {
    return res.status(404).json({ error: 'ไม่พบผู้ใช้นี้' });
  }
  if (user.id === req.user.id) {
    return res.status(400).json({ error: 'เปลี่ยนรหัสผ่านของตัวเองที่เมนูเปลี่ยนรหัสผ่าน' });
  }
  // กัน system_admin ยึดบัญชี admin หรือบัญชีผู้ดูแลระบบด้วยกัน (คนหนึ่งถูกขโมยบัญชี ไม่ให้ลามไปทั้งกลุ่ม) — admin รีเซ็ตให้ได้
  if (req.user.role === 'system_admin' && ['admin', 'system_admin'].includes(user.role)) {
    return res
      .status(403)
      .json({ error: 'ผู้ดูแลระบบรีเซ็ตรหัสผ่านของ admin หรือผู้ดูแลระบบคนอื่นไม่ได้ กรุณาให้ admin ทำให้' });
  }

  // รีเซ็ตแล้วออกจากระบบทุกเครื่องของบัญชีนั้น (คนที่อาจแอบใช้บัญชีอยู่ต้องหลุดทันที)
  await db.transaction(async () => {
    await db.run('UPDATE users SET password = ? WHERE id = ?', await bcrypt.hash(new_password, 10), userId);
    await db.run('DELETE FROM user_sessions WHERE user_id = ?', userId);
  });

  // แจ้งเจ้าของบัญชี (ไม่ส่งรหัสผ่านไปในข้อความ)
  try {
    await notifyStudents(
      [user],
      null,
      'รหัสผ่านของคุณถูกรีเซ็ตโดยเจ้าหน้าที่ กรุณาติดต่อเจ้าหน้าที่เพื่อรับรหัสผ่านใหม่ แล้วเปลี่ยนรหัสผ่านหลังเข้าสู่ระบบ'
    );
  } catch (err) {
    console.error('แจ้งเตือนไม่สำเร็จ:', err.message);
  }

  res.json({ message: `รีเซ็ตรหัสผ่านของ ${user.name} สำเร็จ` });
});

// ================= ส่งประกาศทั่วไป (ทุกคน หรือเฉพาะ role) =================
router.post('/announcements', verifyToken, requireRole('admin', 'system_admin'), async (req, res) => {
  const { message, role } = req.body;

  if (!message || !String(message).trim()) {
    return res.status(400).json({ error: 'กรุณาพิมพ์ข้อความประกาศ' });
  }
  const validRoles = ['student', 'teacher', 'academic_staff', 'room_staff', 'system_admin', 'admin'];
  if (role && !validRoles.includes(role)) {
    return res.status(400).json({ error: 'role ไม่ถูกต้อง' });
  }

  const recipients = role
    ? await db.all("SELECT * FROM users WHERE status = 'active' AND role = ?", role)
    : await db.all("SELECT * FROM users WHERE status = 'active'");

  try {
    await notifyStudents(recipients, null, `ประกาศ: ${String(message).trim()}`);
  } catch (err) {
    console.error('ส่งประกาศไม่สำเร็จบางส่วน:', err.message);
  }

  res.json({ message: `ส่งประกาศถึง ${recipients.length} คนแล้ว`, recipients: recipients.length });
});

// ================= Audit Log: ดูประวัติการใช้งาน (admin, system_admin — อ่านอย่างเดียว) =================
// ?from=YYYY-MM-DD&to=YYYY-MM-DD&q=ชื่อผู้ใช้/การกระทำ&emergency=1&before=<id สำหรับหน้าถัดไป>&limit=100
router.get('/audit-logs', verifyToken, requireRole('admin', 'system_admin'), async (req, res) => {
  const { from, to, q, emergency, before } = req.query;
  // limit 1–500 (ค่าแปลก ๆ เช่น -5 / abc ใช้ 100) · before ต้องเป็นรหัสตัวเลข
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 100, 1), 500);
  if (before && !isId(before)) {
    return res.status(400).json({ error: 'before ไม่ถูกต้อง' });
  }
  if ((from && !isValidDate(from)) || (to && !isValidDate(to))) {
    return res.status(400).json({ error: 'วันที่ไม่ถูกต้อง — เลือกวันที่จากปฏิทิน' });
  }

  const where = [];
  const params = [];
  // created_at เก็บเป็นเวลา UTC — เทียบช่วงวันที่ตามเวลาไทย (UTC+7)
  if (from) {
    where.push("created_at >= to_char((?::date - interval '7 hours'), 'YYYY-MM-DD HH24:MI:SS')");
    params.push(from);
  }
  if (to) {
    where.push("created_at < to_char((?::date + interval '1 day' - interval '7 hours'), 'YYYY-MM-DD HH24:MI:SS')");
    params.push(to);
  }
  if (q) {
    where.push('(user_name ILIKE ? OR action ILIKE ? OR details ILIKE ?)');
    params.push(`%${q}%`, `%${q}%`, `%${q}%`);
  }
  if (emergency === '1') where.push('emergency = 1');
  if (before) {
    where.push('id < ?');
    params.push(Number(before));
  }

  const rows = await db.all(
    `
    SELECT * FROM audit_logs ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
    ORDER BY id DESC LIMIT ${limit}
  `,
    ...params
  );
  res.json({ logs: rows.map(r => ({ ...r, details: safeJson(r.details) })), hasMore: rows.length === limit });
});

function safeJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

module.exports = router;
