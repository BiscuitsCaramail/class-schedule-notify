// ================= token เข้าสู่ระบบ (JWT) =================
// token อายุสั้น (ค่าเริ่มต้น 1 ชม.) หน้าเว็บต่ออายุให้ระหว่างใช้งาน แต่ต่อได้ไม่เกิน sessionMaxHours นับจากล็อกอิน
const jwt = require('jsonwebtoken');
const config = require('../config');

// sessionStart = เวลาล็อกอิน (วินาที) ใช้จำกัดเวลาใช้งานต่อเนื่อง
// sid = เลข session ในตาราง user_sessions (ออกจากระบบ = ลบแถวนั้น token ที่มี sid นี้ใช้ไม่ได้ทันที)
// remember = นักศึกษาติ๊ก "จดจำเครื่องนี้": token อายุ rememberDays (ปิดเว็บไปหลายวันกลับมาก็ยังอยู่ในระบบ)
//   ยังถอนได้ทันทีเหมือนเดิม — verifyToken เช็คแถวใน user_sessions ทุกคำขอ (ออกจากระบบ / เปลี่ยนรหัส = ลบแถว)
function issueToken(user, sessionStart, sid, { remember = false } = {}) {
  const payload = { id: user.id, role: user.role, sessionStart, sid, ...(remember ? { remember: true } : {}) };
  const token = jwt.sign(payload, config.auth.jwtSecret, {
    algorithm: 'HS256', // ต้องตรงกับ algorithms ที่ middleware/auth.js ยอมรับ
    expiresIn: remember ? `${config.auth.rememberDays}d` : config.auth.tokenExpiresIn
  });

  // ต่ออายุตอนใกล้ครบเวลาสูงสุด: exp นับจากตอนนี้จะเลยเวลาของ session (ต่ออายุที่วันที่ 29.9 ได้ token ไปถึงวันที่ 59.9)
  // จึงตัด exp ไว้ที่ sessionStart + อายุสูงสุดของ session · เหลือเวลาน้อยกว่า 1 วินาทีก็ให้ 1 วินาที (ไม่ออก token ที่หมดอายุแล้ว)
  const { iat, exp } = jwt.decode(token);
  const limit = Math.max(sessionStart + sessionMaxSeconds({ remember, role: user.role }), iat + 1);
  if (exp <= limit) return token;
  return jwt.sign({ ...payload, iat, exp: limit }, config.auth.jwtSecret, { algorithm: 'HS256' });
}

// อายุสูงสุดของ session (วินาที) — จดจำเครื่องได้เฉพาะบัญชีนักศึกษา (หน้าที่ส่วนใหญ่อ่านอย่างเดียว)
function sessionMaxSeconds({ remember, role }) {
  return remember && role === 'student' ? config.auth.rememberDays * 86400 : config.auth.sessionMaxHours * 3600;
}

module.exports = { issueToken, sessionMaxSeconds };
