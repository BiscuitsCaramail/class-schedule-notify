// ================= ข้อมูลสำหรับอาจารย์: นักศึกษาของฉัน การเปลี่ยนแปลงตารางสอน และรายชื่ออาจารย์ =================
const express = require('express');
const db = require('../db');
const { verifyToken, requireRole } = require('../middleware/auth');
const { TEACHES_SQL } = require('../services/teachers');

const router = express.Router();

// ================= อาจารย์ดูรายชื่อนักศึกษาทุกคนที่ตนสอน =================
router.get('/teacher/students', verifyToken, requireRole('teacher'), async (req, res) => {
  const rows = await db.all(
    `
    SELECT users.id, users.name, users.email, courses.id AS course_id, courses.course_name
    FROM enrollments
    JOIN users ON enrollments.student_id = users.id
    JOIN courses ON enrollments.course_id = courses.id
    WHERE ${TEACHES_SQL}
    ORDER BY users.name, courses.course_name
  `,
    req.user.id,
    req.user.id
  );

  // รวมแถวของนักศึกษาคนเดียวกัน: 1 คน + รายชื่อวิชาที่เรียนกับอาจารย์คนนี้
  const students = new Map();
  for (const r of rows) {
    if (!students.has(r.id)) students.set(r.id, { id: r.id, name: r.name, email: r.email, courses: [] });
    students.get(r.id).courses.push({ id: r.course_id, course_name: r.course_name });
  }
  res.json([...students.values()]);
});

// ================= อาจารย์ดูการงดเรียน / คาบชดเชย / สอบ ของวิชาที่ตนสอน =================
router.get('/teacher/schedule-changes', verifyToken, requireRole('teacher'), async (req, res) => {
  const cancels = await db.all(
    `
    SELECT cancelled_classes.*, courses.course_name, courses.start_time, courses.end_time
    FROM cancelled_classes JOIN courses ON cancelled_classes.course_id = courses.id
    WHERE ${TEACHES_SQL}
    ORDER BY cancelled_classes.cancel_date
  `,
    req.user.id,
    req.user.id
  );
  const makeups = await db.all(
    `
    SELECT makeup_classes.*, courses.course_name
    FROM makeup_classes JOIN courses ON makeup_classes.course_id = courses.id
    WHERE ${TEACHES_SQL}
    ORDER BY makeup_classes.new_date, makeup_classes.start_time
  `,
    req.user.id,
    req.user.id
  );
  const exams = await db.all(
    `
    SELECT exams.*, courses.course_name
    FROM exams JOIN courses ON exams.course_id = courses.id
    WHERE ${TEACHES_SQL}
    ORDER BY exams.exam_date, exams.start_time
  `,
    req.user.id,
    req.user.id
  );

  res.json({ cancels, makeups, exams });
});

// ================= รายชื่ออาจารย์ (ให้ staff เลือกตอนสร้างวิชา) =================
router.get(
  '/teachers',
  verifyToken,
  requireRole('teacher', 'academic_staff', 'system_admin', 'admin'),
  async (req, res) => {
    const teachers = await db.all(`
    SELECT id, name, email FROM users WHERE role = 'teacher' AND status = 'active' ORDER BY name
  `);
    res.json(teachers);
  }
);

module.exports = router;
