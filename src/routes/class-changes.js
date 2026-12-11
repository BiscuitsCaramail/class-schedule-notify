// ================= การเปลี่ยนแปลงคาบเรียน: สอบนอกเวลา งดเรียน สอนชดเชย ยกเลิกรายการ และยกเลิกฉุกเฉิน (break-glass) =================
const express = require('express');
const db = require('../db');
const { verifyToken, requireRole } = require('../middleware/auth');
const { idParams } = require('../middleware/validate');
const { notifyStudents } = require('../services/notify');
const { teachableCourse, courseTeachers, otherTeachers } = require('../services/teachers');
const { getCourseStudents } = require('../services/students');
const { checkDatedSlot, busySlots } = require('../services/schedule');
const { findActiveRoom, findRoomClash, roomClashMessage } = require('../services/rooms');
const {
  getDayOfWeekFromDate,
  localToday,
  checkUpcomingDate,
  isValidTimeRange,
  isValidDate,
  shiftDate,
  localNowTime,
  timeToMinutes,
  dayThai,
  thaiDate
} = require('../utils/datetime');

const router = express.Router();
idParams(router, 'courseId', 'examId', 'cancelId', 'makeupId'); // รหัสใน URL ต้องเป็นตัวเลข (ไม่งั้นตอบ 400)

// วันที่ไม่ตรงวันเรียนของวิชา (ข้อความเดียวกันทุกจุด)
const wrongWeekday = (date, course) =>
  `วันที่ ${thaiDate(date)} ไม่ใช่วัน${dayThai(course.day_of_week)} ซึ่งเป็นวันเรียนของวิชานี้`;

// คาบปกติของวันนี้ที่สอนจบไปแล้ว — งด/ย้ายไม่ได้ (หน้าเว็บก็ไม่เสนอวันนี้แล้ว แต่ server ต้องกันเอง)
const endedToday = (date, course) =>
  date === localToday() && timeToMinutes(course.end_time) <= timeToMinutes(localNowTime())
    ? `คาบวันนี้ (${course.start_time}-${course.end_time}) สอนจบไปแล้ว — เลือกวันเรียนครั้งถัดไป`
    : null;

// แจ้งนักศึกษา + ผู้สอนคนอื่นของวิชา แล้วคืนจำนวนผู้รับ ให้หน้าเว็บบอกผู้ใช้ว่าแจ้งไปกี่คน
async function notifyCourse(courseId, actorId, message, opts, students = null) {
  const studentList = students || (await getCourseStudents(courseId));
  const teachers = await otherTeachers(courseId, actorId);
  await notifyStudents([...studentList, ...teachers], courseId, message, opts);
  return { students: studentList.length, teachers: teachers.length };
}

