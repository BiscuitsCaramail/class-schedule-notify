// ================= ห้องเรียน: หาห้อง และเช็คห้องชน =================
const db = require('../db');
const { getDayOfWeekFromDate, localToday, timeToMinutes, shiftDate, dayThai, thaiDate } = require('../utils/datetime');

// หาห้องที่เปิดใช้งานจากรหัสห้อง (ไม่สนตัวพิมพ์เล็ก-ใหญ่)
async function findActiveRoom(code) {
  return await db.get('SELECT * FROM rooms WHERE LOWER(code) = LOWER(?) AND is_active = 1', String(code).trim());
}

// หาว่าห้องนี้ถูกใช้ในช่วงเวลาที่ระบุอยู่แล้วไหม คืนรายละเอียดสิ่งที่ชน หรือ undefined ถ้าว่าง
// ระบุ date (YYYY-MM-DD) = ใช้ครั้งเดียว, ระบุ dayOfWeek = คาบประจำทุกสัปดาห์
// เช็คกับ 4 อย่าง: คาบประจำ, สอบ, คาบชดเชย, การจองห้อง
async function findRoomClash(room, { date = null, dayOfWeek = null, startTime, endTime, excludeCourseId = null }) {
  if (!room) return undefined;

  const overlaps = (s, e) => timeToMinutes(startTime) < timeToMinutes(e) && timeToMinutes(endTime) > timeToMinutes(s);
  const day = (date ? getDayOfWeekFromDate(date) : dayOfWeek).toLowerCase();
  const today = localToday();
  // ของที่ใช้ครั้งเดียว (สอบ/ชดเชย/จอง) ชนเมื่อ: วันเดียวกัน หรือ (ถ้าเป็นคาบประจำ) วันในอนาคตที่ตรงกับวันในสัปดาห์
  const sameSlot = d => (date ? d === date : d >= today && getDayOfWeekFromDate(d).toLowerCase() === day);

  // 1) คาบเรียนประจำ
  const courses = await db.all(
    'SELECT * FROM courses WHERE LOWER(room) = LOWER(?) AND id != ?',
    room,
    excludeCourseId ?? -1
  );
  for (const c of courses) {
    if (c.day_of_week.toLowerCase() !== day || !overlaps(c.start_time, c.end_time)) continue;
    // วันนั้นวิชานี้งดเรียน ห้องว่าง
    if (date && (await db.get('SELECT 1 FROM cancelled_classes WHERE course_id = ? AND cancel_date = ?', c.id, date)))
      continue;
    return {
      type: 'คาบเรียนประจำ',
      name: c.course_name,
      when: `ทุกวัน${dayThai(c.day_of_week)} ${c.start_time}-${c.end_time}`
    };
  }

  // 2) สอบนอกเวลา
  const exam = (
    await db.all(
      `
    SELECT exams.*, courses.course_name FROM exams
    JOIN courses ON exams.course_id = courses.id
    WHERE LOWER(exams.room) = LOWER(?)
  `,
      room
    )
  ).find(e => sameSlot(e.exam_date) && overlaps(e.start_time, e.end_time));
  if (exam) {
    return {
      type: 'สอบ',
      name: exam.course_name,
      when: `${thaiDate(exam.exam_date)} ${exam.start_time}-${exam.end_time}`
    };
  }

  // 3) คาบสอนชดเชย
  const makeup = (
    await db.all(
      `
    SELECT makeup_classes.*, courses.course_name FROM makeup_classes
    JOIN courses ON makeup_classes.course_id = courses.id
    WHERE LOWER(makeup_classes.room) = LOWER(?)
  `,
      room
    )
  ).find(m => sameSlot(m.new_date) && overlaps(m.start_time, m.end_time));
  if (makeup) {
    return {
      type: 'คาบชดเชย',
      name: makeup.course_name,
      when: `${thaiDate(makeup.new_date)} ${makeup.start_time}-${makeup.end_time}`
    };
  }

  // 4) การจองห้อง (เฉพาะที่ยังไม่ถูกยกเลิก)
  const booking = (
    await db.all(
      `
    SELECT * FROM room_bookings WHERE LOWER(room_code) = LOWER(?) AND status = 'active'
  `,
      room
    )
  ).find(b => sameSlot(b.booking_date) && overlaps(b.start_time, b.end_time));
  if (booking) {
    return {
      type: 'การจองห้อง',
      name: booking.purpose || 'ไม่ระบุ',
      when: `${thaiDate(booking.booking_date)} ${booking.start_time}-${booking.end_time}`
    };
  }

  return undefined;
}

