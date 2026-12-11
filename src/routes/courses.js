// ================= วิชา: สร้าง แก้ไข ดูรายการ เปลี่ยนห้องประจำ และดูตารางของนักศึกษาในวิชา =================
const express = require('express');
const db = require('../db');
const { verifyToken, requireRole } = require('../middleware/auth');
const { idParams, isId, cleanText } = require('../middleware/validate');
const { notifyStudents } = require('../services/notify');
const {
  TEACHES_SQL,
  CO_TEACHER_NAMES_SQL,
  teachableCourse,
  courseTeachers,
  otherTeachers
} = require('../services/teachers');
const { getCourseStudents } = require('../services/students');
const { findTeacherClash, findStudentConflicts } = require('../services/schedule');
const { findActiveRoom, findRoomClash, roomClashMessage } = require('../services/rooms');
const { localToday, isValidTimeRange, normalizeDay, dayThai } = require('../utils/datetime');

const router = express.Router();
idParams(router, 'courseId', 'teacherId'); // รหัสใน URL ต้องเป็นตัวเลข (ไม่งั้นตอบ 400)

// จำนวนนักศึกษา / ผู้สอนทั้งหมด (เจ้าของ + ผู้สอนร่วม) — หน้าเว็บบอกก่อนกดว่าจะแจ้งเตือนกี่คน
const COUNTS_SQL = `(SELECT COUNT(*) FROM enrollments e WHERE e.course_id = courses.id) AS student_count,
      (1 + (SELECT COUNT(*) FROM course_teachers ct WHERE ct.course_id = courses.id)) AS teacher_count`;

// ================= สร้างวิชา (เฉพาะอาจารย์) =================
router.post('/courses', verifyToken, requireRole('teacher', 'academic_staff'), async (req, res) => {
  const { teacher_id, start_time, end_time, room } = req.body;
  const course_name = cleanText(req.body.course_name); // ชื่อว่าง/ช่องว่างล้วน = ไม่มีชื่อ
  const day_of_week = normalizeDay(req.body.day_of_week);

  // ถ้าเป็นอาจารย์เอง ใช้ id จาก token; ถ้าเป็น staff ต้องระบุว่าสร้างให้อาจารย์คนไหน
  const finalTeacherId = req.user.role === 'teacher' ? req.user.id : teacher_id;
  if (finalTeacherId && !isId(finalTeacherId)) {
    return res.status(400).json({ error: 'รหัสอาจารย์ไม่ถูกต้อง' });
  }

  if (req.body.day_of_week && !day_of_week) {
    return res.status(400).json({ error: 'วันไม่ถูกต้อง (เช่น Monday)' });
  }
  if (!course_name || !finalTeacherId || !day_of_week || !start_time || !end_time) {
    return res.status(400).json({ error: 'กรุณากรอกข้อมูลให้ครบ' });
  }

  if (!isValidTimeRange(start_time, end_time)) {
    return res.status(400).json({ error: 'เวลาไม่ถูกต้อง — เวลาเริ่มต้องมาก่อนเวลาจบ' });
  }

  const teacher = await db.get('SELECT * FROM users WHERE id = ? AND role = ?', finalTeacherId, 'teacher');
  if (!teacher) {
    return res.status(403).json({ error: 'ไม่พบอาจารย์ท่านนี้ หรือไม่มีสิทธิ์สร้างวิชา' });
  }
  // อาจารย์ที่สมัครเองต้องรอแอดมินอนุมัติก่อน (สร้างวิชาให้คนที่ยังใช้งานไม่ได้ = วิชาไม่มีใครจัดการ)
  if (teacher.status !== 'active') {
    return res.status(400).json({
      error: 'อาจารย์ท่านนี้ยังไม่ได้รับอนุมัติให้ใช้งาน — ให้แอดมินอนุมัติบัญชีก่อน จึงสร้างวิชาให้ได้'
    });
  }

  const clash = await findTeacherClash(finalTeacherId, day_of_week, start_time, end_time);
  if (clash) {
    return res.status(409).json({
      error: `อาจารย์มีวิชา "${clash.course_name}" สอนวัน${dayThai(clash.day_of_week)} ${clash.start_time}-${clash.end_time} อยู่แล้ว`
    });
  }

  // ห้องต้องมีในระบบ และว่างในช่วงเวลานั้น (ไม่ระบุห้องก็ได้)
  let roomName = null;
  if (room) {
    const roomRow = await findActiveRoom(room);
    if (!roomRow) {
      return res.status(400).json({ error: `ไม่พบห้อง ${room} หรือห้องปิดใช้งาน` });
    }
    roomName = roomRow.code;
    const roomClash = await findRoomClash(roomName, {
      dayOfWeek: day_of_week,
      startTime: start_time,
      endTime: end_time
    });
    if (roomClash) {
      return res.status(409).json({ error: roomClashMessage(roomName, roomClash) });
    }
  }

  const result = await db.run(
    `
    INSERT INTO courses (course_name, teacher_id, day_of_week, start_time, end_time, room)
    VALUES (?, ?, ?, ?, ?, ?)
  `,
    course_name,
    finalTeacherId,
    day_of_week,
    start_time,
    end_time,
    roomName
  );

  res.json({ message: 'สร้างวิชาสำเร็จ', courseId: result.lastInsertRowid });
});

