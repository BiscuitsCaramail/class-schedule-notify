// ================= ห้องเรียน: จัดการห้อง ค้นหาห้องว่าง ตารางการใช้ห้อง และการจองห้อง =================
const express = require('express');
const db = require('../db');
const { verifyToken, requireRole } = require('../middleware/auth');
const { idParams, isId } = require('../middleware/validate');
const { findActiveRoom, findRoomClash, roomClashMessage, roomUsageBetween } = require('../services/rooms');
const {
  getDayOfWeekFromDate,
  isValidDate,
  checkUpcomingDate,
  timeToMinutes,
  isValidTimeRange,
  localToday,
  shiftDate,
  thaiDate
} = require('../utils/datetime');

const router = express.Router();
idParams(router, 'roomId', 'bookingId'); // รหัสใน URL ต้องเป็นตัวเลข (ไม่งั้นตอบ 400)

// ================= ตารางการใช้ห้องรายสัปดาห์ (ทุกห้อง × จันทร์–อาทิตย์) =================
// GET /rooms/weekly?date=2026-10-08 -> สัปดาห์ที่มีวันนั้น (ไม่ใส่ = สัปดาห์นี้)
// อาจารย์ใช้ดูก่อนเลือกห้องสอนชดเชย/สอบ/ย้ายห้อง · นักศึกษาไม่ต้องใช้ (เห็นห้องในตารางเรียนของตัวเองแล้ว)
router.get(
  '/rooms/weekly',
  verifyToken,
  requireRole('teacher', 'academic_staff', 'room_staff', 'system_admin', 'admin'),
  async (req, res) => {
    const date = req.query.date || localToday();
    if (!isValidDate(date)) {
      return res.status(400).json({ error: 'วันที่ไม่ถูกต้อง — เลือกวันที่จากปฏิทิน' });
    }
    const from = shiftDate(date, -((new Date(date + 'T00:00:00').getDay() + 6) % 7)); // วันจันทร์
    const to = shiftDate(from, 6);
    const days = Array.from({ length: 7 }, (_, i) => {
      const d = shiftDate(from, i);
      return { date: d, day_of_week: getDayOfWeekFromDate(d) };
    });

    const items = await roomUsageBetween(from, to);
    const rooms = await db.all('SELECT code, building, capacity, is_active FROM rooms ORDER BY code');
    // ห้องที่มีการใช้แต่ไม่อยู่ในรายชื่อห้อง (ข้อมูลเก่าก่อนมีระบบห้อง) ก็แสดงด้วย ไม่ให้หาย
    for (const code of new Set(items.map(i => i.room))) {
      if (!rooms.some(r => r.code.toLowerCase() === code.toLowerCase())) {
        rooms.push({ code, building: null, capacity: null, is_active: 1, unlisted: true });
      }
    }

    res.json({ from, to, days, rooms, items });
  }
);

// ================= ห้องเรียน: ดูห้องทั้งหมด (ทุกคนที่ login) =================
router.get('/rooms', verifyToken, async (req, res) => {
  const rooms = await db.all('SELECT * FROM rooms ORDER BY code');

  // แนบรายชื่อวิชาที่ใช้แต่ละห้องเป็นห้องประจำ
  const courses = await db.all(`
    SELECT c.id, c.course_name, c.day_of_week, c.start_time, c.end_time, c.room, u.name AS teacher_name
    FROM courses c JOIN users u ON u.id = c.teacher_id
    WHERE c.room IS NOT NULL
  `);
  for (const r of rooms) {
    r.courses = courses.filter(c => c.room.toLowerCase() === r.code.toLowerCase());
  }

  res.json(rooms);
});

