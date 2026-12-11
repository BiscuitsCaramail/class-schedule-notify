// ================= ส่งอีเมลผ่าน Gmail API (HTTPS) =================
// ใช้แทน SMTP บน hosting ที่ปิดพอร์ตอีเมล (Render แผนฟรีปิด 25/465/587 ตั้งแต่ ก.ย. 2568 -> SMTP ค้างจนหมดเวลา)
// ใช้บัญชี Gmail เดิม (GMAIL_USER) + OAuth: client id/secret จาก Google Cloud และ refresh token จาก npm run gmail-auth
// ไม่โยน error — ส่งไม่ได้คืน false (เหมือน sendEmail ใน notify.js)
const MailComposer = require('nodemailer/lib/mail-composer');
const { maskEmail, maskEmailsIn } = require('../utils/privacy');

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SEND_URL = 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send';
const TIMEOUT_MS = 15000; // Google ไม่ตอบภายในเวลานี้ = ส่งไม่สำเร็จ (ไม่ให้ผู้ใช้รอนาน)
const SCOPE = 'https://www.googleapis.com/auth/gmail.send';

// อีเมลแบบข้อความล้วน -> MIME (หัวเรื่องภาษาไทยเข้ารหัสให้) -> base64url ตามที่ Gmail API ต้องการ
async function buildRaw({ from, to, subject, text }) {
  const mime = await new MailComposer({ from, to, subject, text }).compile().build();
  return mime.toString('base64url');
}

// แลก refresh token เป็น access token (อายุ ~1 ชม.)
async function fetchAccessToken({ clientId, clientSecret, refreshToken, fetchImpl = fetch }) {
  const res = await fetchImpl(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token'
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS)
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) {
    // invalid_grant = refresh token ถูกยกเลิก/หมดอายุ (เปลี่ยนรหัส Gmail, ถอนสิทธิ์แอป, แอปอยู่สถานะ Testing เกิน 7 วัน)
    const hint = data.error === 'invalid_grant' ? ' — ขอ refresh token ใหม่ด้วย npm run gmail-auth' : '';
    throw new Error(`ขอ access token ไม่สำเร็จ (${data.error || res.status})${hint}`);
  }
  return { token: data.access_token, expiresAt: Date.now() + (data.expires_in || 3600) * 1000 };
}

// สร้างตัวส่งอีเมล: send(to, subject, text) -> true/false
// fetchImpl / log ส่งเข้ามาแทนได้ (ใช้ในทดสอบ)
function createGmailSender({ user, clientId, clientSecret, refreshToken, fetchImpl = fetch, log = console }) {
  let cached = null; // access token ใช้ซ้ำจนใกล้หมดอายุ (ไม่ต้องขอใหม่ทุกฉบับ)

  const accessToken = async (force = false) => {
    if (!force && cached && Date.now() < cached.expiresAt - 60000) return cached.token;
    cached = await fetchAccessToken({ clientId, clientSecret, refreshToken, fetchImpl });
    return cached.token;
  };

  const post = async (raw, token) =>
    fetchImpl(SEND_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ raw }),
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });

  return async function send(to, subject, text) {
    try {
      const raw = await buildRaw({ from: user, to, subject, text });
      let res = await post(raw, await accessToken());
      // token ถูกยกเลิกก่อนหมดอายุ -> ขอใหม่แล้วลองอีกครั้งเดียว
      if (res.status === 401) res = await post(raw, await accessToken(true));
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(`Gmail API ตอบ ${res.status}${body.error?.message ? ': ' + body.error.message : ''}`);
      }
      log.log(`✅ ส่ง Email ไปที่ ${maskEmail(to)} สำเร็จ (Gmail API)`);
      return true;
    } catch (err) {
      const reason = err.name === 'TimeoutError' ? 'Google ไม่ตอบภายในเวลาที่กำหนด' : err.message;
      log.error(`❌ ส่ง Email ไปที่ ${maskEmail(to)} ไม่สำเร็จ (Gmail API): ${maskEmailsIn(reason)}`);
      return false;
    }
  };
}

module.exports = { createGmailSender, fetchAccessToken, buildRaw, SCOPE, TOKEN_URL };
