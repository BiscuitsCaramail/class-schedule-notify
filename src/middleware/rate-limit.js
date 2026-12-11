// ================= จำกัดจำนวนครั้ง (Rate Limiting) =================
// กันเดารหัสผ่าน / สมัครบัญชีขยะ / ยิงถล่ม server
// เก็บตัวนับในหน่วยความจำของ server (รีสตาร์ทแล้วเริ่มนับใหม่) — พอสำหรับ server เครื่องเดียว
const { rateLimit, ipKeyGenerator } = require('express-rate-limit');

// เวลาที่ต้องรอ (มิลลิวินาที) เป็นข้อความ: นาที — นานเกิน 2 ชั่วโมงบอกเป็นชั่วโมง จะได้ไม่ขึ้น "รอ 1,200 นาที"
function waitTextMs(ms) {
  const minutes = Math.max(1, Math.ceil(ms / 60000));
  return minutes > 120 ? `${Math.ceil(minutes / 60)} ชั่วโมง` : `${minutes} นาที`;
}

function waitText(req) {
  const reset = req.rateLimit?.resetTime?.getTime?.() ?? Date.now() + 60000;
  return waitTextMs(reset - Date.now());
}

// ⚠️ ห้ามใส่ skipFailedRequests กับตัวจำกัดที่กันการ "ส่งของออกไปจริง" (เช่น ส่งอีเมล): client ตัดการเชื่อมต่อก่อนได้คำตอบ
// ตัวนับจะลดลงทั้งที่ของออกไปแล้ว — การส่งอีเมลรหัสยืนยันจึงนับในฐานข้อมูลแทน (services/otp.js reserveOtpSend)
function limiter({ windowMs, limit, message, keyGenerator, skipSuccessfulRequests = false }) {
  return rateLimit({
    windowMs,
    limit,
    skipSuccessfulRequests, // true = นับเฉพาะครั้งที่ล้มเหลว (status >= 400) เช่น รหัสผ่านผิด
    standardHeaders: 'draft-8', // ส่ง header RateLimit บอกโควตาที่เหลือ
    legacyHeaders: false,
    ...(keyGenerator ? { keyGenerator } : {}),
    handler: (req, res) =>
      res.status(429).json({
        error: `${message} กรุณารอประมาณ ${waitText(req)}แล้วลองใหม่`,
        code: 'RATE_LIMITED'
      })
  });
}

const ip = req => ipKeyGenerator(req.ip);

// ล็อกอินผิดซ้ำกับบัญชีเดียวกัน (นับต่อ IP + อีเมล) — ล็อกอินสำเร็จไม่นับ
const loginPerAccount = limiter({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  skipSuccessfulRequests: true,
  keyGenerator: req =>
    `${ip(req)}|${String(req.body?.email || '')
      .trim()
      .toLowerCase()}`,
  message: 'ใส่รหัสผ่านผิดหลายครั้งเกินไป บัญชีนี้ถูกพักการเข้าสู่ระบบชั่วคราว'
});

// ล็อกอินผิดกับบัญชีเดียวกัน นับจากทุกเครื่องรวมกัน (ไม่สน IP) — กันปลอม IP หรือใช้หลายเครื่องช่วยกันเดารหัส
// ตั้งไว้สูงกว่าแบบต่อ IP ผู้ใช้ปกติพิมพ์ผิดไม่ถึง (ข้อเสีย: คนอื่นจงใจพิมพ์ผิดให้บัญชีเราถูกพักได้ 15 นาที)
const loginPerEmail = limiter({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  skipSuccessfulRequests: true,
  keyGenerator: req =>
    `email:${String(req.body?.email || '')
      .trim()
      .toLowerCase()}`,
  message: 'มีการใส่รหัสผ่านผิดกับบัญชีนี้หลายครั้งเกินไป บัญชีถูกพักการเข้าสู่ระบบชั่วคราว'
});

// ล็อกอินผิดจากเครื่องเดียวกันรวมทุกบัญชี (กันไล่เดาหลายบัญชี)
const loginPerIp = limiter({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  skipSuccessfulRequests: true,
  message: 'มีการเข้าสู่ระบบผิดจากเครื่องนี้หลายครั้งเกินไป'
});

// สมัครสมาชิก
const register = limiter({
  windowMs: 60 * 60 * 1000,
  limit: 5,
  message: 'สมัครสมาชิกจากเครื่องนี้หลายครั้งเกินไป'
});

// เปลี่ยนรหัสผ่านตัวเอง ใส่รหัสเดิมผิดซ้ำ (นับต่อผู้ใช้ — ต้องวางหลัง verifyToken)
const passwordChange = limiter({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  skipSuccessfulRequests: true,
  keyGenerator: req => `user:${req.user?.id ?? ip(req)}`,
  message: 'ใส่รหัสผ่านเดิมผิดหลายครั้งเกินไป'
});

// กรอกรหัส OTP ผิด (ต่อ IP + อีเมล) — ตัวรหัสเองก็จำกัด 5 ครั้งต่อรหัสอยู่แล้ว ชั้นนี้กันไล่เดาข้ามรหัส
const otpVerify = limiter({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  skipSuccessfulRequests: true,
  keyGenerator: req =>
    `${ip(req)}|${String(req.body?.email || '')
      .trim()
      .toLowerCase()}`,
  message: 'กรอกรหัสยืนยันผิดหลายครั้งเกินไป'
});

// ขอรหัส OTP ใหม่ (กันส่งอีเมลรัว ๆ ต่อ IP) — เพดานจำนวนอีเมลที่ส่งจริง (ต่ออีเมล/ทั้งระบบ) อยู่ที่ services/otp.js reserveOtpSend
const otpResend = limiter({
  windowMs: 60 * 60 * 1000,
  limit: 5,
  message: 'ขอรหัสยืนยันใหม่หลายครั้งเกินไป'
});

// รายงานปัญหา (นับต่อผู้ใช้ — ต้องวางหลัง verifyToken) กันส่งรายงานขยะท่วมหน้าแอดมิน
const problemReport = limiter({
  windowMs: 60 * 60 * 1000,
  limit: 10,
  keyGenerator: req => `user:${req.user?.id ?? ip(req)}`,
  message: 'ส่งรายงานปัญหาหลายครั้งเกินไป'
});

// API ทั้งหมด (ไฟล์หน้าเว็บไม่นับ) — การใช้งานปกติไม่ถึง
const api = limiter({
  windowMs: 60 * 1000,
  limit: 300,
  message: 'มีการเรียกใช้งานถี่เกินไป'
});

module.exports = {
  loginPerAccount,
  loginPerEmail,
  loginPerIp,
  register,
  passwordChange,
  otpVerify,
  otpResend,
  problemReport,
  api,
  waitTextMs
};