// ================= ห้องเรียน: ห้องว่างในช่วงเวลาที่ระบุ (ทุกคนที่ login) =================
// GET /rooms/available?date=2026-10-26&start=09:00&end=10:00
// หรือ ?day_of_week=Monday (ห้องว่างทุกสัปดาห์) และกรอง &min_capacity=40 ได้
// &exclude_course_id=5 = ไม่นับคาบปกติของวิชานั้น (ฟอร์มสอบ/สอนชดเชยของวิชา ใช้ห้อง-เวลาเรียนของตัวเองได้ เหมือนที่ server เช็คตอนบันทึก)
router.get('/rooms/available', verifyToken, async (req, res) => {
  const { date, day_of_week, start, end, min_capacity, exclude_course_id } = req.query;
  if (exclude_course_id && !isId(exclude_course_id)) {
    return res.status(400).json({ error: 'exclude_course_id ไม่ถูกต้อง' });
  }

  if ((!date && !day_of_week) || !start || !end) {
    return res.status(400).json({ error: 'กรุณาระบุ date (หรือ day_of_week), start, end' });
  }
  if (date && !isValidDate(date)) {
    return res.status(400).json({ error: 'วันที่ไม่ถูกต้อง — เลือกวันที่จากปฏิทิน' });
  }
  const days = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  if (!date && !days.includes(String(day_of_week).toLowerCase())) {
    return res.status(400).json({ error: 'day_of_week ไม่ถูกต้อง (เช่น Monday)' });
  }
  if (!isValidTimeRange(start, end)) {
    return res.status(400).json({ error: 'เวลาไม่ถูกต้อง — เวลาเริ่มต้องมาก่อนเวลาจบ' });
  }

  const minCap = min_capacity ? parseInt(min_capacity) : 0;
  const available = [];
  for (const r of await db.all('SELECT * FROM rooms WHERE is_active = 1 ORDER BY code')) {
    if (minCap && (r.capacity ?? 0) < minCap) continue;
    const clash = await findRoomClash(r.code, {
      date: date || null,
      dayOfWeek: date ? null : day_of_week,
      startTime: start,
      endTime: end,
      excludeCourseId: exclude_course_id ? Number(exclude_course_id) : null
    });
    if (!clash) available.push(r);
  }

  res.json(available);
});

// ================= ห้องเรียน: เพิ่มห้อง =================
router.post('/rooms', verifyToken, requireRole('room_staff', 'admin'), async (req, res) => {
  const { code, building, capacity } = req.body;

  if (!code || !String(code).trim()) {
    return res.status(400).json({ error: 'กรุณาระบุรหัสห้อง' });
  }
  if (capacity != null && (!Number.isInteger(capacity) || capacity <= 0)) {
    return res.status(400).json({ error: 'capacity ต้องเป็นจำนวนเต็มบวก' });
  }
  const roomCode = String(code).trim();
  if (await db.get('SELECT 1 FROM rooms WHERE LOWER(code) = LOWER(?)', roomCode)) {
    return res.status(400).json({ error: `มีห้อง ${roomCode} อยู่แล้ว` });
  }

  const result = await db.run(
    'INSERT INTO rooms (code, building, capacity) VALUES (?, ?, ?)',
    roomCode,
    building || null,
    capacity ?? null
  );

  res.json({ message: `เพิ่มห้อง ${roomCode} สำเร็จ`, roomId: result.lastInsertRowid });
});

// ================= ห้องเรียน: แก้ไขห้อง (แก้รหัสห้องไม่ได้ เพราะวิชา/สอบ/การจองอ้างถึงรหัสอยู่) =================
router.put('/rooms/:roomId', verifyToken, requireRole('room_staff', 'admin'), async (req, res) => {
  const { roomId } = req.params;
  const { building, capacity, is_active } = req.body;

  const room = await db.get('SELECT * FROM rooms WHERE id = ?', roomId);
  if (!room) {
    return res.status(404).json({ error: 'ไม่พบห้องนี้' });
  }
  if (capacity != null && (!Number.isInteger(capacity) || capacity <= 0)) {
    return res.status(400).json({ error: 'capacity ต้องเป็นจำนวนเต็มบวก' });
  }

  await db.run(
    'UPDATE rooms SET building = ?, capacity = ?, is_active = ? WHERE id = ?',
    building !== undefined ? building : room.building,
    capacity !== undefined ? capacity : room.capacity,
    is_active === undefined ? room.is_active : is_active ? 1 : 0,
    roomId
  );

  res.json({ message: `แก้ไขห้อง ${room.code} สำเร็จ` });
});