// ================= แก้ไขวิชา: ชื่อ / วัน / เวลา (academic_staff, admin) =================
// ใช้แก้ตอนคีย์ผิด หรือปรับตารางก่อน/ระหว่างเทอม — อาจารย์แก้เองไม่ได้ (ใช้งดเรียน/สอนชดเชยแทน)
router.put('/courses/:courseId', verifyToken, requireRole('academic_staff', 'admin'), async (req, res) => {
  const { courseId } = req.params;

  const course = await db.get('SELECT * FROM courses WHERE id = ?', courseId);
  if (!course) {
    return res.status(404).json({ error: 'ไม่พบวิชานี้' });
  }

  // ช่องที่ไม่ได้ส่งมา ใช้ค่าเดิม
  const course_name = req.body.course_name !== undefined ? String(req.body.course_name).trim() : course.course_name;
  const day_of_week = req.body.day_of_week !== undefined ? normalizeDay(req.body.day_of_week) : course.day_of_week;
  const start_time = req.body.start_time ?? course.start_time;
  const end_time = req.body.end_time ?? course.end_time;

  if (!course_name) {
    return res.status(400).json({ error: 'กรุณาระบุชื่อวิชา' });
  }
  if (!day_of_week) {
    return res.status(400).json({ error: 'วันไม่ถูกต้อง (เช่น Monday)' });
  }
  if (!isValidTimeRange(start_time, end_time)) {
    return res.status(400).json({ error: 'เวลาไม่ถูกต้อง — เวลาเริ่มต้องมาก่อนเวลาจบ' });
  }

  const scheduleChanged =
    day_of_week !== course.day_of_week || start_time !== course.start_time || end_time !== course.end_time;
  if (!scheduleChanged && course_name === course.course_name) {
    return res.status(400).json({ error: 'ไม่มีข้อมูลที่เปลี่ยนแปลง' });
  }

  if (scheduleChanged) {
    // การงด/ชดเชยที่ยังไม่ถึงวันผูกกับวันเรียนเดิม ต้องยกเลิกก่อน
    const today = localToday();
    const pending =
      (
        await db.get(
          'SELECT COUNT(*) AS n FROM cancelled_classes WHERE course_id = ? AND cancel_date >= ?',
          courseId,
          today
        )
      ).n +
      (
        await db.get(
          'SELECT COUNT(*) AS n FROM makeup_classes WHERE course_id = ? AND (new_date >= ? OR original_date >= ?)',
          courseId,
          today,
          today
        )
      ).n;
    if (pending > 0) {
      return res.status(409).json({
        error: 'วิชานี้มีการงดเรียนหรือคาบชดเชยที่ยังไม่ถึงวัน ให้อาจารย์ยกเลิกรายการเหล่านั้นก่อนเปลี่ยนวัน-เวลา'
      });
    }

    // ผู้สอนทุกคน (เจ้าของ + ผู้สอนร่วม) ต้องว่างทุกสัปดาห์ในเวลาใหม่
    for (const teacher of await courseTeachers(course.id)) {
      const clash = await findTeacherClash(teacher.id, day_of_week, start_time, end_time, course.id);
      if (clash) {
        return res.status(409).json({
          error: `อาจารย์${teacher.name} มีวิชา "${clash.course_name}" สอนวัน${dayThai(clash.day_of_week)} ${clash.start_time}-${clash.end_time} อยู่แล้ว`
        });
      }
    }

    const roomClash = await findRoomClash(course.room, {
      dayOfWeek: day_of_week,
      startTime: start_time,
      endTime: end_time,
      excludeCourseId: course.id
    });
    if (roomClash) {
      return res.status(409).json({ error: roomClashMessage(course.room, roomClash) });
    }

    const conflicts = await findStudentConflicts(course.id, day_of_week, start_time, end_time);
    if (conflicts.length > 0) {
      return res.status(409).json({
        error: 'แก้ไม่ได้ เวลาใหม่ชนกับตารางของนักศึกษาที่ลงวิชานี้',
        conflicts,
        slot: { day_of_week, start_time, end_time }
      });
    }
  }

  await db.run(
    'UPDATE courses SET course_name = ?, day_of_week = ?, start_time = ?, end_time = ? WHERE id = ?',
    course_name,
    day_of_week,
    start_time,
    end_time,
    courseId
  );

  // แจ้งนักศึกษา + อาจารย์ผู้สอน
  const changes = [];
  if (course_name !== course.course_name)
    changes.push(`ชื่อวิชาเปลี่ยนจาก "${course.course_name}" เป็น "${course_name}"`);
  if (scheduleChanged)
    changes.push(
      `เวลาเรียนเปลี่ยนจาก วัน${dayThai(course.day_of_week)} ${course.start_time}-${course.end_time} เป็น วัน${dayThai(day_of_week)} ${start_time}-${end_time} (ห้อง ${course.room || 'ไม่ระบุ'})`
    );
  const message = `แก้ไขวิชา: วิชา "${course_name}" มีการแก้ไขโดยเจ้าหน้าที่\n${changes.join('\n')}`;
  try {
    await notifyStudents(
      [...(await getCourseStudents(courseId)), ...(await courseTeachers(courseId))],
      courseId,
      message,
      { kind: 'course' }
    );
  } catch (err) {
    console.error('แจ้งเตือนไม่สำเร็จ:', err.message);
  }

  res.json({ message: 'แก้ไขวิชาสำเร็จ และแจ้งเตือนนักศึกษากับอาจารย์แล้ว' });
});

