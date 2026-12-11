// ================= ล้างข้อมูลเก่า (รันตอนเปิด server แล้วทุก 24 ชั่วโมง) =================
// ตั้งจำนวนวันใน .env ได้ · 0 = ไม่ลบเลย
//   UNVERIFIED_ACCOUNT_DAYS      บัญชีที่สมัครแต่ไม่ยืนยันอีเมล (ค่าเริ่มต้น 7 วันนับจากส่งรหัสครั้งล่าสุด)
//   NOTIFICATION_RETENTION_DAYS  การแจ้งเตือนในระบบ (ค่าเริ่มต้น 365 วัน)
//   AUDIT_RETENTION_DAYS         ประวัติการใช้งาน (ค่าเริ่มต้น 0 = เก็บตลอด เพราะใช้ตรวจสอบย้อนหลัง)
// session ที่หมดอายุแล้วลบเสมอ · ประวัติการส่งอีเมลรหัสยืนยัน (otp_sends) เก็บแค่ 1 วัน เท่าช่วงนับโควตายาวสุด
// (ลบทุกชั่วโมง + ทุกครั้งที่จองโควตา จึงค้างไม่เกินราว 25 ชม.)
const db = require('../db');
const { purgeOtpSends } = require('./otp');

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const days = (name, fallback) => {
  const v = Number(process.env[name]);
  return process.env[name] !== undefined && process.env[name] !== '' && Number.isFinite(v) && v >= 0 ? v : fallback;
};
const retention = () => ({
  unverified: days('UNVERIFIED_ACCOUNT_DAYS', 7),
  notifications: days('NOTIFICATION_RETENTION_DAYS', 365),
  auditLogs: days('AUDIT_RETENTION_DAYS', 0)
});
// เวลาแบบที่ตาราง notifications / audit_logs เก็บ: ข้อความ UTC "YYYY-MM-DD HH:MM:SS"
const utcText = ms => new Date(ms).toISOString().slice(0, 19).replace('T', ' ');

// บัญชีที่ไม่ยืนยันอีเมล และรหัสล่าสุดส่งไปก่อนเวลา cutoff · onlyIds = จำกัดเฉพาะ id ที่ส่งมา (พารามิเตอร์: ids ก่อน แล้ว cutoff)
// ต้องมีแถว OTP ด้วย (MAX = NULL เมื่อไม่มี -> ไม่ลบ): บัญชีที่เพิ่งสร้างใน /register ยังไม่มีแถว OTP อยู่ชั่วครู่
// ถ้าลบตอนนั้น การบันทึกรหัสต่อจะชน FK แล้วผู้สมัครได้ error 500
const staleUnverifiedSql = onlyIds => `
  SELECT u.id FROM users u
  WHERE u.email_verified = 0
    ${onlyIds ? 'AND u.id = ANY(?)' : ''}
    AND (SELECT MAX(o.sent_at) FROM email_otps o WHERE o.user_id = u.id) < ?`;

// ลบบัญชีค้างที่คัดไว้ (candidates) -> จำนวนที่ลบ
// ระหว่างคัดกับลบ แถวอาจเปลี่ยนมือแล้ว (แอดมินสร้างบัญชีทับ / สมัครทับ / ผู้สมัครยืนยันอีเมล / ขอรหัสใหม่) จึงต้องล็อกแถวก่อน
// แล้วตรวจเงื่อนไขซ้ำด้วยข้อมูลล่าสุด ลบเฉพาะที่ยังเข้าเงื่อนไข — ไม่งั้นลบบัญชีที่แอดมินเพิ่งสร้างให้ทิ้งทั้งที่ตอบสำเร็จไปแล้ว
async function deleteStaleUnverified(candidates, cutoff) {
  return db.transaction(async () => {
    // ล็อกแถวผู้ใช้ (เรียงตาม id กันล็อกชนกันเอง) · ถ้าใครแก้อยู่จะรอจนเขา COMMIT แล้วเช็ค email_verified = 0 ใหม่ (ที่ยืนยันแล้วหลุดออกไป)
    await db.all('SELECT id FROM users WHERE id = ANY(?) AND email_verified = 0 ORDER BY id FOR UPDATE', candidates);
    // ล็อกแถวรหัส OTP ด้วย: ส่งรหัสใหม่ (issueOtp) แก้แถวนี้ได้โดยไม่แตะแถวผู้ใช้ — ถ้าไม่ล็อก รหัสใหม่ที่เพิ่งบันทึกจะถูกลบพร้อมบัญชีโดยเงียบ ๆ
    // (ล็อกแล้ว issueOtp ต้องรอ แล้วชน FK -> ผู้สมัครเห็น error ให้สมัครใหม่ ไม่ใช่ได้รหัสที่ไม่มีบัญชีรองรับ)
    await db.all('SELECT user_id FROM email_otps WHERE user_id = ANY(?) ORDER BY user_id FOR UPDATE', candidates);
    // ตรวจซ้ำเป็นคำสั่งแยก: คำสั่งใหม่ = ข้อมูลล่าสุดหลังรอล็อกเสร็จ (รวมกับคำสั่งล็อก subquery MAX(sent_at) จะใช้ข้อมูลตอนเริ่มคำสั่ง ยังเห็นรหัสเก่า)
    const live = (await db.all(staleUnverifiedSql(true), candidates, cutoff)).map(u => u.id);
    if (!live.length) return 0;
    await db.run('DELETE FROM notifications WHERE student_id = ANY(?)', live);
    await db.run('DELETE FROM email_otps WHERE user_id = ANY(?)', live);
    await db.run('DELETE FROM user_sessions WHERE user_id = ANY(?)', live);
    await db.run('DELETE FROM enrollments WHERE student_id = ANY(?)', live);
    return (await db.run('DELETE FROM users WHERE id = ANY(?)', live)).changes;
  });
}