// ================= อาจารย์เพิ่มสอบนอกเวลา =================
router.post('/courses/:courseId/exams', verifyToken, requireRole('teacher'), async (req, res) => {
  const { courseId } = req.params;
  const { exam_date, start_time, end_time, room, note } = req.body;

  if (!exam_date || !start_time || !end_time) {
    return res.status(400).json({ error: 'กรุณากรอกข้อมูลให้ครบ' });
  }

  const dateError = checkUpcomingDate(exam_date, 'วันที่สอบ');
  if (dateError) {
    return res.status(400).json({ error: dateError });
  }

  if (!isValidTimeRange(start_time, end_time)) {
    return res.status(400).json({ error: 'เวลาไม่ถูกต้อง — เวลาเริ่มต้องมาก่อนเวลาจบ' });
  }

  // เช็คว่าวิชานี้เป็นของอาจารย์คนนี้จริง (ใช้ id จาก token)
  const course = await teachableCourse(courseId, req.user.id);
  if (!course) {
    return res.status(403).json({ error: 'ไม่พบวิชานี้ หรือคุณไม่มีสิทธิ์เพิ่มสอบ' });
  }

  let roomName = null;
  if (room) {
    const roomRow = await findActiveRoom(room);
    if (!roomRow) {
      return res.status(400).json({ error: `ไม่พบห้อง ${room} หรือห้องปิดใช้งาน` });
    }
    roomName = roomRow.code;
    // ไม่นับคาบเรียนของวิชาตัวเอง (จัดสอบในห้อง/เวลาเรียนของวิชานี้ได้)
    const roomClash = await findRoomClash(roomName, {
      date: exam_date,
      startTime: start_time,
      endTime: end_time,
      excludeCourseId: course.id
    });
    if (roomClash) {
      return res.status(409).json({ error: roomClashMessage(roomName, roomClash) });
    }
  }

  // อาจารย์ + นักศึกษาทุกคนต้องว่างในวันสอบ (นับตามวันจริง: คาบที่ถูกงดวันนั้นถือว่าว่าง, คาบชดเชย/สอบอื่นวันนั้นถือว่าไม่ว่าง)
  // ไม่นับคาบปกติของวิชานี้เอง — จัดสอบในเวลาเรียนของวิชานี้ได้ (เหมือนกฎเรื่องห้อง)
  const slotError = await checkDatedSlot(course, {
    date: exam_date,
    startTime: start_time,
    endTime: end_time,
    what: 'เพิ่มสอบ'
  });
  if (slotError) {
    return res.status(slotError.status).json(slotError.body);
  }

  const students = await getCourseStudents(courseId);

  // ไม่ชนใครเลย -> บันทึกสอบจริง
  const result = await db.run(
    `
    INSERT INTO exams (course_id, exam_date, start_time, end_time, room, note)
    VALUES (?, ?, ?, ?, ?, ?)
  `,
    courseId,
    exam_date,
    start_time,
    end_time,
    roomName,
    note || null
  );

  // แจ้งเตือนนักศึกษาทุกคน
  const noteText = note ? `\nหมายเหตุ: ${note}` : '';
  const message = `เพิ่มสอบนอกเวลา: วิชา "${course.course_name}" วันที่ ${thaiDate(exam_date)} เวลา ${start_time}-${end_time} ห้อง ${roomName || 'ไม่ระบุ'}${noteText}`;
  const notified = await notifyCourse(courseId, req.user.id, message, { kind: 'exam', date: exam_date }, students);

  res.json({
    message: 'เพิ่มสอบนอกเวลาสำเร็จ และแจ้งเตือนนักศึกษาแล้ว',
    examId: result.lastInsertRowid,
    notifiedStudents: students.map(s => s.name),
    notified
  });
});

// ================= ช่วงที่ผู้สอน/นักศึกษาของวิชาไม่ว่างในสัปดาห์หนึ่ง (ตารางสอนระบายช่องตอนลากคาบไปสอนชดเชย) =================
// week = วันจันทร์ (หรือวันใดก็ได้) ของสัปดาห์ · ส่งแค่จำนวนคน ไม่ส่งรายชื่อ · เช็คจริงยังอยู่ที่ move-once (checkDatedSlot)
router.get('/courses/:courseId/busy', verifyToken, requireRole('teacher'), async (req, res) => {
  const { week } = req.query;
  if (!isValidDate(week)) {
    return res.status(400).json({ error: 'week ไม่ถูกต้อง (รูปแบบ YYYY-MM-DD)' });
  }
  const course = await teachableCourse(req.params.courseId, req.user.id);
  if (!course) {
    return res.status(403).json({ error: 'ไม่พบวิชานี้ หรือคุณไม่ได้สอนวิชานี้' });
  }
  res.json(await busySlots(course, week, shiftDate(week, 6)));
});

