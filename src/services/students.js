// ================= นักศึกษาในวิชา และสิทธิ์ดูข้อมูลนักศึกษา =================
const db = require('../db');
const { TEACHES_SQL } = require('./teachers');

// นักศึกษาทุกคนในวิชา (ใช้ส่งแจ้งเตือน / เช็คตารางชน)
async function getCourseStudents(courseId) {
  return await db.all(
    `
    SELECT users.id, users.name, users.email, users.phone FROM enrollments
    JOIN users ON enrollments.student_id = users.id
    WHERE enrollments.course_id = ?
  `,
    courseId
  );
}

// วิชาที่นักศึกษาลงไว้ (พร้อมชื่ออาจารย์)
const studentCourses = studentId =>
  db.all(
    `
  SELECT courses.*, users.name AS teacher_name
  FROM enrollments
  JOIN courses ON enrollments.course_id = courses.id
  JOIN users ON courses.teacher_id = users.id
  WHERE enrollments.student_id = ?
`,
    studentId
  );

// ผู้ใช้ที่ล็อกอินดูข้อมูลของนักศึกษาคนนี้ได้ไหม
// นักศึกษาดูได้แค่ของตัวเอง, อาจารย์ดูได้เฉพาะนักศึกษาที่ลงวิชาที่ตนสอน, staff/admin ดูของใครก็ได้
async function canViewStudent(user, studentId) {
  if (user.role === 'student') return user.id === parseInt(studentId);
  if (user.role === 'teacher') {
    return !!(await db.get(
      `
      SELECT 1 FROM enrollments
      JOIN courses ON enrollments.course_id = courses.id
      WHERE enrollments.student_id = ? AND ${TEACHES_SQL}
    `,
      studentId,
      user.id,
      user.id
    ));
  }
  return ['academic_staff', 'system_admin', 'admin'].includes(user.role);
}

module.exports = { getCourseStudents, studentCourses, canViewStudent };