// ================= ห้องเรียน: ลบห้อง (เฉพาะห้องที่ไม่เคยถูกใช้งาน) =================
router.delete('/rooms/:roomId', verifyToken, requireRole('room_staff', 'admin'), async (req, res) => {
  const { roomId } = req.params;

  const room = await db.get('SELECT * FROM rooms WHERE id = ?', roomId);
  if (!room) {
    return res.status(404).json({ error: 'ไม่พบห้องนี้' });
  }

  const inUse =
    (await db.get('SELECT 1 FROM courses WHERE LOWER(room) = LOWER(?)', room.code)) ||
    (await db.get('SELECT 1 FROM exams WHERE LOWER(room) = LOWER(?)', room.code)) ||
    (await db.get('SELECT 1 FROM makeup_classes WHERE LOWER(room) = LOWER(?)', room.code)) ||
    (await db.get("SELECT 1 FROM room_bookings WHERE LOWER(room_code) = LOWER(?) AND status = 'active'", room.code));

  if (inUse) {
    return res.status(409).json({
      error: `ห้อง ${room.code} มีการใช้งานอยู่ ลบไม่ได้ ให้ปิดใช้งานแทน (PUT /rooms/${roomId} ด้วย is_active: false)`
    });
  }

  await db.run('DELETE FROM rooms WHERE id = ?', roomId);
  res.json({ message: `ลบห้อง ${room.code} สำเร็จ` });
});

// ================= ห้องเรียน: ตารางการใช้ห้องในวันที่ระบุ =================
// GET /rooms/A101/schedule?date=2026-10-19
router.get(
  '/rooms/:code/schedule',
  verifyToken,
  requireRole('room_staff', 'academic_staff', 'system_admin', 'admin'),
  async (req, res) => {
    const { code } = req.params;
    const { date } = req.query;

    if (!date || !isValidDate(date)) {
      return res.status(400).json({ error: 'กรุณาเลือกวันที่' });
    }
    const room = await db.get('SELECT * FROM rooms WHERE LOWER(code) = LOWER(?)', code);
    if (!room) {
      return res.status(404).json({ error: 'ไม่พบห้องนี้' });
    }

    const day = getDayOfWeekFromDate(date);

    const dayCourses = (
      await db.all(
        `
    SELECT c.id, c.course_name, c.day_of_week, c.start_time, c.end_time, u.name AS teacher_name
    FROM courses c JOIN users u ON u.id = c.teacher_id WHERE LOWER(c.room) = LOWER(?)
  `,
        room.code
      )
    ).filter(c => c.day_of_week.toLowerCase() === day.toLowerCase());
    const classes = await Promise.all(
      dayCourses.map(async c => ({
        type: 'เรียนปกติ',
        title: c.course_name,
        by: c.teacher_name,
        start_time: c.start_time,
        end_time: c.end_time,
        cancelled: !!(await db.get(
          'SELECT 1 FROM cancelled_classes WHERE course_id = ? AND cancel_date = ?',
          c.id,
          date
        ))
      }))
    );

    const exams = (
      await db.all(
        `
    SELECT c.course_name AS title, u.name AS "by", e.start_time, e.end_time
    FROM exams e JOIN courses c ON c.id = e.course_id JOIN users u ON u.id = c.teacher_id
    WHERE LOWER(e.room) = LOWER(?) AND e.exam_date = ?
  `,
        room.code,
        date
      )
    ).map(x => ({ type: 'สอบ', ...x }));

    const makeups = (
      await db.all(
        `
    SELECT c.course_name AS title, u.name AS "by", m.start_time, m.end_time
    FROM makeup_classes m JOIN courses c ON c.id = m.course_id JOIN users u ON u.id = c.teacher_id
    WHERE LOWER(m.room) = LOWER(?) AND m.new_date = ?
  `,
        room.code,
        date
      )
    ).map(x => ({ type: 'สอนชดเชย', ...x }));

    // LEFT JOIN เพราะคนจองอาจถูกลบบัญชีไปแล้ว (booked_by = NULL)
    const bookings = (
      await db.all(
        `
    SELECT b.id AS booking_id, b.purpose AS title, u.name AS "by", b.start_time, b.end_time
    FROM room_bookings b LEFT JOIN users u ON u.id = b.booked_by
    WHERE LOWER(b.room_code) = LOWER(?) AND b.booking_date = ? AND b.status = 'active'
  `,
        room.code,
        date
      )
    ).map(x => ({ type: 'จองห้อง', ...x }));

    const schedule = [...classes, ...exams, ...makeups, ...bookings].sort(
      (a, b) => timeToMinutes(a.start_time) - timeToMinutes(b.start_time)
    );

    res.json({ room: room.code, date, day_of_week: day, schedule });
  }
);