// ================= ดูตารางสอบทั้งหมดของวิชา =================
router.get('/courses/:courseId/exams', verifyToken, async (req, res) => {
  const { courseId } = req.params;

  const course = await db.get('SELECT * FROM courses WHERE id = ?', courseId);
  if (!course) {
    return res.status(404).json({ error: 'ไม่พบวิชานี้' });
  }

  // อาจารย์ดูได้แค่วิชาตัวเอง, นักศึกษาดูได้แค่วิชาที่ลงทะเบียน, staff/admin ดูได้ทุกวิชา
  const { role, id } = req.user;
  const allowed =
    (role === 'teacher' && (await teachableCourse(course.id, id))) ||
    (role === 'student' &&
      (await db.get('SELECT 1 FROM enrollments WHERE student_id = ? AND course_id = ?', id, courseId))) ||
    ['academic_staff', 'system_admin', 'admin'].includes(role);
  if (!allowed) {
    return res.status(403).json({ error: 'คุณไม่มีสิทธิ์ดูตารางสอบของวิชานี้' });
  }

  const exams = await db.all(
    `
    SELECT exams.*, courses.course_name, users.name AS teacher_name
    FROM exams
    JOIN courses ON exams.course_id = courses.id
    JOIN users ON courses.teacher_id = users.id
    WHERE exams.course_id = ?
    ORDER BY exams.exam_date, exams.start_time
  `,
    courseId
  );
  res.json(exams);
});

// ================= อาจารย์ยกเลิกเรียนแค่ครั้งเดียว (พักสัปดาห์นี้) =================
router.post('/courses/:courseId/cancel-once', verifyToken, requireRole('teacher'), async (req, res) => {
  const { courseId } = req.params;
  const { cancel_date, reason } = req.body;

  if (!cancel_date) {
    return res.status(400).json({ error: 'กรุณาเลือกวันที่งดเรียน' });
  }

  const dateError = checkUpcomingDate(cancel_date, 'วันที่งดเรียน');
  if (dateError) {
    return res.status(400).json({ error: dateError });
  }

  const course = await teachableCourse(courseId, req.user.id);
  if (!course) {
    return res.status(403).json({ error: 'ไม่พบวิชานี้ หรือคุณไม่มีสิทธิ์ยกเลิก' });
  }

  if (getDayOfWeekFromDate(cancel_date).toLowerCase() !== course.day_of_week.toLowerCase()) {
    return res.status(400).json({ error: wrongWeekday(cancel_date, course) });
  }
  const ended = endedToday(cancel_date, course);
  if (ended) {
    return res.status(400).json({ error: ended });
  }

  // กันยกเลิกซ้ำวันเดียวกัน
  const existing = await db.get(
    'SELECT * FROM cancelled_classes WHERE course_id = ? AND cancel_date = ?',
    courseId,
    cancel_date
  );
  const alreadyCancelled = `วันที่ ${thaiDate(cancel_date)} งดเรียนหรือย้ายไปสอนชดเชยไว้แล้ว`;
  if (existing) {
    return res.status(400).json({ error: alreadyCancelled });
  }

  // ON CONFLICT: กดงดพร้อมกันหลายครั้ง ฐานข้อมูลรับแค่ครั้งเดียว (unique index ใน schema.sql) และแจ้งเตือนครั้งเดียว
  const inserted = await db.run(
    `INSERT INTO cancelled_classes (course_id, cancel_date, reason, cancelled_by) VALUES (?, ?, ?, ?)
     ON CONFLICT (course_id, cancel_date) DO NOTHING`,
    courseId,
    cancel_date,
    reason || null,
    req.user.id
  );
  if (!inserted.changes) {
    return res.status(400).json({ error: alreadyCancelled });
  }

  // แจ้งเตือนนักศึกษาทุกคนที่ลงวิชานี้ + ผู้สอนคนอื่น
  const reasonText = reason ? `\nเหตุผล: ${reason}` : '';
  const message = `งดเรียน: วิชา "${course.course_name}" วันที่ ${thaiDate(cancel_date)} (คาบถัดไปเรียนตามปกติ)${reasonText}`;
  const notified = await notifyCourse(courseId, req.user.id, message, { kind: 'cancel', date: cancel_date });

  // cancelId = หน้าเว็บมีปุ่ม "เลิกงด" ให้กดได้ทันทีหลังบันทึก
  res.json({
    message: `งดเรียนวันที่ ${thaiDate(cancel_date)} แล้ว และแจ้งเตือนนักศึกษาแล้ว`,
    cancelId: inserted.lastInsertRowid,
    notified
  });
});

