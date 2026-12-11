// ================= เช็คตารางชน (อาจารย์ / นักศึกษา) =================
const db = require('../db');
const { getDayOfWeekFromDate, timeToMinutes, dayThai, thaiDate, shiftDate } = require('../utils/datetime');
const { TEACHES_SQL, courseTeachers } = require('./teachers');
const { getCourseStudents, studentCourses } = require('./students');

// หาวิชาของอาจารย์ที่เวลาทับกับช่วงที่ระบุ (excludeCourseId = วิชาตัวเอง ไม่ต้องเทียบ) — นับวิชาที่สอนร่วมด้วย
async function findTeacherClash(teacherId, dayOfWeek, startTime, endTime, excludeCourseId = null) {
  const courses = await db.all(
    `SELECT * FROM courses WHERE ${TEACHES_SQL} AND id != ?`,
    teacherId,
    teacherId,
    excludeCourseId ?? -1
  );

  return courses.find(
    c =>
      c.day_of_week.toLowerCase() === dayOfWeek.toLowerCase() &&
      timeToMinutes(startTime) < timeToMinutes(c.end_time) &&
      timeToMinutes(endTime) > timeToMinutes(c.start_time)
  );
}

// หาสิ่งที่ใช้เวลาของ "ชุดวิชา" ในวันที่ระบุ (YYYY-MM-DD) ทับช่วงเวลา start-end
// ดูตามวันจริง ไม่ใช่แค่ตารางประจำ:
//   1) คาบปกติของวันนั้น — ยกเว้นคาบที่ถูกงด/ย้ายออกไปในวันนั้นแล้ว (ช่องนั้นว่าง)
//   2) คาบสอนชดเชยที่ย้ายมาลงวันนั้น
//   3) สอบนอกเวลาของวันนั้น
// courses: [{ id, course_name, day_of_week, start_time, end_time, teacher_name? }]
// skipRegularOf: ไม่ต้องนับคาบปกติของวิชานี้ (เช่น วิชาที่กำลังย้าย/คืนคาบ)
// คืน { type, course, when } หรือ undefined ถ้าว่าง
async function findDatedClash(courses, { date, startTime, endTime, skipRegularOf = null }) {
  if (!courses.length) return undefined;
  const overlaps = (s, e) => timeToMinutes(startTime) < timeToMinutes(e) && timeToMinutes(endTime) > timeToMinutes(s);
  const day = getDayOfWeekFromDate(date).toLowerCase();
  const byId = new Map(courses.map(c => [c.id, c]));
  const ids = [...byId.keys()];

  for (const c of courses) {
    if (c.id === Number(skipRegularOf)) continue;
    if (c.day_of_week.toLowerCase() !== day || !overlaps(c.start_time, c.end_time)) continue;
    if (await db.get('SELECT 1 FROM cancelled_classes WHERE course_id = ? AND cancel_date = ?', c.id, date)) continue;
    return { type: 'คาบเรียนปกติ', course: c, when: `ทุกวัน${dayThai(c.day_of_week)} ${c.start_time}-${c.end_time}` };
  }

  const makeup = (
    await db.all('SELECT * FROM makeup_classes WHERE course_id = ANY(?) AND new_date = ?', ids, date)
  ).find(m => overlaps(m.start_time, m.end_time));
  if (makeup) {
    return {
      type: 'คาบสอนชดเชย',
      course: byId.get(makeup.course_id),
      when: `${thaiDate(makeup.new_date)} ${makeup.start_time}-${makeup.end_time}`
    };
  }

  const exam = (await db.all('SELECT * FROM exams WHERE course_id = ANY(?) AND exam_date = ?', ids, date)).find(e =>
    overlaps(e.start_time, e.end_time)
  );
  if (exam) {
    return {
      type: 'สอบ',
      course: byId.get(exam.course_id),
      when: `${thaiDate(exam.exam_date)} ${exam.start_time}-${exam.end_time}`
    };
  }
  return undefined;
}