// ================= จองห้อง =================
router.post('/room-bookings', verifyToken, requireRole('room_staff', 'admin'), async (req, res) => {
  const { room_code, booking_date, start_time, end_time, purpose } = req.body;

  if (!room_code || !booking_date || !start_time || !end_time) {
    return res.status(400).json({ error: 'กรุณากรอกข้อมูลให้ครบ' });
  }
  const dateError = checkUpcomingDate(booking_date, 'วันที่จอง');
  if (dateError) {
    return res.status(400).json({ error: dateError });
  }
  if (!isValidTimeRange(start_time, end_time)) {
    return res.status(400).json({ error: 'เวลาไม่ถูกต้อง — เวลาเริ่มต้องมาก่อนเวลาจบ' });
  }
  const room = await findActiveRoom(room_code);
  if (!room) {
    return res.status(400).json({ error: `ไม่พบห้อง ${room_code} หรือห้องปิดใช้งาน` });
  }

  const roomClash = await findRoomClash(room.code, { date: booking_date, startTime: start_time, endTime: end_time });
  if (roomClash) {
    return res.status(409).json({ error: roomClashMessage(room.code, roomClash) });
  }

  const result = await db.run(
    `
    INSERT INTO room_bookings (room_code, booked_by, booking_date, start_time, end_time, purpose)
    VALUES (?, ?, ?, ?, ?, ?)
  `,
    room.code,
    req.user.id,
    booking_date,
    start_time,
    end_time,
    purpose || null
  );

  res.json({ message: `จองห้อง ${room.code} สำเร็จ`, bookingId: result.lastInsertRowid });
});

// ================= ดูการจองทั้งหมด (กรองวันที่ได้ด้วย ?date=) =================
router.get('/room-bookings', verifyToken, requireRole('room_staff', 'system_admin', 'admin'), async (req, res) => {
  const { date } = req.query;
  const sql = `
    SELECT b.*, u.name AS booked_by_name FROM room_bookings b
    LEFT JOIN users u ON u.id = b.booked_by
    ${date ? 'WHERE b.booking_date = ?' : ''}
    ORDER BY b.booking_date, b.start_time
  `;
  res.json(date ? await db.all(sql, date) : await db.all(sql));
});

// ================= ยกเลิกการจอง (คืนห้อง) — เปลี่ยนสถานะ ไม่ลบทิ้ง เก็บประวัติไว้ =================
router.patch('/room-bookings/:bookingId/cancel', verifyToken, requireRole('room_staff', 'admin'), async (req, res) => {
  const { bookingId } = req.params;

  const booking = await db.get('SELECT * FROM room_bookings WHERE id = ?', bookingId);
  if (!booking) {
    return res.status(404).json({ error: 'ไม่พบการจองนี้' });
  }
  if (booking.status === 'cancelled') {
    return res.status(400).json({ error: 'การจองนี้ถูกยกเลิกไปแล้ว' });
  }

  await db.run("UPDATE room_bookings SET status = 'cancelled' WHERE id = ?", bookingId);
  res.json({ message: `ยกเลิกการจองห้อง ${booking.room_code} วันที่ ${thaiDate(booking.booking_date)} สำเร็จ` });
});

module.exports = router;