// ================= อาจารย์ยกเลิกการสอบนอกเวลา =================
router.delete('/courses/:courseId/exams/:examId', verifyToken, requireRole('teacher'), async (req, res) => {
  const { courseId, examId } = req.params;
  const { reason } = req.body || {};

  const course = await teachableCourse(courseId, req.user.id);
  if (!course) {
    return res.status(403).json({ error: 'ไม่พบวิชานี้ หรือคุณไม่มีสิทธิ์ยกเลิก' });
  }

  const exam = await db.get('SELECT * FROM exams WHERE id = ? AND course_id = ?', examId, courseId);
  if (!exam) {
    return res.status(404).json({ error: 'ไม่พบการสอบนี้' });
  }
  if (exam.exam_date < localToday()) {
    return res.status(400).json({ error: 'การสอบนี้ผ่านไปแล้ว ยกเลิกไม่ได้ (เก็บไว้เป็นประวัติ)' });
  }

  await db.run('DELETE FROM exams WHERE id = ?', examId);

  const reasonText = reason ? `\nเหตุผล: ${reason}` : '';
  const message = `ยกเลิกสอบ: วิชา "${course.course_name}" วันที่ ${thaiDate(exam.exam_date)} เวลา ${exam.start_time}-${exam.end_time} ไม่มีสอบแล้ว${reasonText}`;
  const notified = await notifyCourse(courseId, req.user.id, message, { kind: 'exam_cancel', date: exam.exam_date });

  res.json({ message: 'ยกเลิกการสอบสำเร็จ และแจ้งเตือนนักศึกษาแล้ว', notified });
});

