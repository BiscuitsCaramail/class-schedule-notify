// ================= การแจ้งเตือนของผู้ใช้ที่ล็อกอินอยู่ =================
const express = require('express');
const db = require('../db');
const { verifyToken } = require('../middleware/auth');

const router = express.Router();

// ================= ดูการแจ้งเตือนของตัวเอง =================
// read_at ว่าง = ยังไม่อ่าน · kind / ref_date ให้หน้าเว็บแสดงประเภทและพาไปสัปดาห์นั้น
router.get('/notifications/me', verifyToken, async (req, res) => {
  const notifications = await db.all(
    `
    SELECT notifications.*, courses.course_name
    FROM notifications
    LEFT JOIN courses ON notifications.course_id = courses.id
    WHERE notifications.student_id = ?
    ORDER BY notifications.id DESC
    LIMIT 100
  `,
    req.user.id
  );
  res.json(notifications);
});

// ================= จำนวนที่ยังไม่อ่าน (ตัวเลขข้างเมนู "การแจ้งเตือน") =================
router.get('/notifications/unread-count', verifyToken, async (req, res) => {
  const row = await db.get(
    'SELECT COUNT(*) AS n FROM notifications WHERE student_id = ? AND read_at IS NULL',
    req.user.id
  );
  res.json({ count: row.n });
});

// ================= ทำเครื่องหมายว่าอ่านแล้วทั้งหมด (เรียกเมื่อเปิดหน้าการแจ้งเตือน) =================
// เฉพาะของตัวเอง (student_id = id จาก token) · ไม่บันทึก audit log (ดู SKIP ใน middleware/audit.js)
router.post('/notifications/read', verifyToken, async (req, res) => {
  const r = await db.run(
    `UPDATE notifications SET read_at = to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')
     WHERE student_id = ? AND read_at IS NULL`,
    req.user.id
  );
  res.json({ marked: r.changes });
});

module.exports = router;
