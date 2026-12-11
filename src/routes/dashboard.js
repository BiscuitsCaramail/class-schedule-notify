// ================= Dashboard: สถิติของอาจารย์ และภาพรวมระบบสำหรับผู้ดูแล =================
const express = require('express');
const db = require('../db');
const { verifyToken, requireRole } = require('../middleware/auth');
const { TEACHES_SQL } = require('../services/teachers');
const { dashboardRange, COURSE_STATS_SQL, statParams } = require('../services/stats');
const { localToday, countWeekdays } = require('../utils/datetime');

const router = express.Router();

// ================= Dashboard อาจารย์: สถิติงด/ชดเชย/สอบ ของวิชาที่ตนสอน =================
router.get('/teacher/dashboard', verifyToken, requireRole('teacher'), async (req, res) => {
  const range = dashboardRange(req);
  if (range.error) return res.status(400).json({ error: range.error });
  const { from, to } = range;

  const courses = (
    await db.all(
      `
    SELECT courses.id, courses.course_name, courses.day_of_week, courses.start_time, courses.end_time, courses.room,
           (courses.teacher_id = ?) AS is_owner, ${COURSE_STATS_SQL}
    FROM courses WHERE ${TEACHES_SQL}
    ORDER BY courses.course_name
  `,
      req.user.id,
      ...statParams(from, to),
      req.user.id,
      req.user.id
    )
  ).map(c => ({ ...c, sessions: countWeekdays(from, to, c.day_of_week) }));

  const totals = courses.reduce(
    (t, c) => {
      for (const k of ['sessions', 'cancels', 'emergency_cancels', 'makeups', 'exams']) t[k] += c[k];
      return t;
    },
    { sessions: 0, cancels: 0, emergency_cancels: 0, makeups: 0, exams: 0 }
  );

  // แยกรายเดือน (ใช้ทำกราฟ)
  const monthly = await db.all(
    `
    SELECT month, SUM(cancels) AS cancels, SUM(makeups) AS makeups, SUM(emergency_cancels) AS emergency_cancels FROM (
      SELECT substr(cc.cancel_date, 1, 7) AS month,
             CASE WHEN cc.emergency = 0 AND NOT EXISTS (SELECT 1 FROM makeup_classes m WHERE m.course_id = cc.course_id AND m.original_date = cc.cancel_date) THEN 1 ELSE 0 END AS cancels,
             0 AS makeups,
             CASE WHEN cc.emergency = 1 THEN 1 ELSE 0 END AS emergency_cancels
      FROM cancelled_classes cc JOIN courses ON courses.id = cc.course_id
      WHERE cc.cancel_date BETWEEN ? AND ? AND ${TEACHES_SQL}
      UNION ALL
      SELECT substr(m.original_date, 1, 7), 0, 1, 0
      FROM makeup_classes m JOIN courses ON courses.id = m.course_id
      WHERE m.original_date BETWEEN ? AND ? AND ${TEACHES_SQL}
    ) x GROUP BY month ORDER BY month
  `,
    from,
    to,
    req.user.id,
    req.user.id,
    from,
    to,
    req.user.id,
    req.user.id
  );

  res.json({ from, to, totals, courses, monthly });
});