// ================= อาจารย์ย้ายเรียนแค่ครั้งเดียว (สอนชดเชย) =================
// convert_cancel: true = วันเดิม "งดเรียน" ไว้แล้ว ขอเพิ่มคาบสอนชดเชยให้คาบที่งดนั้น (ไม่ต้องเลิกงดก่อน แจ้งนักศึกษาครั้งเดียว)
router.post('/courses/:courseId/move-once', verifyToken, requireRole('teacher'), async (req, res) => {
  const { courseId } = req.params;
  const { original_date, new_date, start_time, end_time, room, reason } = req.body;
  const convert = req.body.convert_cancel === true;

  if (!original_date || !new_date || !start_time || !end_time) {
    return res.status(400).json({ error: 'กรุณากรอกข้อมูลให้ครบ' });
  }

  const dateError = checkUpcomingDate(original_date, 'วันที่งดเรียน') || checkUpcomingDate(new_date, 'วันที่สอนชดเชย');
  if (dateError) {
    return res.status(400).json({ error: dateError });
  }

  if (!isValidTimeRange(start_time, end_time)) {
    return res.status(400).json({ error: 'เวลาไม่ถูกต้อง — เวลาเริ่มต้องมาก่อนเวลาจบ' });
  }

  const course = await teachableCourse(courseId, req.user.id);
  if (!course) {
    return res.status(403).json({ error: 'ไม่พบวิชานี้ หรือคุณไม่มีสิทธิ์ย้าย' });
  }

  if (getDayOfWeekFromDate(original_date).toLowerCase() !== course.day_of_week.toLowerCase()) {
    return res.status(400).json({ error: wrongWeekday(original_date, course) });
  }
  // convert = คาบนั้นงดไว้แล้ว (ไม่ได้สอน) นัดชดเชยหลังเวลาเรียนได้
  const ended = !convert && endedToday(original_date, course);
  if (ended) {
    return res.status(400).json({ error: ended });
  }

  // วันเดิมถูกงดหรือย้ายไปแล้ว ห้ามซ้ำ — ยกเว้นขอ "เปลี่ยนการงดเป็นสอนชดเชย" (convert_cancel)
  const existingCancel = await db.get(
    'SELECT * FROM cancelled_classes WHERE course_id = ? AND cancel_date = ?',
    courseId,
    original_date
  );
  const movedAlready = `วันที่ ${thaiDate(original_date)} ย้ายไปสอนชดเชยไว้แล้ว`;
  if (existingCancel && !convert) {
    return res.status(400).json({
      error: `วันที่ ${thaiDate(original_date)} งดเรียนหรือย้ายไปแล้ว — ถ้าต้องการสอนชดเชยคาบที่งดไว้ ให้เปิด "ประวัติการเปลี่ยนแปลง" ของวิชาแล้วกด "สอนชดเชยคาบนี้"`
    });
  }
  if (convert) {
    if (!existingCancel) {
      return res
        .status(400)
        .json({ error: `วันที่ ${thaiDate(original_date)} ยังไม่ได้งดเรียน — ใช้ "สอนชดเชย" ตามปกติได้เลย` });
    }
    if (existingCancel.emergency) {
      return res.status(403).json({
        error: 'การงดเรียนนี้ผู้ดูแลระบบสั่งกรณีฉุกเฉิน อาจารย์เปลี่ยนเองไม่ได้ กรุณาติดต่อผู้ดูแลระบบ'
      });
    }
    if (
      await db.get('SELECT 1 FROM makeup_classes WHERE course_id = ? AND original_date = ?', courseId, original_date)
    ) {
      return res.status(400).json({ error: movedAlready });
    }
  }

  // ไม่ได้ส่ง room มา = ใช้ห้องประจำของวิชา
  let roomName = course.room;
  if (room) {
    const roomRow = await findActiveRoom(room);
    if (!roomRow) {
      return res.status(400).json({ error: `ไม่พบห้อง ${room} หรือห้องปิดใช้งาน` });
    }
    roomName = roomRow.code;
  }
  const roomClash = await findRoomClash(roomName, {
    date: new_date,
    startTime: start_time,
    endTime: end_time,
    excludeCourseId: courseId
  });
  if (roomClash) {
    return res.status(409).json({ error: roomClashMessage(roomName, roomClash) });
  }

  // อาจารย์ + นักศึกษาทุกคนต้องว่างในวันใหม่ (นับตามวันจริง: คาบที่ถูกงดวันนั้นถือว่าว่าง, คาบชดเชย/สอบวันนั้นถือว่าไม่ว่าง)
  const slotError = await checkDatedSlot(course, {
    date: new_date,
    startTime: start_time,
    endTime: end_time,
    what: 'ย้าย'
  });
  if (slotError) {
    return res.status(slotError.status).json(slotError.body);
  }

  const students = await getCourseStudents(courseId);
  const makeupReason = reason || (convert ? existingCancel.reason : null) || null;
  const insertMakeup = () =>
    db.run(
      `
        INSERT INTO makeup_classes (course_id, original_date, new_date, start_time, end_time, room, reason)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (course_id, original_date) DO NOTHING
      `,
      courseId,
      original_date,
      new_date,
      start_time,
      end_time,
      roomName,
      makeupReason
    );

  // บันทึก 2 อย่างแบบ "ทั้งหมดหรือไม่เลย": 1) งดวันเดิม 2) คาบชดเชยวันใหม่
  // คำขอพร้อมกัน: แถวงดวันเดิม/คาบชดเชยชน unique index -> ตัวที่มาทีหลังไม่บันทึกอะไรเลย
  // convert: แถวงดมีอยู่แล้ว — ล็อกแถวนั้นไว้ (กันผู้สอนอีกคนกด "เลิกงด" พร้อมกัน) แล้วเพิ่มแค่คาบชดเชย
  let result;
  try {
    result = await db.transaction(async () => {
      if (convert) {
        const locked = await db.get(
          'SELECT id FROM cancelled_classes WHERE course_id = ? AND cancel_date = ? AND emergency = 0 FOR UPDATE',
          courseId,
          original_date
        );
        if (!locked) {
          throw Object.assign(new Error(`วันที่ ${thaiDate(original_date)} ไม่ได้งดเรียนแล้ว ลองโหลดหน้าใหม่`), {
            status: 400
          });
        }
      } else {
        const cancel = await db.run(
          `INSERT INTO cancelled_classes (course_id, cancel_date, reason, cancelled_by) VALUES (?, ?, ?, ?)
           ON CONFLICT (course_id, cancel_date) DO NOTHING`,
          courseId,
          original_date,
          `ย้ายไปสอนวันที่ ${thaiDate(new_date)} แทน`,
          req.user.id
        );
        if (!cancel.changes) {
          throw Object.assign(new Error(`วันที่ ${thaiDate(original_date)} งดเรียนหรือย้ายไปแล้ว`), { status: 400 });
        }
      }
      const made = await insertMakeup();
      if (!made.changes) throw Object.assign(new Error(movedAlready), { status: 400 });
      return made;
    });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    throw err;
  }

  // แจ้งเตือน
  const reasonText = makeupReason ? `\nเหตุผล: ${makeupReason}` : '';
  const where = `วันที่ ${thaiDate(new_date)} เวลา ${start_time}-${end_time} ห้อง ${roomName || 'ไม่ระบุ'}`;
  const message = convert
    ? `สอนชดเชย: วิชา "${course.course_name}" ที่งดเรียนวันที่ ${thaiDate(original_date)} จะสอนชดเชย${where}${reasonText}\n(คาบถัดไปเรียนตามตารางปกติ)`
    : `ย้ายไปสอนชดเชย: วิชา "${course.course_name}" งดเรียนวันที่ ${thaiDate(original_date)} และไปสอนชดเชย${where}${reasonText}\n(คาบถัดไปเรียนตามตารางปกติ)`;
  const notified = await notifyCourse(courseId, req.user.id, message, { kind: 'makeup', date: new_date }, students);

  res.json({
    message: convert
      ? 'เพิ่มคาบสอนชดเชยสำเร็จ และแจ้งเตือนนักศึกษาแล้ว'
      : 'ย้ายเรียนชดเชยสำเร็จ และแจ้งเตือนนักศึกษาแล้ว',
    makeupClassId: result.lastInsertRowid,
    notified
  });
});