// ================= ดูวิชาทั้งหมดของอาจารย์คนหนึ่ง =================
router.get('/courses/teacher/:teacherId', verifyToken, async (req, res) => {
  const { teacherId } = req.params;

  // อาจารย์ดูได้แค่ของตัวเอง แต่ staff/admin ดูของใครก็ได้
  const allowedRoles = ['academic_staff', 'system_admin', 'admin'];
  if (req.user.role === 'teacher' && req.user.id !== parseInt(teacherId)) {
    return res.status(403).json({ error: 'ดูได้แค่วิชาของตัวเองเท่านั้น' });
  }
  if (req.user.role !== 'teacher' && !allowedRoles.includes(req.user.role)) {
    return res.status(403).json({ error: 'ไม่มีสิทธิ์เข้าถึงส่วนนี้' });
  }

  const courses = await db.all(
    `
    SELECT courses.*, (courses.teacher_id = ?) AS is_owner, users.name AS teacher_name, ${CO_TEACHER_NAMES_SQL},
      ${COUNTS_SQL}
    FROM courses JOIN users ON users.id = courses.teacher_id
    WHERE ${TEACHES_SQL}
    ORDER BY courses.id
  `,
    Number(teacherId),
    teacherId,
    teacherId
  );

  res.json(courses);
});

// ================= ดูวิชาทั้งหมดในระบบ (ให้นักศึกษาเลือกลง) =================
router.get(
  '/courses',
  verifyToken,
  requireRole('student', 'teacher', 'academic_staff', 'system_admin', 'admin'),
  async (req, res) => {
    const courses = await db.all(`
    SELECT courses.*, users.name AS teacher_name, ${CO_TEACHER_NAMES_SQL}, ${COUNTS_SQL}
    FROM courses
    JOIN users ON courses.teacher_id = users.id
    ORDER BY courses.id
  `);

    res.json(courses);
  }
);

