// ================= นักศึกษา: ลงทะเบียนวิชา และดูตารางเรียน / สอบ / วันงด / คาบชดเชย ของนักศึกษา =================
const express = require('express');
const db = require('../db');
const { verifyToken, requireRole } = require('../middleware/auth');
const { idParams, isId } = require('../middleware/validate');
const { canViewStudent } = require('../services/students');
const { findDatedClash } = require('../services/schedule');
const { timeToMinutes, localToday } = require('../utils/datetime');

const router = express.Router();
idParams(router, 'studentId'); // รหัสใน URL ต้องเป็นตัวเลข (ไม่งั้นตอบ 400)

// ================= นักศึกษาลงทะเบียนวิชา =================
router.post('/enroll', verifyToken, requireRole('student'), async (req, res) => {
  const { course_id } = req.body;
  // ใช้ id จาก token แทนการรับ student_id จาก body (กันลงทะเบียนแทนคนอื่น)
  const student_id = req.user.id;

  if (!course_id) {
    return res.status(400).json({ error: 'กรุณาเลือกวิชาที่จะลงทะเบียน' });
  }
  if (!isId(course_id)) {
    return res.status(400).json({ error: 'รหัสวิชาไม่ถูกต้อง' });
  }

  // เช็คว่าวิชานี้มีจริงไหม
  const course = await db.get('SELECT * FROM courses WHERE id = ?', course_id);
  if (!course) {
    return res.status(404).json({ error: 'ไม่พบวิชานี้' });
  }

  // เช็คว่าลงวิชานี้ไปแล้วหรือยัง (กันลงซ้ำ)
  const existing = await db.get(
    'SELECT * FROM enrollments WHERE student_id = ? AND course_id = ?',
    student_id,
    course_id
  );
  if (existing) {
    return res.status(400).json({ error: 'ลงทะเบียนวิชานี้ไปแล้ว' });
  }

  // เช็คว่าเวลาเรียนของวิชานี้ ชนกับวิชาอื่นที่ลงไว้แล้วหรือไม่
  // ไม่นับวิชานี้เอง: กดลงพร้อมกันหลายครั้ง คำขอที่ช้ากว่าต้องได้ 'ลงทะเบียนไปแล้ว' (400) ไม่ใช่ 'เวลาชน' กับตัวเอง
  const myCourses = await db.all(
    `
    SELECT courses.* FROM enrollments
    JOIN courses ON enrollments.course_id = courses.id
    WHERE enrollments.student_id = ? AND courses.id <> ?
  `,
    student_id,
    course.id
  );

  const isConflict = myCourses.some(
    c =>
      c.day_of_week.toLowerCase() === course.day_of_week.toLowerCase() &&
      timeToMinutes(course.start_time) < timeToMinutes(c.end_time) &&
      timeToMinutes(course.end_time) > timeToMinutes(c.start_time)
  );

  if (isConflict) {
    return res.status(409).json({ error: 'เวลาเรียนชนกับวิชาที่ลงไว้แล้ว' });
  }

  // สอบนอกเวลา / คาบชดเชยที่ยังไม่ถึงวัน ต้องไม่ชนกัน ทั้งสองทาง (เช็คตามวันจริง เหมือนตอนจัดสอบ/ย้ายคาบ)
  const today = localToday();
  const upcoming = ids =>
    db.all(
      `SELECT course_id, exam_date AS date, start_time, end_time, 'สอบ' AS type FROM exams
         WHERE course_id = ANY(?) AND exam_date >= ?
       UNION ALL
       SELECT course_id, new_date, start_time, end_time, 'คาบสอนชดเชย' FROM makeup_classes
         WHERE course_id = ANY(?) AND new_date >= ?`,
      ids,
      today,
      ids,
      today
    );
  // 1) สอบ/ชดเชยของวิชาใหม่ ชนกับตารางของนักศึกษาในวันนั้น
  for (const x of await upcoming([course.id])) {
    const c = await findDatedClash(myCourses, { date: x.date, startTime: x.start_time, endTime: x.end_time });
    if (c) {
      return res.status(409).json({
        error: `วิชานี้มี${x.type}วันที่ ${x.date} ${x.start_time}-${x.end_time} ชนกับ${c.type}วิชา "${c.course.course_name}" ที่ลงไว้แล้ว`
      });
    }
  }
  // 2) สอบ/ชดเชยของวิชาที่ลงไว้ ชนกับคาบ/สอบ/ชดเชยของวิชาใหม่ในวันนั้น
  for (const x of await upcoming(myCourses.map(c => c.id))) {
    const c = await findDatedClash([course], { date: x.date, startTime: x.start_time, endTime: x.end_time });
    if (c) {
      const mine = myCourses.find(m => m.id === x.course_id);
      return res.status(409).json({
        error: `${x.type}ของวิชา "${mine?.course_name}" วันที่ ${x.date} ${x.start_time}-${x.end_time} ชนกับ${c.type}ของวิชานี้`
      });
    }
  }

  // ON CONFLICT: กดลงทะเบียนพร้อมกันหลายครั้ง ฐานข้อมูลรับแค่ครั้งเดียว (unique index ใน schema.sql)
  const result = await db.run(
    'INSERT INTO enrollments (student_id, course_id) VALUES (?, ?) ON CONFLICT (student_id, course_id) DO NOTHING',
    student_id,
    course_id
  );
  if (!result.changes) {
    return res.status(400).json({ error: 'ลงทะเบียนวิชานี้ไปแล้ว' });
  }

  res.json({ message: 'ลงทะเบียนสำเร็จ', enrollmentId: result.lastInsertRowid });
});