// ================= อาจารย์ยกเลิกการงดเรียน (กลับมาเรียนตามปกติ) =================
router.delete('/courses/:courseId/cancel-once/:cancelId', verifyToken, requireRole('teacher'), async (req, res) => {
  const { courseId, cancelId } = req.params;

  const course = await teachableCourse(courseId, req.user.id);
  if (!course) {
    return res.status(403).json({ error: 'ไม่พบวิชานี้ หรือคุณไม่มีสิทธิ์แก้ไข' });
  }

  const cancel = await db.get('SELECT * FROM cancelled_classes WHERE id = ? AND course_id = ?', cancelId, courseId);
  if (!cancel) {
    return res.status(404).json({ error: 'ไม่พบการงดเรียนนี้' });
  }
  if (cancel.cancel_date < localToday()) {
    return res.status(400).json({ error: 'วันงดเรียนนี้ผ่านไปแล้ว ยกเลิกไม่ได้' });
  }
  if (
    await db.get('SELECT 1 FROM makeup_classes WHERE course_id = ? AND original_date = ?', courseId, cancel.cancel_date)
  ) {
    return res
      .status(400)
      .json({ error: `วันที่ ${thaiDate(cancel.cancel_date)} ย้ายไปสอนชดเชยแล้ว — ให้ยกเลิกคาบชดเชยแทน` });
  }
  if (cancel.emergency) {
    return res
      .status(403)
      .json({ error: 'การงดเรียนนี้ผู้ดูแลระบบสั่งกรณีฉุกเฉิน อาจารย์ยกเลิกเองไม่ได้ กรุณาติดต่อผู้ดูแลระบบ' });
  }

  // ระหว่างที่งดเรียน ห้องอาจถูกจอง/ใช้สอบไปแล้ว
  const roomClash = await findRoomClash(course.room, {
    date: cancel.cancel_date,
    startTime: course.start_time,
    endTime: course.end_time,
    excludeCourseId: course.id
  });
  if (roomClash) {
    return res.status(409).json({ error: `กลับมาเรียนไม่ได้ ${roomClashMessage(course.room, roomClash)}` });
  }

  // ระหว่างที่งดเรียน อาจารย์/นักศึกษาอาจมีคาบชดเชยหรือสอบมาลงช่องนี้แล้ว
  const slotError = await checkDatedSlot(course, {
    date: cancel.cancel_date,
    startTime: course.start_time,
    endTime: course.end_time,
    what: 'กลับมาเรียน'
  });
  if (slotError) {
    return res.status(slotError.status).json(slotError.body);
  }

  await db.run('DELETE FROM cancelled_classes WHERE id = ?', cancelId);

  const message = `กลับมาเรียนปกติ: วิชา "${course.course_name}" วันที่ ${thaiDate(cancel.cancel_date)} ไม่งดแล้ว เรียนตามปกติ เวลา ${course.start_time}-${course.end_time} ห้อง ${course.room || 'ไม่ระบุ'}`;
  let notified = null;
  try {
    notified = await notifyCourse(courseId, req.user.id, message, { kind: 'restore', date: cancel.cancel_date });
  } catch (err) {
    console.error('แจ้งเตือนไม่สำเร็จ:', err.message);
  }

  res.json({ message: 'ยกเลิกการงดเรียนสำเร็จ และแจ้งเตือนนักศึกษาแล้ว', notified });
});

