// ================= ค่าตั้งค่าของระบบ (อ่านจาก .env ที่เดียว) =================
// ไฟล์อื่นใช้ config.xxx แทนการอ่าน process.env เอง — ดูตัวอย่างค่าใน .env.example
const path = require('path');

require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });

const env = process.env.NODE_ENV || 'development';

// TRUST_PROXY: มีตัวรับเว็บ (proxy) อยู่หน้าระบบกี่ชั้น — ใช้หา IP จริงของผู้ใช้สำหรับ rate limit
//   ว่าง = 1 (Railway / Render มี proxy 1 ชั้น) · false = ไม่มี proxy (เปิด server ตรง ต้องตั้งค่านี้
//   ไม่งั้นคนนอกปลอม header X-Forwarded-For หลบการจำกัดได้) · ตัวเลข = จำนวนชั้น · หรือ IP/เครือข่าย เช่น loopback
function parseTrustProxy(value) {
  if (value === undefined || value === '') return 1;
  if (value === 'true') return true;
  if (value === 'false') return false;
  if (/^\d+$/.test(value)) return Number(value);
  return value;
}

// ตัวเลขจำนวนเต็มจาก .env ที่ต้องอยู่ในช่วง min–max: ว่าง/ไม่ใช่ตัวเลข/น้อยกว่า min (รวมติดลบและ 0) = ใช้ค่าเริ่มต้น ·
// มากกว่า max = ตัดเหลือ max — กันตั้งพลาดจน session ไม่มีวันหมดอายุ หรือ token ออกมาหมดอายุไปแล้วทันที
function parseBoundedInt(value, fallback, min, max) {
  if (value === undefined || value === '') return fallback;
  const n = Math.floor(Number(value));
  if (!Number.isFinite(n) || n < min) return fallback;
  return Math.min(n, max);
}

// ALLOWED_EMAIL_DOMAINS: "mail.xxx.ac.th,xxx.ac.th" -> ['mail.xxx.ac.th', 'xxx.ac.th'] (ตัวพิมพ์เล็ก ไม่มี @ นำหน้า)
// ว่าง/ไม่ตั้ง = [] = สมัครเองด้วยอีเมลโดเมนไหนก็ได้
function parseEmailDomains(value) {
  return String(value ?? '')
    .split(',')
    .map(d => d.trim().toLowerCase().replace(/^@/, ''))
    .filter(Boolean);
}

const config = {
  env,
  isProduction: env === 'production',
  port: Number(process.env.PORT) || 3000,
  rootDir: path.join(__dirname, '..'),
  trustProxy: parseTrustProxy(process.env.TRUST_PROXY),

  database: {
    url: process.env.DATABASE_URL,
    // บังคับเปิด/ปิด SSL เองได้ (ว่าง = เลือกให้อัตโนมัติ: localhost ไม่ใช้, cloud ใช้)
    ssl: process.env.DATABASE_SSL,
    // เนื้อ PEM ของ CA ที่ออกใบรับรองให้ฐานข้อมูล — ใส่แล้วตรวจใบรับรองจริง (ไม่ใส่ = เข้ารหัสแต่ไม่ตรวจ) ดู db/ssl.js
    caCert: process.env.DATABASE_CA_CERT
  },

  // การสมัครสมาชิกเอง (POST /admin/users ของเจ้าหน้าที่ไม่ถูกจำกัด)
  registration: {
    allowedEmailDomains: parseEmailDomains(process.env.ALLOWED_EMAIL_DOMAINS)
  },

  auth: {
    jwtSecret: process.env.JWT_SECRET,
    // token อายุสั้น หน้าเว็บต่ออายุให้ระหว่างใช้งาน แต่ต่อได้ไม่เกิน sessionMaxHours นับจากล็อกอิน
    tokenExpiresIn: process.env.JWT_EXPIRES_IN || '1h',
    sessionMaxHours: parseBoundedInt(process.env.SESSION_MAX_HOURS, 12, 1, 168), // 1 ชม. – 7 วัน
    // นักศึกษาติ๊ก "จดจำเครื่องนี้" = อยู่ในระบบได้กี่วัน (ไม่ออกเองเมื่อไม่ใช้งาน) — role อื่นใช้ sessionMaxHours เสมอ
    rememberDays: parseBoundedInt(process.env.REMEMBER_DAYS, 30, 1, 90) // 1 – 90 วัน
  },

  email: {
    gmailUser: process.env.GMAIL_USER,
    gmailAppPassword: process.env.GMAIL_APP_PASSWORD,
    // Gmail API (HTTPS) — ใช้แทน SMTP ถ้าตั้งครบ 3 ค่า (ดู docs/DEPLOY-RENDER.md)
    gmailClientId: process.env.GMAIL_CLIENT_ID,
    gmailClientSecret: process.env.GMAIL_CLIENT_SECRET,
    gmailRefreshToken: process.env.GMAIL_REFRESH_TOKEN
  }
};

// ค่าที่ขาดไม่ได้ — ตรวจตอนเปิด server จะได้รู้ทันที ไม่ใช่ไปพังตอนมีคนล็อกอิน
function assertRequiredConfig() {
  const missing = [];
  if (!config.database.url) missing.push('DATABASE_URL');
  if (!config.auth.jwtSecret) missing.push('JWT_SECRET');
  if (missing.length) {
    console.error(`ไม่พบ ${missing.join(', ')} ใน .env — ดูตัวอย่างใน .env.example`);
    process.exit(1);
  }
}

module.exports = { ...config, assertRequiredConfig, parseTrustProxy, parseEmailDomains, parseBoundedInt };
