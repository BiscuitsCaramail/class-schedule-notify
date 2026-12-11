// ================= รหัสยืนยันอีเมล (OTP) ตอนสมัครสมาชิก =================
// รหัส 6 หลัก เก็บแบบ hash ในตาราง email_otps (ผู้ใช้ละ 1 รหัส ขอใหม่ = ทับรหัสเดิม)
const crypto = require('crypto');
const bcrypt = require('bcrypt');
const db = require('../db');
const config = require('../config');
const { sendEmail } = require('./notify');
const { emailQuotaKey } = require('../middleware/validate');

const OTP_TTL_MS = 10 * 60 * 1000; // รหัสหมดอายุใน 10 นาที
const OTP_MAX_ATTEMPTS = 5; // กรอกผิดได้ 5 ครั้งต่อรหัส
const OTP_RESEND_COOLDOWN_MS = 60 * 1000; // ขอรหัสใหม่ได้ทุก 60 วินาที

// เพดานการส่งอีเมลรหัสยืนยัน (ใช้กับ POST /register และ /register/resend รวมกัน) — กัน 2 เรื่อง:
// 1) ใครก็ได้ยิงสมัครด้วยอีเมลคนอื่นรัว ๆ จนกล่องจดหมายเขาเต็ม (นับต่ออีเมล ไม่สน IP จึงหลบด้วยการเปลี่ยน IP ไม่ได้)
// 2) ยิงจากหลาย IP จนโควตาส่งของ Gmail ทั้งระบบหมด (~500 ฉบับ/วัน) แล้วอีเมลแจ้งเตือนจริงส่งไม่ออก
// ต่ออีเมลใช้ช่วงสั้น (3 ครั้ง/3 ชม.) แทน 5 ครั้ง/วัน เพื่อให้คนที่ถูกแกล้งยิงอีเมลของเขา รอไม่เกิน 3 ชม. (เดิม 24 ชม.)
// โดยกล่องจดหมายยังถูกยิงได้สูงสุด 24 ฉบับ/วัน (เดิม 5) · ผู้สมัครจริงใช้ 1–3 ครั้ง (สมัคร + ขอรหัสใหม่ 1–2 ครั้ง)
// ข้อแลกเปลี่ยน: ถ้ามีคนยิงถึงเพดานรวม ผู้สมัครคนอื่นต้องรอจนหมดช่วง — ยอมเพราะดีกว่าส่งอีเมลไม่ออกทั้งระบบ
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const OTP_SEND_LIMITS = { perEmail: 3, perEmailWindowMs: 3 * HOUR_MS, perHour: 60, perDay: 200 };

// เกินโควตาตอนอยู่ใน transaction ของ /register: โยนเพื่อให้ย้อนการสมัคร/สมัครทับที่ทำไปแล้วกลับ (คำขอที่ถูกปฏิเสธต้องไม่แก้ข้อมูลใคร)
class OtpQuotaError extends Error {
  constructor(quota) {
    super('เกินโควตาการส่งอีเมลรหัสยืนยัน');
    this.quota = quota;
  }
}

// ลบประวัติส่งที่เก่ากว่า 1 วัน (เกินช่วงนับยาวสุด ไม่ถูกนับอีก) -> จำนวนแถวที่ลบ · cleanup เรียกทุกชั่วโมงด้วย
// ล็อก 'otp-send' เหมือนตอนจองโควตา: การลบรายชั่วโมงกับการจอง (ที่ลบด้วย) ต่อคิวกัน ไม่ลบแถวชุดเดียวกันพร้อมกัน
// ตอนถูกเรียกจาก reserveOtpSend อยู่ใน transaction + ถือล็อกนี้อยู่แล้ว (ล็อกซ้ำในเซสชันเดิมไม่ติดคิว)
async function purgeOtpSends(now = Date.now()) {
  return db.transaction(async () => {
    await db.lock('otp-send');
    return (await db.run('DELETE FROM otp_sends WHERE sent_at < ?', now - DAY_MS)).changes;
  });
}