// ================= อาจารย์ยกเลิกคาบสอนชดเชย (วันเดิมกลับมาเรียนตามปกติ) =================
router.delete('/courses/:courseId/makeup/:makeupId', verifyToken, requireRole('teacher'), async (req, res) => {
  const { courseId, makeupId } = req.params;

  const course = await teachableCourse(courseId, req.user.id);
  if (!course) {
    return res.status(403).json({ error: 'ไม่พบวิชานี้ หรือคุณไม่มีสิทธิ์แก้ไข' });
  }

  const makeup = await db.get('SELECT * FROM makeup_classes WHERE id = ? AND course_id = ?', makeupId, courseId);
  if (!makeup) {
    return res.status(404).json({ error: 'ไม่พบคาบชดเชยนี้' });
  }
  if (makeup.original_date < localToday() || makeup.new_date < localToday()) {
    return res.status(400).json({ error: 'วันเดิมหรือวันสอนชดเชยผ่านไปแล้ว ยกเลิกไม่ได้' });
  }

  // ลบคาบชดเชย + การงดวันเดิม แล้วค่อยเช็คห้องของวันเดิม ถ้าห้องไม่ว่างจะย้อนกลับทั้งหมด
  try {
    await db.transaction(async () => {
      await db.run('DELETE FROM makeup_classes WHERE id = ?', makeupId);
      await db.run(
        'DELETE FROM cancelled_classes WHERE course_id = ? AND cancel_date = ?',
        courseId,
        makeup.original_date
      );
      // เช็คห้องภายใน transaction เดียวกัน จึงเห็นว่าคาบชดเชยถูกลบไปแล้ว
      const roomClash = await findRoomClash(course.room, {
        date: makeup.original_date,
        startTime: course.start_time,
        endTime: course.end_time,
        excludeCourseId: course.id
      });
      if (roomClash) {
        throw Object.assign(new Error(`กลับมาเรียนวันเดิมไม่ได้ ${roomClashMessage(course.room, roomClash)}`), {
          status: 409
        });
      }
      // อาจารย์/นักศึกษาต้องว่างในวันเดิมด้วย
      const slotError = await checkDatedSlot(course, {
        date: makeup.original_date,
        startTime: course.start_time,
        endTime: course.end_time,
        what: 'กลับมาเรียนวันเดิม'
      });
      if (slotError) {
        throw Object.assign(new Error(slotError.body.error), { status: slotError.status, body: slotError.body });
      }
    });
  } catch (err) {
    if (err.status) return res.status(err.status).json(err.body || { error: err.message });
    throw err;
  }

  const message = `ยกเลิกคาบชดเชย: วิชา "${course.course_name}" ไม่มีสอนชดเชยวันที่ ${thaiDate(makeup.new_date)} แล้ว — กลับมาเรียนวันที่ ${thaiDate(makeup.original_date)} ตามปกติ เวลา ${course.start_time}-${course.end_time} ห้อง ${course.room || 'ไม่ระบุ'}`;
  let notified = null;
  try {
    notified = await notifyCourse(courseId, req.user.id, message, { kind: 'restore', date: makeup.original_date });
  } catch (err) {
    console.error('แจ้งเตือนไม่สำเร็จ:', err.message);
  }

  res.json({ message: 'ยกเลิกคาบชดเชยสำเร็จ และแจ้งเตือนนักศึกษาแล้ว', notified });
});

