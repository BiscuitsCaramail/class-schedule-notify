// ================= Security headers: บอกเบราว์เซอร์ให้ช่วยป้องกันการโจมตีฝั่งหน้าเว็บ =================
// - CSP: โหลดสคริปต์ได้เฉพาะจาก server นี้ (ถ้ามีคนแอบฝังสคริปต์ในข้อมูล เบราว์เซอร์จะไม่รัน) และห้ามเว็บอื่นฝังหน้าเรา
// - ฟอนต์ IBM Plex Sans Thai โหลดจาก Google Fonts จึงอนุญาต 2 โดเมนนั้น
// - style-src ต้องมี 'unsafe-inline' เพราะกราฟ/แถบตัวเลขใช้ style="width:..." (ไม่ใช่สคริปต์ จึงเสี่ยงต่ำ)
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'"
].join('; ');

function securityHeaders(req, res, next) {
  res.setHeader('Content-Security-Policy', CSP);
  res.setHeader('X-Frame-Options', 'DENY'); // เบราว์เซอร์รุ่นเก่าที่ไม่รู้จัก frame-ancestors
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  // เข้าผ่าน HTTPS แล้ว -> บอกเบราว์เซอร์ให้ใช้ HTTPS เสมอ 180 วัน (ตอนพัฒนาบน http://localhost จะไม่ส่ง)
  if (req.secure) res.setHeader('Strict-Transport-Security', 'max-age=15552000');
  next();
}

module.exports = { securityHeaders, CSP };