// วิชาที่อาจารย์สอน (รวมสอนร่วม พร้อมชื่ออาจารย์เจ้าของ) — ใช้กับ findDatedClash
const teacherCourses = teacherId =>
  db.all(
    `SELECT courses.*, users.name AS teacher_name FROM courses JOIN users ON users.id = courses.teacher_id WHERE ${TEACHES_SQL}`,
    teacherId,
    teacherId
  );

// เช็คครบ (ผู้สอนทุกคน + นักศึกษาทุกคนในวิชา) ว่าวิชานี้ใช้ช่วงเวลานี้ในวันที่ระบุได้ไหม
// คืน null ถ้าว่าง หรือ { status, body } สำหรับส่งกลับ
async function checkDatedSlot(course, { date, startTime, endTime, skipOwnRegular = true, what = 'ย้าย' }) {
  const skipRegularOf = skipOwnRegular ? course.id : null;
  // ช่วงที่ขอ — หน้าเว็บใช้เปิดตารางนักศึกษาที่ชนไปที่สัปดาห์นั้น
  const slot = { course_id: course.id, date, start_time: startTime, end_time: endTime };

  // ผู้สอนทุกคนของวิชา (เจ้าของ + ผู้สอนร่วม) ต้องว่าง — รายงานครบทุกคนที่ไม่ว่าง จะได้แก้ทีเดียว
  const teacherConflicts = [];
  for (const teacher of await courseTeachers(course.id)) {
    const tClash = await findDatedClash(await teacherCourses(teacher.id), { date, startTime, endTime, skipRegularOf });
    if (tClash) {
      teacherConflicts.push({
        teacherName: teacher.name,
        type: tClash.type,
        conflictCourseName: tClash.course.course_name,
        conflictTime: tClash.when
      });
    }
  }
  if (teacherConflicts.length) {
    const lines = teacherConflicts.map(
      t => `อาจารย์${t.teacherName} มี${t.type}วิชา "${t.conflictCourseName}" (${t.conflictTime}) อยู่แล้ว`
    );
    return {
      status: 409,
      body: { error: `${what}ไม่ได้ วันที่ ${thaiDate(date)} ${lines.join(' · ')}`, teacherConflicts, slot }
    };
  }

  const conflicts = [];
  for (const student of await getCourseStudents(course.id)) {
    const c = await findDatedClash(await studentCourses(student.id), { date, startTime, endTime, skipRegularOf });
    if (c) {
      conflicts.push({
        studentId: student.id,
        studentName: student.name,
        type: c.type,
        conflictCourseId: c.course.id,
        conflictCourseName: c.course.course_name,
        conflictTeacherName: c.course.teacher_name,
        conflictTime: c.when
      });
    }
  }
  if (conflicts.length) {
    return {
      status: 409,
      body: {
        error: `${what}ไม่ได้ ช่วงเวลานี้ชนกับตารางของนักศึกษา ${conflicts.length} คน ในวันที่ ${thaiDate(date)}`,
        conflicts,
        slot
      }
    };
  }
  return null;
}

// หานักศึกษาในวิชานี้ที่ตารางวิชาอื่น (คาบประจำทุกสัปดาห์) ชนกับวัน-เวลาที่ระบุ
async function findStudentConflicts(courseId, dayOfWeek, startTime, endTime) {
  const conflicts = [];
  for (const student of await getCourseStudents(courseId)) {
    const otherCourses = await db.all(
      `
      SELECT courses.*, users.name AS other_teacher_name
      FROM enrollments
      JOIN courses ON enrollments.course_id = courses.id
      JOIN users ON courses.teacher_id = users.id
      WHERE enrollments.student_id = ? AND courses.id != ?
    `,
      student.id,
      courseId
    );

    const c = otherCourses.find(
      o =>
        o.day_of_week.toLowerCase() === dayOfWeek.toLowerCase() &&
        timeToMinutes(startTime) < timeToMinutes(o.end_time) &&
        timeToMinutes(endTime) > timeToMinutes(o.start_time)
    );
    if (c) {
      conflicts.push({
        studentId: student.id,
        studentName: student.name,
        conflictCourseId: c.id,
        conflictCourseName: c.course_name,
        conflictTeacherName: c.other_teacher_name,
        conflictDay: c.day_of_week,
        conflictTime: `${c.start_time}-${c.end_time}`
      });
    }
  }
  return conflicts;
}