// ================= Break-glass: ผู้ดูแลระบบยกเลิกคาบแทนอาจารย์ (ฉุกเฉิน) =================
// บังคับใส่เหตุผล, แจ้งนักศึกษาและอาจารย์ทุกคนในวิชา, log ถูกติดป้ายฉุกเฉิน, อาจารย์ยกเลิกการงดนี้เองไม่ได้
router.post(
  '/staff/courses/:courseId/emergency-cancel',
  verifyToken,
  requireRole('system_admin', 'admin'),
  async (req, res) => {
    const { courseId } = req.params;
    const { cancel_date } = req.body;
    const reason = String(req.body.reason || '').trim();

    if (!cancel_date) {
      return res.status(400).json({ error: 'กรุณาระบุวันที่ต้องการยกเลิก' });
    }
    if (reason.length < 10) {
      return res.status(400).json({ error: 'กรุณาระบุเหตุผลอย่างน้อย 10 ตัวอักษร (บันทึกไว้ตรวจสอบภายหลัง)' });
    }
    const dateError = checkUpcomingDate(cancel_date, 'วันที่ยกเลิก');
    if (dateError) {
      return res.status(400).json({ error: dateError });
    }

    const course = await db.get('SELECT * FROM courses WHERE id = ?', courseId);
    if (!course) {
      return res.status(404).json({ error: 'ไม่พบวิชานี้' });
    }
    if (getDayOfWeekFromDate(cancel_date).toLowerCase() !== course.day_of_week.toLowerCase()) {
      return res.status(400).json({ error: wrongWeekday(cancel_date, course) });
    }
    const ended = endedToday(cancel_date, course);
    if (ended) {
      return res.status(400).json({ error: ended });
    }
    if (
      await db.get('SELECT 1 FROM cancelled_classes WHERE course_id = ? AND cancel_date = ?', courseId, cancel_date)
    ) {
      return res.status(400).json({ error: `วันที่ ${thaiDate(cancel_date)} งดเรียนหรือย้ายไปแล้ว` });
    }

    const inserted = await db.run(
      `INSERT INTO cancelled_classes (course_id, cancel_date, reason, emergency, cancelled_by) VALUES (?, ?, ?, 1, ?)
       ON CONFLICT (course_id, cancel_date) DO NOTHING`,
      courseId,
      cancel_date,
      `[ฉุกเฉิน] ${reason}`,
      req.user.id
    );
    if (!inserted.changes) {
      return res.status(400).json({ error: `วันที่ ${thaiDate(cancel_date)} งดเรียนหรือย้ายไปแล้ว` });
    }
    res.locals.audit = { emergency: true, details: { course: course.course_name } };

    const message = `ด่วน — งดเรียน: วิชา "${course.course_name}" วันที่ ${thaiDate(cancel_date)} (${course.start_time}-${course.end_time}) ผู้ดูแลระบบยกเลิกกรณีฉุกเฉิน\nเหตุผล: ${reason}`;
    try {
      await notifyStudents(
        [...(await getCourseStudents(courseId)), ...(await courseTeachers(courseId))],
        courseId,
        message,
        { kind: 'cancel', date: cancel_date }
      );
    } catch (err) {
      console.error('แจ้งเตือนไม่สำเร็จ:', err.message);
    }
    res.json({ message: 'ยกเลิกคาบกรณีฉุกเฉินแล้ว และแจ้งนักศึกษากับอาจารย์ทุกคนในวิชาแล้ว' });
  }
);

module.exports = router;