// ================= Dashboard admin: ภาพรวมระบบ =================
router.get('/admin/dashboard', verifyToken, requireRole('admin', 'system_admin'), async (req, res) => {
  const range = dashboardRange(req);
  if (range.error) return res.status(400).json({ error: range.error });
  const { from, to } = range;
  const today = localToday();
  const count = async (sql, ...params) => (await db.get(sql, ...params)).n;

  const usersByRole = await db.all(`
    SELECT role, COUNT(*) AS total,
           SUM(CASE WHEN status = 'active' AND email_verified = 1 THEN 1 ELSE 0 END) AS active
    FROM users GROUP BY role ORDER BY role
  `);

  const overview = {
    users: await count('SELECT COUNT(*) AS n FROM users'),
    pendingTeachers: await count("SELECT COUNT(*) AS n FROM users WHERE status = 'pending' AND email_verified = 1"),
    unverified: await count('SELECT COUNT(*) AS n FROM users WHERE email_verified = 0'),
    courses: await count('SELECT COUNT(*) AS n FROM courses'),
    coTaughtCourses: await count('SELECT COUNT(DISTINCT course_id) AS n FROM course_teachers'),
    enrollments: await count('SELECT COUNT(*) AS n FROM enrollments'),
    rooms: await count('SELECT COUNT(*) AS n FROM rooms'),
    activeRooms: await count('SELECT COUNT(*) AS n FROM rooms WHERE is_active = 1'),
    upcomingBookings: await count(
      "SELECT COUNT(*) AS n FROM room_bookings WHERE status = 'active' AND booking_date >= ?",
      today
    )
  };

  const period = {
    cancels: await count(
      `SELECT COUNT(*) AS n FROM cancelled_classes cc WHERE cc.cancel_date BETWEEN ? AND ? AND cc.emergency = 0
      AND NOT EXISTS (SELECT 1 FROM makeup_classes m WHERE m.course_id = cc.course_id AND m.original_date = cc.cancel_date)`,
      from,
      to
    ),
    emergencyCancels: await count(
      'SELECT COUNT(*) AS n FROM cancelled_classes WHERE cancel_date BETWEEN ? AND ? AND emergency = 1',
      from,
      to
    ),
    makeups: await count('SELECT COUNT(*) AS n FROM makeup_classes WHERE original_date BETWEEN ? AND ?', from, to),
    exams: await count('SELECT COUNT(*) AS n FROM exams WHERE exam_date BETWEEN ? AND ?', from, to),
    bookings: await count(
      "SELECT COUNT(*) AS n FROM room_bookings WHERE status = 'active' AND booking_date BETWEEN ? AND ?",
      from,
      to
    ),
    notifications: await count(
      'SELECT COUNT(*) AS n FROM notifications WHERE substr(sent_at, 1, 10) BETWEEN ? AND ?',
      from,
      to
    )
  };

  // อาจารย์ที่มีการงด/ชดเชยมากที่สุด (นับตามเจ้าของวิชา)
  const topTeachers = await db.all(
    `
    SELECT users.id, users.name, COUNT(DISTINCT courses.id) AS courses,
           SUM(s.cancels) AS cancels, SUM(s.makeups) AS makeups, SUM(s.emergency_cancels) AS emergency_cancels
    FROM courses
    JOIN users ON users.id = courses.teacher_id
    JOIN LATERAL (SELECT ${COURSE_STATS_SQL}) s ON true
    GROUP BY users.id, users.name
    HAVING SUM(s.cancels) + SUM(s.makeups) + SUM(s.emergency_cancels) > 0
    ORDER BY SUM(s.cancels) + SUM(s.makeups) DESC, users.name
    LIMIT 10
  `,
    ...statParams(from, to)
  );

  const recentActivity = await db.all(
    'SELECT id, user_name, user_role, action, emergency, created_at FROM audit_logs ORDER BY id DESC LIMIT 10'
  );

  // รายงานปัญหาที่ยังไม่แก้ไข (ขึ้นแจ้งเตือนบนหน้าแรกของผู้ดูแล)
  const reports = {
    open: await count("SELECT COUNT(*) AS n FROM problem_reports WHERE status = 'open'"),
    inProgress: await count("SELECT COUNT(*) AS n FROM problem_reports WHERE status = 'in_progress'"),
    resolved: await count("SELECT COUNT(*) AS n FROM problem_reports WHERE status = 'resolved'"),
    recent: await db.all(
      `SELECT id, user_name, user_role, category, title, status, created_at FROM problem_reports
       WHERE status IN ('open', 'in_progress') ORDER BY id DESC LIMIT 5`
    )
  };

  res.json({ from, to, overview, usersByRole, period, topTeachers, recentActivity, reports });
});

module.exports = router;
