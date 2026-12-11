// ================= รายงานปัญหา: ผู้ใช้ทุก role แจ้งได้ / admin, system_admin ดูและอัปเดตสถานะ =================
// รายงานใหม่จะขึ้นที่หน้าภาพรวม (หน้าแรก) ของผู้ดูแล — ดู /admin/dashboard
const express = require('express');
const db = require('../db');
const limits = require('../middleware/rate-limit');
const { verifyToken, requireRole } = require('../middleware/auth');
const { idParams } = require('../middleware/validate');

const router = express.Router();
idParams(router, 'reportId'); // รหัสใน URL ต้องเป็นตัวเลข (ไม่งั้นตอบ 400)

const CATEGORIES = ['bug', 'schedule', 'room', 'account', 'other'];
const STATUSES = ['open', 'in_progress', 'resolved'];
const STATUS_TH = { open: 'รอตรวจสอบ', in_progress: 'กำลังดำเนินการ', resolved: 'แก้ไขแล้ว' };
const TITLE_MAX = 120;
const DETAIL_MAX = 2000;
const NOTE_MAX = 1000;

const nowUtc = () => new Date().toISOString().slice(0, 19).replace('T', ' ');
const text = v => (typeof v === 'string' ? v.trim() : '');

// จำนวนรายงานแยกตามสถานะ { open, in_progress, resolved }
async function countByStatus() {
  const rows = await db.all('SELECT status, COUNT(*) AS n FROM problem_reports GROUP BY status');
  const counts = { open: 0, in_progress: 0, resolved: 0 };
  for (const r of rows) counts[r.status] = r.n;
  return counts;
}

// ================= แจ้งปัญหา (ทุก role) =================
router.post('/reports', verifyToken, limits.problemReport, async (req, res) => {
  const category = text(req.body.category) || 'other';
  const title = text(req.body.title);
  const detail = text(req.body.detail);
  const page = text(req.body.page).slice(0, 100) || null;

  if (!CATEGORIES.includes(category)) return res.status(400).json({ error: 'ประเภทปัญหาไม่ถูกต้อง' });
  if (!title) return res.status(400).json({ error: 'กรุณาใส่หัวข้อปัญหา' });
  if (title.length > TITLE_MAX) return res.status(400).json({ error: `หัวข้อยาวได้ไม่เกิน ${TITLE_MAX} ตัวอักษร` });
  if (!detail) return res.status(400).json({ error: 'กรุณาเล่ารายละเอียดของปัญหา' });
  if (detail.length > DETAIL_MAX) {
    return res.status(400).json({ error: `รายละเอียดยาวได้ไม่เกิน ${DETAIL_MAX} ตัวอักษร` });
  }

  const user = await db.get('SELECT name, role FROM users WHERE id = ?', req.user.id);
  const { lastInsertRowid: id } = await db.run(
    `
    INSERT INTO problem_reports (user_id, user_name, user_role, category, title, detail, page)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `,
    req.user.id,
    user?.name ?? null,
    user?.role ?? req.user.role,
    category,
    title,
    detail,
    page
  );

  res.locals.audit = { targetId: id };
  res.json({ message: 'ส่งรายงานปัญหาแล้ว ผู้ดูแลระบบจะตรวจสอบโดยเร็ว', reportId: id });
});

// ================= รายงานที่ตัวเองเคยแจ้ง (ดูสถานะ + คำตอบจากผู้ดูแล) =================
router.get('/reports/me', verifyToken, async (req, res) => {
  const reports = await db.all(
    `
    SELECT id, category, title, detail, page, status, admin_note, created_at, updated_at
    FROM problem_reports WHERE user_id = ? ORDER BY id DESC LIMIT 50
  `,
    req.user.id
  );
  res.json(reports);
});

// ================= ผู้ดูแล: รายงานทั้งหมด =================
// ?status=open|in_progress|resolved|active (active = ยังไม่แก้ไข) — ไม่ใส่ = ทั้งหมด
router.get('/reports', verifyToken, requireRole('admin', 'system_admin'), async (req, res) => {
  const { status } = req.query;
  if (status && status !== 'active' && !STATUSES.includes(status)) {
    return res.status(400).json({ error: 'สถานะไม่ถูกต้อง' });
  }
  const where = status === 'active' ? "WHERE status IN ('open', 'in_progress')" : status ? 'WHERE status = ?' : '';
  const reports = await db.all(
    `SELECT * FROM problem_reports ${where} ORDER BY id DESC LIMIT 500`,
    ...(status && status !== 'active' ? [status] : [])
  );
  res.json({ reports, counts: await countByStatus() });
});

// ================= ผู้ดูแล: อัปเดตสถานะ / ตอบกลับ =================
// แจ้งผู้รายงานในเมนู "การแจ้งเตือน" เมื่อสถานะหรือคำตอบเปลี่ยน
router.patch('/reports/:reportId', verifyToken, requireRole('admin', 'system_admin'), async (req, res) => {
  const report = await db.get('SELECT * FROM problem_reports WHERE id = ?', req.params.reportId);
  if (!report) return res.status(404).json({ error: 'ไม่พบรายงานนี้' });

  const status = req.body.status === undefined ? report.status : req.body.status;
  const note = req.body.admin_note === undefined ? report.admin_note || '' : text(req.body.admin_note);
  if (!STATUSES.includes(status)) return res.status(400).json({ error: 'สถานะไม่ถูกต้อง' });
  if (note.length > NOTE_MAX) return res.status(400).json({ error: `คำตอบยาวได้ไม่เกิน ${NOTE_MAX} ตัวอักษร` });

  const changed = status !== report.status || note !== (report.admin_note || '');
  if (!changed) return res.json({ message: 'ไม่มีอะไรเปลี่ยนแปลง' });

  const admin = await db.get('SELECT name FROM users WHERE id = ?', req.user.id);
  await db.transaction(async () => {
    await db.run(
      'UPDATE problem_reports SET status = ?, admin_note = ?, handled_by_name = ?, updated_at = ? WHERE id = ?',
      status,
      note || null,
      admin?.name ?? null,
      nowUtc(),
      report.id
    );
    // ผู้รายงานยังมีบัญชีอยู่ -> แจ้งในระบบ (ไม่ส่งอีเมล)
    if (report.user_id && (await db.get('SELECT 1 FROM users WHERE id = ?', report.user_id))) {
      await db.run(
        'INSERT INTO notifications (student_id, course_id, message) VALUES (?, NULL, ?)',
        report.user_id,
        `รายงานปัญหา "${report.title}" สถานะ: ${STATUS_TH[status]}${note ? ` — ${note}` : ''}`
      );
    }
  });

  res.json({ message: `อัปเดตเป็น "${STATUS_TH[status]}" แล้ว` });
});

module.exports = router;
