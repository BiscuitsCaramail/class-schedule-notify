// ================= ผู้สอนของวิชา (เจ้าของ + ผู้สอนร่วม) =================
// เจ้าของวิชาอยู่ที่ courses.teacher_id, ผู้สอนร่วมอยู่ในตาราง course_teachers — ทั้งคู่มีสิทธิ์เรื่องคาบเรียนเท่ากัน
const db = require('../db');

// ใช้ใน WHERE: ส่งรหัสอาจารย์ 2 ครั้ง (สำหรับ ? ทั้ง 2 ตัว)
const TEACHES_SQL =
  '(courses.teacher_id = ? OR courses.id IN (SELECT course_id FROM course_teachers WHERE teacher_id = ?))';

// ชื่อผู้สอนร่วมต่อท้ายผลลัพธ์รายวิชา (ใส่ใน SELECT)
const CO_TEACHER_NAMES_SQL = `(SELECT string_agg(u2.name, ', ' ORDER BY u2.name) FROM course_teachers ct2 JOIN users u2 ON u2.id = ct2.teacher_id WHERE ct2.course_id = courses.id) AS co_teacher_names`;

// วิชานี้ถ้าผู้ใช้เป็นผู้สอน (เจ้าของหรือผู้สอนร่วม) ไม่ใช่คืน undefined
function teachableCourse(courseId, userId) {
  return db.get(`SELECT * FROM courses WHERE id = ? AND ${TEACHES_SQL}`, courseId, userId, userId);
}

// ผู้สอนทุกคนของวิชา [{ id, name, email, phone, is_owner }] — เจ้าของขึ้นก่อน
function courseTeachers(courseId) {
  return db.all(
    `
    SELECT u.id, u.name, u.email, u.phone, 1 AS is_owner FROM courses c JOIN users u ON u.id = c.teacher_id WHERE c.id = ?
    UNION ALL
    SELECT u.id, u.name, u.email, u.phone, 0 AS is_owner FROM course_teachers ct JOIN users u ON u.id = ct.teacher_id WHERE ct.course_id = ?
    ORDER BY is_owner DESC, name
  `,
    courseId,
    courseId
  );
}

// ผู้สอนคนอื่นของวิชา (ไม่รวมคนที่ทำรายการเอง) — ใช้แจ้งเตือนเมื่อผู้สอนคนหนึ่งงด/ชดเชย/จัดสอบ/เปลี่ยนห้อง
async function otherTeachers(courseId, exceptUserId) {
  return (await courseTeachers(courseId)).filter(t => t.id !== exceptUserId);
}

// เพิ่ม/ลบผู้สอนร่วมได้: เจ้าของวิชา, academic_staff, admin
async function canManageTeachers(user, course) {
  if (['academic_staff', 'admin'].includes(user.role)) return true;
  return user.role === 'teacher' && course.teacher_id === user.id;
}

module.exports = {
  TEACHES_SQL,
  CO_TEACHER_NAMES_SQL,
  teachableCourse,
  courseTeachers,
  otherTeachers,
  canManageTeachers
};