// ช่วงที่ "ไม่ว่าง" ของผู้สอนทุกคน + นักศึกษาทุกคนในวิชา ในแต่ละวันของช่วง from–to (ใช้ระบายช่องตอนลากคาบไปสอนชดเชย)
// กฎเดียวกับ checkDatedSlot: คาบปกติที่ถูกงดวันนั้น = ว่าง · คาบชดเชย/สอบวันนั้น = ไม่ว่าง · ไม่นับคาบปกติของวิชานี้เอง
// คืน [{ date, start, end, who: 'teacher'|'student', course_name, count }] — count = จำนวนคนที่ไม่ว่าง (ไม่ส่งรายชื่อ)
async function busySlots(course, from, to) {
  // วิชาที่แต่ละคนเกี่ยวข้อง: courseId -> { course, teacher: Set, student: Set }
  const owners = new Map();
  const own = (c, who, personId) => {
    if (!owners.has(c.id)) owners.set(c.id, { course: c, teacher: new Set(), student: new Set() });
    owners.get(c.id)[who].add(personId);
  };
  for (const t of await courseTeachers(course.id)) {
    for (const c of await teacherCourses(t.id)) own(c, 'teacher', t.id);
  }
  const students = (await getCourseStudents(course.id)).map(s => s.id);
  if (students.length) {
    const rows = await db.all(
      `SELECT e.student_id, c.* FROM enrollments e JOIN courses c ON c.id = e.course_id WHERE e.student_id = ANY(?)`,
      students
    );
    for (const r of rows) own(r, 'student', r.student_id);
  }
  const ids = [...owners.keys()];
  if (!ids.length) return [];
  const [cancels, makeups, exams] = await Promise.all([
    db.all(
      'SELECT course_id, cancel_date FROM cancelled_classes WHERE course_id = ANY(?) AND cancel_date BETWEEN ? AND ?',
      ids,
      from,
      to
    ),
    db.all(
      'SELECT course_id, new_date AS date, start_time, end_time FROM makeup_classes WHERE course_id = ANY(?) AND new_date BETWEEN ? AND ?',
      ids,
      from,
      to
    ),
    db.all(
      'SELECT course_id, exam_date AS date, start_time, end_time FROM exams WHERE course_id = ANY(?) AND exam_date BETWEEN ? AND ?',
      ids,
      from,
      to
    )
  ]);
  const cancelled = new Set(cancels.map(x => `${x.course_id}|${x.cancel_date}`));

  const out = [];
  const push = (date, start, end, entry) => {
    for (const who of ['teacher', 'student']) {
      if (entry[who].size) {
        out.push({ date, start, end, who, course_name: entry.course.course_name, count: entry[who].size });
      }
    }
  };
  for (let d = from; d <= to; d = shiftDate(d, 1)) {
    const day = getDayOfWeekFromDate(d).toLowerCase();
    for (const [id, entry] of owners) {
      const c = entry.course;
      if (id === course.id || c.day_of_week.toLowerCase() !== day || cancelled.has(`${id}|${d}`)) continue;
      push(d, c.start_time, c.end_time, entry);
    }
  }
  for (const x of [...makeups, ...exams]) push(x.date, x.start_time, x.end_time, owners.get(x.course_id));
  return out.sort((a, b) => a.date.localeCompare(b.date) || timeToMinutes(a.start) - timeToMinutes(b.start));
}

module.exports = { findTeacherClash, findDatedClash, checkDatedSlot, findStudentConflicts, busySlots };
