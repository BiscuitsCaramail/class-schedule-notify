// ================= จัดการ error ที่ไม่ได้ดักไว้ (ต้องวางหลัง route ทั้งหมด) =================
const { errorLogLine } = require('../utils/privacy');

// เช่น ฐานข้อมูลล่ม, JSON ที่ส่งมาผิดรูปแบบ — ตอบเป็น JSON เสมอ ไม่ส่งรายละเอียดภายในออกไป
// log เฉพาะ error 5xx และใช้ req.path (ไม่รวม query string ที่อาจมีอีเมล/เบอร์) — ดู utils/privacy.js errorLogLine
// ต้องมี 4 พารามิเตอร์ (รวม next ที่ไม่ได้ใช้) Express ถึงจะรู้ว่าเป็นตัวจัดการ error
function errorHandler(err, req, res, next) {
  const status = err.status || err.statusCode || 500;
  if (status >= 500) console.error(errorLogLine(req.method, req.path, err));
  res.status(status).json({
    error: status >= 500 ? 'เกิดข้อผิดพลาดภายในระบบ กรุณาลองใหม่' : 'ข้อมูลที่ส่งมาไม่ถูกต้อง'
  });
}

module.exports = { errorHandler };
