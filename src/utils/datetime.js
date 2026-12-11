// ================= วันที่และเวลา =================
// วันที่ใช้รูปแบบ YYYY-MM-DD, เวลาใช้ HH:MM (24 ชั่วโมง) ทั้งระบบ

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

// เขตเวลาของมหาวิทยาลัย — "วันนี้" ต้องนับตามเวลาไทยเสมอ แม้ server อยู่ต่างประเทศ/ตั้งเป็น UTC
// (Railway, Render ใช้ UTC: ช่วง 00:00–07:00 ไทย เครื่องยังเป็น "เมื่อวาน") เปลี่ยนได้ด้วย APP_TIMEZONE
const APP_TIMEZONE = process.env.APP_TIMEZONE || 'Asia/Bangkok';

// "2026-10-05" -> "Monday" (อ่านเป็นเวลาท้องถิ่น ไม่ใช่ UTC)
function getDayOfWeekFromDate(dateStr) {
  const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const date = new Date(dateStr + 'T00:00:00');
  return days[date.getDay()];
}

// วันนี้ตามเวลาไทย (APP_TIMEZONE) รูปแบบ YYYY-MM-DD — ไม่ขึ้นกับเขตเวลาของเครื่อง server
function localToday() {
  return new Date().toLocaleDateString('sv-SE', { timeZone: APP_TIMEZONE });
}

// บวก/ลบจำนวนวัน: shiftDate('2026-10-05', -90)
function shiftDate(dateStr, days) {
  const d = new Date(dateStr + 'T00:00:00');
  d.setDate(d.getDate() + days);
  return d.toLocaleDateString('sv-SE');
}

// เช็ครูปแบบ YYYY-MM-DD และเป็นวันที่มีอยู่จริง (กัน 2026-02-30)
function isValidDate(dateStr) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr))) return false;
  const d = new Date(dateStr + 'T00:00:00');
  return !isNaN(d) && d.toLocaleDateString('sv-SE') === dateStr;
}

// คืนข้อความ error ถ้าวันที่ใช้ไม่ได้ (ผิดรูปแบบ หรือผ่านไปแล้ว) ใช้ได้คืน null
function checkUpcomingDate(dateStr, label) {
  if (!isValidDate(dateStr)) return `${label}ไม่ถูกต้อง — เลือกวันที่จากปฏิทิน`;
  if (dateStr < localToday()) return `${label}ผ่านไปแล้ว`;
  return null;
}

// "09:30" -> 570 (นาทีนับจากเที่ยงคืน) เทียบเวลาด้วยตัวเลขเสมอ ห้ามเทียบข้อความตรง ๆ
function timeToMinutes(timeStr) {
  const [hours, minutes] = timeStr.split(':').map(Number);
  return hours * 60 + minutes;
}

// เช็ครูปแบบ HH:MM และเวลาเริ่มต้องก่อนเวลาจบ
function isValidTimeRange(startTime, endTime) {
  const pattern = /^([01]?\d|2[0-3]):[0-5]\d$/;
  if (!pattern.test(startTime) || !pattern.test(endTime)) return false;
  return timeToMinutes(startTime) < timeToMinutes(endTime);
}

// ชื่อวันมาตรฐาน (monday / MONDAY -> Monday) ไม่ใช่ชื่อวันคืน null
function normalizeDay(day) {
  return (
    WEEKDAYS.find(
      d =>
        d.toLowerCase() ===
        String(day || '')
          .trim()
          .toLowerCase()
    ) || null
  );
}

// จำนวนวันในสัปดาห์นั้น (เช่น จันทร์) ที่อยู่ในช่วง from-to = จำนวนคาบตามตาราง
function countWeekdays(from, to, dayName) {
  const days = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  const target = days.indexOf(String(dayName).toLowerCase());
  let n = 0;
  for (let d = new Date(from + 'T00:00:00'); d <= new Date(to + 'T00:00:00'); d.setDate(d.getDate() + 1)) {
    if (d.getDay() === target) n++;
  }
  return n;
}

// ---------- ข้อความถึงผู้ใช้ (error / แจ้งเตือน / อีเมล) ต้องเป็นภาษาไทย ----------
// ข้อมูลในฐานข้อมูลยังเก็บ Monday / 2026-10-22 เหมือนเดิม แปลงเฉพาะตอนเขียนข้อความ
const DAY_TH = {
  monday: 'จันทร์',
  tuesday: 'อังคาร',
  wednesday: 'พุธ',
  thursday: 'พฤหัสบดี',
  friday: 'ศุกร์',
  saturday: 'เสาร์',
  sunday: 'อาทิตย์'
};

// "Monday" -> "จันทร์" (ไม่รู้จักคืนค่าเดิม)
function dayThai(day) {
  return DAY_TH[String(day || '').toLowerCase()] || day;
}

// เวลาตอนนี้ตามเวลาไทย "HH:MM" (ใช้เช็คว่าคาบวันนี้สอนจบไปแล้วหรือยัง)
function localNowTime() {
  return new Date().toLocaleTimeString('sv-SE', { timeZone: APP_TIMEZONE, hour: '2-digit', minute: '2-digit' });
}

// "2026-10-22" -> "พฤ. 22 ต.ค. 2569" (รูปแบบเดียวกับหน้าเว็บ fmtDate)
function thaiDate(dateStr) {
  if (!isValidDate(dateStr)) return dateStr;
  return new Date(dateStr + 'T00:00:00').toLocaleDateString('th-TH', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric'
  });
}

module.exports = {
  WEEKDAYS,
  dayThai,
  thaiDate,
  getDayOfWeekFromDate,
  localToday,
  localNowTime,
  shiftDate,
  isValidDate,
  checkUpcomingDate,
  timeToMinutes,
  isValidTimeRange,
  normalizeDay,
  countWeekdays
};
