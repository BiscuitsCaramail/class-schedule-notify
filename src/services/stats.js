// ================= สถิติสำหรับ Dashboard =================
const { localToday, shiftDate, isValidDate } = require('../utils/datetime');

// ช่วงวันที่ (เลือกเอง): ?from=YYYY-MM-DD&to=YYYY-MM-DD — ไม่ใส่ = 90 วันก่อนถึง 30 วันหลังวันนี้
// คืน { from, to } หรือ { error }
function dashboardRange(req) {
  const today = localToday();
  const from = req.query.from || shiftDate(today, -90);
  const to = req.query.to || shiftDate(today, 30);
  if (!isValidDate(from) || !isValidDate(to)) return { error: 'วันที่ไม่ถูกต้อง — เลือกวันที่จากปฏิทิน' };
  if (from > to) return { error: 'วันเริ่มต้องไม่หลังวันสิ้นสุด' };
  if ((new Date(to) - new Date(from)) / 86400000 > 800) return { error: 'ช่วงวันที่ยาวเกินไป (ไม่เกิน 2 ปี)' };
  return { from, to };
}

// สถิติต่อวิชาในช่วงวันที่ (ใส่ใน SELECT ... FROM courses) — ใช้คู่กับ statParams(from, to)
// งด = งดอย่างเดียวไม่มีชดเชย, ฉุกเฉิน = ผู้ดูแลระบบสั่ง
// รายการที่ถูก "ยกเลิก" (undo) ถูกลบออกจากฐานข้อมูลแล้ว จึงไม่ถูกนับ (= ไม่นับการกดพลาด)
const COURSE_STATS_SQL = `
  (SELECT COUNT(*) FROM cancelled_classes cc WHERE cc.course_id = courses.id AND cc.cancel_date BETWEEN ? AND ? AND cc.emergency = 0
     AND NOT EXISTS (SELECT 1 FROM makeup_classes m WHERE m.course_id = courses.id AND m.original_date = cc.cancel_date)) AS cancels,
  (SELECT COUNT(*) FROM cancelled_classes cc WHERE cc.course_id = courses.id AND cc.cancel_date BETWEEN ? AND ? AND cc.emergency = 1) AS emergency_cancels,
  (SELECT COUNT(*) FROM makeup_classes m WHERE m.course_id = courses.id AND m.original_date BETWEEN ? AND ?) AS makeups,
  (SELECT COUNT(*) FROM exams e WHERE e.course_id = courses.id AND e.exam_date BETWEEN ? AND ?) AS exams,
  (SELECT COUNT(*) FROM enrollments en WHERE en.course_id = courses.id) AS students`;
const statParams = (from, to) => [from, to, from, to, from, to, from, to];

module.exports = { dashboardRange, COURSE_STATS_SQL, statParams };
