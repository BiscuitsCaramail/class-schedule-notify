// ================= ประกอบแอป Express: middleware + หน้าเว็บ + API ทั้งหมด =================
const path = require('path');
const express = require('express');
const config = require('./config');
const limits = require('./middleware/rate-limit');
const { auditMiddleware } = require('./middleware/audit');
const { errorHandler } = require('./middleware/error-handler');
const { securityHeaders } = require('./middleware/security-headers');
const { validateBody } = require('./middleware/validate');

// API แยกตามเรื่อง (แต่ละไฟล์ประกาศ path เต็มของตัวเอง เช่น /courses/:courseId/exams)
const routes = [
  require('./routes/auth'),
  require('./routes/courses'),
  require('./routes/course-teachers'),
  require('./routes/class-changes'),
  require('./routes/students'),
  require('./routes/teachers'),
  require('./routes/admin'),
  require('./routes/dashboard'),
  require('./routes/notifications'),
  require('./routes/reports'),
  require('./routes/rooms')
];

function createApp() {
  const app = express();

  // ให้ req.ip เป็น IP จริงของผู้ใช้ (ใช้กับ rate limit) และ req.secure รู้ว่าเข้าผ่าน HTTPS (ใช้ส่ง HSTS)
  // ค่าเริ่มต้น 1 = อยู่หลัง proxy 1 ชั้น (Railway/Render) · เปิด server ตรงให้ตั้ง TRUST_PROXY=false (ดู config.js)
  app.set('trust proxy', config.trustProxy);
  app.disable('x-powered-by'); // ไม่บอกคนนอกว่าใช้ Express
  app.use(securityHeaders);
  app.use(express.json());
  app.use(validateBody); // body ต้องเป็นค่าธรรมดา + ความยาวไม่เกินกำหนด (middleware/validate.js)

  // หน้าเว็บ + Bootstrap/ไอคอนจาก node_modules (ไม่ต้องพึ่ง CDN)
  app.use(express.static(path.join(config.rootDir, 'public')));
  app.use('/vendor/bootstrap', express.static(path.join(config.rootDir, 'node_modules/bootstrap/dist')));
  app.use('/vendor/bootstrap-icons', express.static(path.join(config.rootDir, 'node_modules/bootstrap-icons/font')));

  // จำกัดจำนวนครั้งเรียก API (ไฟล์หน้าเว็บข้างบนไม่นับ) + บันทึกทุกการเปลี่ยนแปลงลง audit_logs
  app.use(limits.api);
  app.use(auditMiddleware);

  for (const router of routes) app.use(router);

  // ไม่พบ endpoint
  app.use((req, res) => {
    res.status(404).json({ error: 'ไม่พบ endpoint นี้' });
  });

  // error ที่ไม่ได้ดักไว้ (เช่น ฐานข้อมูลล่ม, JSON ที่ส่งมาผิดรูปแบบ) — log แบบไม่มีข้อมูลส่วนตัว ดู middleware/error-handler.js
  app.use(errorHandler);

  return app;
}

module.exports = { createApp };