// จองโควตา 1 ฉบับ "ก่อนส่งอีเมลจริง" -> { ok: true } หรือ { ok: false, scope: 'email'|'hour'|'day', waitMs }
// นับจากตาราง otp_sends ใน transaction + ล็อกเดียวทั้งระบบ: คำขอที่ยิงมาพร้อมกันต่อคิวนับทีละคำขอ รวมกันไม่เกินเพดาน
// และการนับไม่ย้อนกลับเมื่อ client ตัดการเชื่อมต่อ (ต่างจากตัวนับ express-rate-limit แบบ skipFailedRequests ที่เคยหลบได้)
// เรียกเฉพาะเมื่อจะส่งอีเมลจริง — ข้อมูลผิด/ยังไม่ครบ 60 วิ ไม่ต้องเรียก จึงไม่กินโควตา
// รับอีเมลจริงแล้วแปลงเป็น key นับโควตาเอง (emailQuotaKey: รวม alias +tag / จุดของ gmail) — คอลัมน์ otp_sends.email เก็บ key นี้ ไม่ใช่อีเมลจริง
async function reserveOtpSend(rawEmail) {
  const email = emailQuotaKey(rawEmail);
  return db.transaction(async () => {
    await db.lock('otp-send'); // ต้องเป็นล็อกเดียวทั้งระบบ เพราะเพดานรวมต้องนับข้ามอีเมล
    const at = Date.now();
    // ลบประวัติที่พ้นช่วงนับยาวสุด (1 วัน) ทุกครั้งที่มีการจอง — ข้อมูลอีเมลของคนอื่นไม่ค้างเกินจำเป็น (ใช้ index sent_at)
    await purgeOtpSends(at);
    const L = OTP_SEND_LIMITS;
    // แถวที่ "limit ใบล่าสุดนับจากใหม่สุด" ถ้ามี = ในช่วงนี้ส่งครบแล้ว และโควตาจะว่างเมื่อแถวนั้นหลุดช่วง (sent_at + ช่วงเวลา)
    const checks = [
      {
        scope: 'email',
        limit: L.perEmail,
        windowMs: L.perEmailWindowMs,
        sql: 'SELECT sent_at FROM otp_sends WHERE email = ? AND sent_at > ? ORDER BY sent_at DESC LIMIT 1 OFFSET ?',
        args: [email]
      },
      {
        scope: 'hour',
        limit: L.perHour,
        windowMs: HOUR_MS,
        sql: 'SELECT sent_at FROM otp_sends WHERE sent_at > ? ORDER BY sent_at DESC LIMIT 1 OFFSET ?',
        args: []
      },
      {
        scope: 'day',
        limit: L.perDay,
        windowMs: DAY_MS,
        sql: 'SELECT sent_at FROM otp_sends WHERE sent_at > ? ORDER BY sent_at DESC LIMIT 1 OFFSET ?',
        args: []
      }
    ];
    let blocked = null;
    for (const c of checks) {
      const edge = await db.get(c.sql, ...c.args, at - c.windowMs, c.limit - 1);
      if (!edge) continue;
      const waitMs = Number(edge.sent_at) + c.windowMs - at;
      // ชนหลายเพดานพร้อมกัน = บอกเวลารอของตัวที่นานสุด (ไม่งั้นผู้ใช้รอครบแล้วยังส่งไม่ได้)
      if (!blocked || waitMs > blocked.waitMs) blocked = { ok: false, scope: c.scope, waitMs };
    }
    if (blocked) return blocked;
    await db.run('INSERT INTO otp_sends (email, sent_at) VALUES (?, ?)', email, at);
    return { ok: true };
  });
}

// สร้างรหัสใหม่ เก็บแบบ hash แล้วส่งอีเมล (ส่งไม่สำเร็จนอก production = พิมพ์รหัสใน console แทน ใช้ทดสอบ)
async function issueOtp(user) {
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  const now = Date.now();
  await db.run(
    `
    INSERT INTO email_otps (user_id, code_hash, expires_at, attempts, sent_at) VALUES (?, ?, ?, 0, ?)
    ON CONFLICT (user_id) DO UPDATE SET code_hash = EXCLUDED.code_hash, expires_at = EXCLUDED.expires_at, attempts = 0, sent_at = EXCLUDED.sent_at
    RETURNING user_id AS id
  `,
    user.id,
    await bcrypt.hash(code, 8),
    now + OTP_TTL_MS,
    now
  );

  const sent = await sendEmail(
    user.email,
    'รหัสยืนยันอีเมล — ระบบตารางเรียน',
    `สวัสดีคุณ ${user.name}\n\nรหัสยืนยันอีเมลของคุณคือ: ${code}\n\nรหัสนี้ใช้ได้ภายใน 10 นาที ห้ามบอกรหัสนี้กับผู้อื่น\nถ้าคุณไม่ได้สมัครสมาชิก ไม่ต้องทำอะไร`
  );
  if (!sent && !config.isProduction) {
    console.log(`[OTP-DEV] ส่งอีเมลไม่สำเร็จ ใช้รหัสนี้ทดสอบแทน ${user.email}: ${code}`);
  }
  return sent;
}

module.exports = {
  issueOtp,
  reserveOtpSend,
  purgeOtpSends,
  OtpQuotaError,
  OTP_SEND_LIMITS,
  OTP_MAX_ATTEMPTS,
  OTP_RESEND_COOLDOWN_MS
};