// คืนจำนวนแถวที่ลบของแต่ละอย่าง
async function runCleanup(now = Date.now()) {
  const keep = retention();
  const removed = { sessions: 0, otpSends: 0, unverifiedAccounts: 0, notifications: 0, auditLogs: 0 };

  removed.sessions = (await db.run('DELETE FROM user_sessions WHERE expires_at < ?', Math.floor(now / 1000))).changes;
  // เพดานโควตาส่งอีเมลยาวสุด 1 วัน (services/otp.js) — แถวที่เก่ากว่านั้นไม่ถูกนับอีกแล้ว และเป็นอีเมลของคนอื่น จึงไม่เก็บไว้
  removed.otpSends = await purgeOtpSends(now);

  if (keep.unverified > 0) {
    // ไม่ยืนยันอีเมล และรหัสล่าสุดส่งไปนานกว่าที่กำหนด (บัญชีเหล่านี้ล็อกอินไม่ได้ จึงไม่มีข้อมูลอื่นผูกอยู่ นอกจากแจ้งเตือน/ประกาศ)
    // คัดรายชื่อก่อนโดยไม่ล็อก (เร็ว ไม่รบกวนใคร) แล้วค่อยล็อก + ตรวจซ้ำตอนลบจริง
    const cutoff = now - keep.unverified * DAY_MS;
    const candidates = (await db.all(staleUnverifiedSql(false), cutoff)).map(u => u.id);
    if (candidates.length) removed.unverifiedAccounts = await deleteStaleUnverified(candidates, cutoff);
  }

  if (keep.notifications > 0) {
    removed.notifications = (
      await db.run('DELETE FROM notifications WHERE sent_at < ?', utcText(now - keep.notifications * DAY_MS))
    ).changes;
  }
  if (keep.auditLogs > 0) {
    removed.auditLogs = (
      await db.run('DELETE FROM audit_logs WHERE created_at < ?', utcText(now - keep.auditLogs * DAY_MS))
    ).changes;
  }
  return removed;
}

// เริ่มรันอัตโนมัติ (เรียกครั้งเดียวจาก server.js) — error ไม่ทำให้ server ล้ม
function startCleanup() {
  const run = () =>
    runCleanup()
      .then(r => {
        if (Object.values(r).some(Boolean)) {
          console.log(
            `ล้างข้อมูลเก่า: session ${r.sessions}, ประวัติส่งรหัสยืนยัน ${r.otpSends}, บัญชีไม่ยืนยัน ${r.unverifiedAccounts}, แจ้งเตือน ${r.notifications}, audit log ${r.auditLogs}`
          );
        }
      })
      .catch(err => console.error('ล้างข้อมูลเก่าไม่สำเร็จ:', err.message));
  setTimeout(run, 10 * 1000).unref(); // รอให้ server พร้อมก่อน
  setInterval(run, DAY_MS).unref();
  // ประวัติส่งรหัสยืนยันเป็นอีเมลของคนอื่น (PDPA) จึงลบถี่กว่าอย่างอื่น: ช่วงไม่มีใครสมัคร แถวจะได้ไม่ค้างเกินราว 25 ชม.
  setInterval(() => {
    purgeOtpSends().catch(err => console.error('ล้างประวัติส่งรหัสยืนยันไม่สำเร็จ:', err.message));
  }, HOUR_MS).unref();
}

module.exports = { runCleanup, startCleanup, retention };
