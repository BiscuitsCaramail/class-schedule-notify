// ================= ผู้สอนร่วม (course_teachers): ดู เพิ่ม และนำออก =================
const express = require('express');
const db = require('../db');
const { verifyToken, requireRole } = require('../middleware/auth');
const { idParams } = require('../middleware/validate');
const { notifyStudents } = require('../services/notify');
const { teachableCourse, courseTeachers, canManageTeachers } = require('../services/teachers');
const { findTeacherClash } = require('../services/schedule');
const { dayThai } = require('../utils/datetime');

const router = express.Router();
idParams(router, 'courseId', 'teacherId'); // รหัสใน URL ต้องเป็นตัวเลข (ไม่งั้นตอบ 400)

// ================= ผู้สอนร่วม: ดูรายชื่อผู้สอนของวิชา =================
router.get('/courses/:courseId/teachers', verifyToken, async (req, res) => {
  const { courseId } = req.params;
  const course = await db.get('SELECT * FROM courses WHERE id = ?', courseId);
  if (!course) {
    return res.status(404).json({ error: 'ไม่พบวิชานี้' });
  }
  const staff = ['academic_staff', 'system_admin', 'admin'].includes(req.user.role);
  if (!staff && !(req.user.role === 'teacher' && (await teachableCourse(courseId, req.user.id)))) {
    return res.status(403).json({ error: 'ไม่มีสิทธิ์ดูผู้สอนของวิชานี้' });
  }
  const teachers = (await courseTeachers(courseId)).map(({ id, name, email, is_owner }) => ({
    id,
    name,
    email,
    is_owner: !!is_owner
  }));
  res.json(teachers);
});

// ================= ผู้สอนร่วม: เพิ่ม =================
router.post(
  '/courses/:courseId/teachers',
  verifyToken,
  requireRole('teacher', 'academic_staff', 'admin'),
  async (req, res) => {
    const { courseId } = req.params;
    const teacherId = Number(req.body.teacher_id);

    const course = await db.get('SELECT * FROM courses WHERE id = ?', courseId);
    if (!course) {
      return res.status(404).json({ error: 'ไม่พบวิชานี้' });
    }
    if (!(await canManageTeachers(req.user, course))) {
      return res.status(403).json({ error: 'เพิ่มผู้สอนร่วมได้เฉพาะเจ้าของวิชาหรือเจ้าหน้าที่' });
    }
    if (!teacherId) {
      return res.status(400).json({ error: 'กรุณาเลือกอาจารย์' });
    }

    const teacher = await db.get(
      "SELECT * FROM users WHERE id = ? AND role = 'teacher' AND status = 'active'",
      teacherId
    );
    if (!teacher) {
      return res.status(400).json({ error: 'ไม่พบอาจารย์ท่านนี้ หรือบัญชียังใช้งานไม่ได้' });
    }
    if (
      teacher.id === course.teacher_id ||
      (await db.get('SELECT 1 FROM course_teachers WHERE course_id = ? AND teacher_id = ?', courseId, teacherId))
    ) {
      return res.status(400).json({ error: `อาจารย์${teacher.name} เป็นผู้สอนวิชานี้อยู่แล้ว` });
    }

    // ผู้สอนร่วมต้องว่างทุกสัปดาห์ในเวลาเรียนของวิชานี้
    const clash = await findTeacherClash(teacherId, course.day_of_week, course.start_time, course.end_time, course.id);
    if (clash) {
      return res.status(409).json({
        error: `อาจารย์${teacher.name} มีวิชา "${clash.course_name}" สอนวัน${dayThai(clash.day_of_week)} ${clash.start_time}-${clash.end_time} ชนกับวิชานี้`
      });
    }

    await db.run(
      'INSERT INTO course_teachers (course_id, teacher_id) VALUES (?, ?) RETURNING course_id AS id',
      courseId,
      teacherId
    );
    res.locals.audit = { details: { course: course.course_name, teacher: teacher.name } };

    try {
      await notifyStudents(
        [teacher],
        courseId,
        `เพิ่มเป็นผู้สอนร่วม: คุณเป็นผู้สอนร่วมวิชา "${course.course_name}" (วัน${dayThai(course.day_of_week)} ${course.start_time}-${course.end_time}) — จัดการงดเรียน สอนชดเชย และสอบของวิชานี้ได้แล้ว`
      );
    } catch (err) {
      console.error('แจ้งเตือนไม่สำเร็จ:', err.message);
    }
    res.json({ message: `เพิ่มอาจารย์${teacher.name} เป็นผู้สอนร่วมแล้ว` });
  }
);

// ================= ผู้สอนร่วม: ลบ =================
router.delete(
  '/courses/:courseId/teachers/:teacherId',
  verifyToken,
  requireRole('teacher', 'academic_staff', 'admin'),
  async (req, res) => {
    const { courseId, teacherId } = req.params;

    const course = await db.get('SELECT * FROM courses WHERE id = ?', courseId);
    if (!course) {
      return res.status(404).json({ error: 'ไม่พบวิชานี้' });
    }
    if (!(await canManageTeachers(req.user, course))) {
      return res.status(403).json({ error: 'ลบผู้สอนร่วมได้เฉพาะเจ้าของวิชาหรือเจ้าหน้าที่' });
    }
    if (Number(teacherId) === course.teacher_id) {
      return res.status(400).json({ error: 'ลบเจ้าของวิชาออกไม่ได้' });
    }
    const teacher = await db.get('SELECT * FROM users WHERE id = ?', teacherId);
    const result = await db.run(
      'DELETE FROM course_teachers WHERE course_id = ? AND teacher_id = ?',
      courseId,
      teacherId
    );
    if (!result.changes) {
      return res.status(404).json({ error: 'อาจารย์ท่านนี้ไม่ได้เป็นผู้สอนร่วมของวิชานี้' });
    }
    res.locals.audit = { details: { course: course.course_name, teacher: teacher?.name } };

    if (teacher) {
      try {
        await notifyStudents(
          [teacher],
          courseId,
          `นำออกจากผู้สอนร่วม: คุณไม่ได้เป็นผู้สอนร่วมวิชา "${course.course_name}" แล้ว`
        );
      } catch (err) {
        console.error('แจ้งเตือนไม่สำเร็จ:', err.message);
      }
    }
    res.json({ message: `นำอาจารย์${teacher?.name || ''} ออกจากผู้สอนร่วมแล้ว` });
  }
);

module.exports = router;