function roomClashMessage(room, clash) {
  return `ห้อง ${room} ไม่ว่าง: ชนกับ${clash.type} "${clash.name}" ${clash.when}`;
}

// การใช้ทุกห้องในช่วงวันที่ from–to (รวมทั้ง 2 วัน) — ใช้ทำตารางการใช้ห้องรายสัปดาห์
// คืน [{ room, date, type, title, by, owner_id, start_time, end_time, cancelled, moved }] (owner_id = เจ้าของวิชา/คนจอง) เรียงตามห้อง วัน เวลา
// type: 'เรียนปกติ' | 'สอนชดเชย' | 'สอบ' | 'จองห้อง' · คาบปกติที่งด/ย้ายในวันนั้นยังอยู่ แต่ cancelled = true (ห้องว่าง)
async function roomUsageBetween(from, to) {
  const dates = [];
  for (let d = from; d <= to; d = shiftDate(d, 1)) dates.push(d);
  const items = [];

  // 1) คาบเรียนปกติของวิชาที่มีห้องประจำ กระจายลงวันที่ตรงกับวันในสัปดาห์
  const courses = await db.all(`
    SELECT c.id, c.course_name, c.day_of_week, c.start_time, c.end_time, c.room, c.teacher_id, u.name AS teacher_name
    FROM courses c JOIN users u ON u.id = c.teacher_id
    WHERE c.room IS NOT NULL AND c.room <> ''
  `);
  const cancels = await db.all(
    'SELECT course_id, cancel_date FROM cancelled_classes WHERE cancel_date BETWEEN ? AND ?',
    from,
    to
  );
  const movedAway = await db.all(
    'SELECT course_id, original_date FROM makeup_classes WHERE original_date BETWEEN ? AND ?',
    from,
    to
  );
  for (const c of courses) {
    for (const date of dates) {
      if (getDayOfWeekFromDate(date).toLowerCase() !== c.day_of_week.toLowerCase()) continue;
      const moved = movedAway.some(m => m.course_id === c.id && m.original_date === date);
      items.push({
        room: c.room,
        date,
        type: 'เรียนปกติ',
        title: c.course_name,
        by: c.teacher_name,
        owner_id: c.teacher_id,
        start_time: c.start_time,
        end_time: c.end_time,
        cancelled: moved || cancels.some(x => x.course_id === c.id && x.cancel_date === date),
        moved
      });
    }
  }

  // 2) สอนชดเชย, สอบ, การจองห้อง ที่อยู่ในช่วงนี้ (เฉพาะที่ระบุห้อง)
  const once = [
    [
      'สอนชดเชย',
      `SELECT m.room, m.new_date AS date, c.course_name AS title, u.name AS "by", c.teacher_id AS owner_id, m.start_time, m.end_time
       FROM makeup_classes m JOIN courses c ON c.id = m.course_id JOIN users u ON u.id = c.teacher_id
       WHERE m.room IS NOT NULL AND m.room <> '' AND m.new_date BETWEEN ? AND ?`
    ],
    [
      'สอบ',
      `SELECT e.room, e.exam_date AS date, c.course_name AS title, u.name AS "by", c.teacher_id AS owner_id, e.start_time, e.end_time
       FROM exams e JOIN courses c ON c.id = e.course_id JOIN users u ON u.id = c.teacher_id
       WHERE e.room IS NOT NULL AND e.room <> '' AND e.exam_date BETWEEN ? AND ?`
    ],
    [
      'จองห้อง',
      `SELECT b.room_code AS room, b.booking_date AS date, b.purpose AS title, u.name AS "by", b.booked_by AS owner_id, b.start_time, b.end_time
       FROM room_bookings b LEFT JOIN users u ON u.id = b.booked_by
       WHERE b.status = 'active' AND b.booking_date BETWEEN ? AND ?`
    ]
  ];
  for (const [type, sql] of once) {
    for (const row of await db.all(sql, from, to)) {
      items.push({ ...row, type, title: row.title || 'ไม่ระบุ', cancelled: false, moved: false });
    }
  }

  return items.sort(
    (a, b) =>
      a.room.localeCompare(b.room) ||
      a.date.localeCompare(b.date) ||
      timeToMinutes(a.start_time) - timeToMinutes(b.start_time)
  );
}

module.exports = { findActiveRoom, findRoomClash, roomClashMessage, roomUsageBetween };