// ================= ดูตารางเรียนของนักศึกษาคนหนึ่ง =================
router.get('/schedule/student/:studentId', verifyToken, async (req, res) => {
  const { studentId } = req.params;

  if (!(await canViewStudent(req.user, studentId))) {
    return res.status(403).json({ error: 'ดูได้แค่ตารางเรียนของตัวเองเท่านั้น' });
  }

  const schedule = await db.all(
    `
    SELECT courses.*, users.name AS teacher_name
    FROM enrollments
    JOIN courses ON enrollments.course_id = courses.id
    JOIN users ON courses.teacher_id = users.id
    WHERE enrollments.student_id = ?
  `,
    studentId
  );

  res.json(schedule);
});

// ================= ดูตารางสอบทั้งหมดของนักศึกษาคนหนึ่ง =================
router.get('/exams/student/:studentId', verifyToken, async (req, res) => {
  const { studentId } = req.params;

  if (!(await canViewStudent(req.user, studentId))) {
    return res.status(403).json({ error: 'ดูได้แค่ตารางสอบของตัวเองเท่านั้น' });
  }
  const exams = await db.all(
    `
    SELECT exams.*, courses.course_name, users.name AS teacher_name
    FROM enrollments
    JOIN exams ON enrollments.course_id = exams.course_id
    JOIN courses ON exams.course_id = courses.id
    JOIN users ON courses.teacher_id = users.id
    WHERE enrollments.student_id = ?
    ORDER BY exams.exam_date, exams.start_time
  `,
    studentId
  );
  res.json(exams);
});

// ================= ดูวันงดเรียนทั้งหมดของนักศึกษา (รวมวันที่ถูกย้ายไปสอนชดเชย) =================
router.get('/cancelled-classes/student/:studentId', verifyToken, async (req, res) => {
  const { studentId } = req.params;

  if (!(await canViewStudent(req.user, studentId))) {
    return res.status(403).json({ error: 'ดูได้แค่ข้อมูลของตัวเองเท่านั้น' });
  }
  const cancelled = await db.all(
    `
    SELECT cancelled_classes.*, courses.course_name, courses.start_time, courses.end_time
    FROM enrollments
    JOIN cancelled_classes ON enrollments.course_id = cancelled_classes.course_id
    JOIN courses ON cancelled_classes.course_id = courses.id
    WHERE enrollments.student_id = ?
    ORDER BY cancelled_classes.cancel_date
  `,
    studentId
  );
  res.json(cancelled);
});

// ================= ดูคาบสอนชดเชยทั้งหมดของนักศึกษา =================
router.get('/makeup-classes/student/:studentId', verifyToken, async (req, res) => {
  const { studentId } = req.params;

  if (!(await canViewStudent(req.user, studentId))) {
    return res.status(403).json({ error: 'ดูได้แค่คาบชดเชยของตัวเองเท่านั้น' });
  }
  const makeupClasses = await db.all(
    `
    SELECT makeup_classes.*, courses.course_name, users.name AS teacher_name
    FROM enrollments
    JOIN makeup_classes ON enrollments.course_id = makeup_classes.course_id
    JOIN courses ON makeup_classes.course_id = courses.id
    JOIN users ON courses.teacher_id = users.id
    WHERE enrollments.student_id = ?
    ORDER BY makeup_classes.new_date, makeup_classes.start_time
  `,
    studentId
  );
  res.json(makeupClasses);
});

module.exports = router;
