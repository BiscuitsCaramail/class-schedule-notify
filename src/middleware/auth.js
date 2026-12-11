// ================= ตรวจการเข้าสู่ระบบ (JWT) และสิทธิ์ตาม role =================
const jwt = require('jsonwebtoken');
const db = require('../db');
const config = require('../config');

async function verifyToken(req, res, next) {
  const authHeader = req.headers['authorization'];

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'กรุณาเข้าสู่ระบบก่อน (ไม่พบ token)' });
  }

  const token = authHeader.split(' ')[1];

  let decoded;
  try {
    // รับเฉพาะ HS256 ที่ระบบเซ็นเอง (ไม่เปิดช่องให้สลับอัลกอริทึม)
    decoded = jwt.verify(token, config.auth.jwtSecret, { algorithms: ['HS256'] });
  } catch (err) {
    if (err.name === 'TokenExpiredError') {
      return res.status(401).json({ error: 'หมดเวลาการเข้าสู่ระบบ กรุณาเข้าสู่ระบบใหม่', code: 'TOKEN_EXPIRED' });
    }
    return res.status(401).json({ error: 'Token ไม่ถูกต้อง กรุณาเข้าสู่ระบบใหม่', code: 'TOKEN_INVALID' });
  }

  // บัญชีถูกลบ/ระงับ ใช้งานไม่ได้ทันที และใช้ role ล่าสุดจากฐานข้อมูล (เปลี่ยน role แล้วมีผลทันที)
  // + session ต้องยังอยู่ (ออกจากระบบแล้ว session ถูกลบ -> token เดิมใช้ไม่ได้ทันที)
  const user = await db.get(
    `
    SELECT u.role, u.status, s.id AS sid, s.expires_at AS session_expires_at
    FROM users u LEFT JOIN user_sessions s ON s.id = ? AND s.user_id = u.id
    WHERE u.id = ?
  `,
    String(decoded.sid || ''),
    decoded.id
  );
  if (!user || user.status !== 'active') {
    return res.status(401).json({ error: 'บัญชีนี้ใช้งานไม่ได้แล้ว กรุณาติดต่อเจ้าหน้าที่', code: 'ACCOUNT_DISABLED' });
  }
  if (!user.sid) {
    return res.status(401).json({ error: 'ออกจากระบบแล้ว กรุณาเข้าสู่ระบบใหม่', code: 'SESSION_REVOKED' });
  }
  // session เกินเวลาสูงสุดแล้วใช้ไม่ได้ แม้ token ยังไม่หมดอายุและตัวล้างข้อมูลยังไม่ได้ลบแถว (ล้างวันละครั้ง)
  if (Number(user.session_expires_at) < Math.floor(Date.now() / 1000)) {
    return res.status(401).json({ error: 'เข้าสู่ระบบครบกำหนดแล้ว กรุณาเข้าสู่ระบบใหม่', code: 'SESSION_EXPIRED' });
  }
  // token "จดจำเครื่องนี้" (อายุยาว) มีไว้ให้นักศึกษาเท่านั้น — ถูกเปลี่ยนเป็น role อื่นแล้วต้องเข้าสู่ระบบใหม่
  // ไม่งั้น token 30 วันจะได้สิทธิ์อาจารย์/เจ้าหน้าที่ไปด้วย
  if (decoded.remember && user.role !== 'student') {
    return res.status(401).json({ error: 'สิทธิ์ของบัญชีเปลี่ยนแล้ว กรุณาเข้าสู่ระบบใหม่', code: 'SESSION_REVOKED' });
  }

  req.user = { ...decoded, role: user.role };
  next();
}

function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({ error: 'ไม่มีสิทธิ์เข้าถึงส่วนนี้' });
    }
    next();
  };
}

module.exports = { verifyToken, requireRole };