// ================= เปลี่ยนห้องประจำของวิชา (อาจารย์เจ้าของวิชา, academic_staff, admin) =================
router.patch(
  '/courses/:courseId/room',
  verifyToken,
  requireRole('teacher', 'academic_staff', 'admin'),
  async (req, res) => {
    const { courseId } = req.params;
    const { room, note } = req.body;

    if (!room) {
      return res.status(400).json({ error: 'กรุณาระบุห้อง' });
    }

    const course = await db.get('SELECT * FROM courses WHERE id = ?', courseId);
    if (!course) {
      return res.status(404).json({ error: 'ไม่พบวิชานี้' });
    }
    if (req.user.role === 'teacher' && !(await teachableCourse(course.id, req.user.id))) {
      return res.status(403).json({ error: 'เปลี่ยนห้องได้เฉพาะวิชาที่คุณสอน' });
    }

    const roomRow = await findActiveRoom(room);
    if (!roomRow) {
      return res.status(400).json({ error: `ไม่พบห้อง ${room} หรือห้องปิดใช้งาน` });
    }
    if (course.room && roomRow.code.toLowerCase() === course.room.toLowerCase()) {
      return res.status(400).json({ error: `วิชานี้ใช้ห้อง ${roomRow.code} อยู่แล้ว` });
    }

    // ห้องใหม่ต้องว่างทุกสัปดาห์ในวัน-เวลาเรียนของวิชา (รวมสอบ/ชดเชย/จองในอนาคต)
    const roomClash = await findRoomClash(roomRow.code, {
      dayOfWeek: course.day_of_week,
      startTime: course.start_time,
      endTime: course.end_time,
      excludeCourseId: course.id
    });
    if (roomClash) {
      return res.status(409).json({ error: roomClashMessage(roomRow.code, roomClash) });
    }

    await db.run('UPDATE courses SET room = ? WHERE id = ?', roomRow.code, courseId);

    const noteText = note ? `\nหมายเหตุ: ${note}` : '';
    const message = `ย้ายห้อง: วิชา "${course.course_name}" ย้ายห้องเรียนจาก ${course.room || 'ไม่ระบุ'} เป็น ${roomRow.code} (เรียนวัน${dayThai(course.day_of_week)} ${course.start_time}-${course.end_time} เหมือนเดิม)${noteText}`;
    try {
      // นักศึกษา + ผู้สอนทุกคนของวิชา (ยกเว้นคนที่เปลี่ยนเอง)
      await notifyStudents(
        [...(await getCourseStudents(courseId)), ...(await otherTeachers(courseId, req.user.id))],
        courseId,
        message,
        { kind: 'room' }
      );
    } catch (err) {
      console.error('แจ้งเตือนไม่สำเร็จ:', err.message);
    }

    res.json({ message: `เปลี่ยนห้องเป็น ${roomRow.code} สำเร็จ และแจ้งเตือนนักศึกษาแล้ว` });
  }
);

// ================= อาจารย์ดูตารางเต็มของนักศึกษาทุกคนที่ลงวิชานี้ =================
router.get('/courses/:courseId/students-schedule', verifyToken, async (req, res) => {
  const { courseId } = req.params;

  const course = await db.get('SELECT * FROM courses WHERE id = ?', courseId);
  if (!course) {
    return res.status(404).json({ error: 'ไม่พบวิชานี้' });
  }

  // อาจารย์ดูได้แค่วิชาของตัวเอง ส่วน staff/admin ดูได้ทุกวิชา
  const alwaysAllowed = ['academic_staff', 'system_admin', 'admin'];
  if (req.user.role === 'teacher' && !(await teachableCourse(course.id, req.user.id))) {
    return res.status(403).json({ error: 'คุณไม่มีสิทธิ์ดูตารางของวิชานี้' });
  }
  if (req.user.role !== 'teacher' && !alwaysAllowed.includes(req.user.role)) {
    return res.status(403).json({ error: 'ไม่มีสิทธิ์เข้าถึงส่วนนี้' });
  }

  // ดึงนักศึกษาทุกคนที่ลงทะเบียนวิชานี้
  const students = await db.all(
    `
    SELECT users.id, users.name FROM enrollments
    JOIN users ON enrollments.student_id = users.id
    WHERE enrollments.course_id = ?
  `,
    courseId
  );

  // ดึง "ตารางเต็ม" ของนักศึกษาแต่ละคน (ทุกวิชาที่เขาลงไว้ ไม่ใช่แค่วิชานี้)
  const result = await Promise.all(
    students.map(async student => {
      const schedule = await db.all(
        `
      SELECT courses.course_name, courses.day_of_week, courses.start_time, courses.end_time, courses.room, users.name AS teacher_name
      FROM enrollments
      JOIN courses ON enrollments.course_id = courses.id
      JOIN users ON courses.teacher_id = users.id
      WHERE enrollments.student_id = ?
      ORDER BY courses.day_of_week, courses.start_time
    `,
        student.id
      );

      return {
        studentId: student.id,
        studentName: student.name,
        schedule: schedule
      };
    })
  );

  res.json(result);
});

module.exports = router;
