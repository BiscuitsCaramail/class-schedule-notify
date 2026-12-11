// ================= บัญชีผู้ใช้: สมัครสมาชิก ยืนยันอีเมล (OTP) เข้า/ออกจากระบบ ต่ออายุ token เปลี่ยนรหัสผ่านตัวเอง =================
const express = require('express');
const bcrypt = require('bcrypt');
const crypto = require('crypto');
const db = require('../db');
const config = require('../config');
const limits = require('../middleware/rate-limit');
const { verifyToken } = require('../middleware/auth');
const { notifyStudents } = require('../services/notify');
const {
  issueOtp,
  reserveOtpSend,
  OtpQuotaError,
  OTP_SEND_LIMITS,
  OTP_MAX_ATTEMPTS,
  OTP_RESEND_COOLDOWN_MS
} = require('../services/otp');
const { issueToken, sessionMaxSeconds } = require('../services/tokens');
const { passwordProblem } = require('../utils/password');
const {
  normEmail,
  isEmail,
  isAllowedEmailDomain,
  cleanPhone,
  isPhone,
  PHONE_ERROR,
  cleanName,
  isThaiName,
  THAI_NAME_ERROR
} = require('../middleware/validate');

const router = express.Router();

// ใช้เทียบรหัสผ่านตอนไม่พบอีเมล ให้เวลาตอบพอ ๆ กับกรณีพบ (กันเดาว่าอีเมลไหนมีบัญชีจากเวลาที่ใช้)
const DUMMY_HASH = bcrypt.hashSync('dummy-password-for-timing', 10);

// ใช้งานต่อเนื่องได้นานสุดกี่ชั่วโมงนับจากล็อกอิน (ต่ออายุ token ไม่ได้หลังจากนี้)
const SESSION_MAX_HOURS = config.auth.sessionMaxHours;

// ตอบ 429 ตอนเกินโควตาส่งอีเมลรหัสยืนยัน: บอกเวลาที่ต้องรอ · เต็มต่ออีเมล = แนะนำให้ติดต่อเจ้าหน้าที่ถ้าไม่ได้เป็นคนขอเอง
// (มีคนจงใจกรอกอีเมลของเขาซ้ำ ๆ ได้ — เจ้าหน้าที่สร้างบัญชีให้โดยไม่ต้องรอรหัสได้)
// ไม่ส่ง retryAfter ใน JSON เพราะหน้าเว็บเอาไปนับถอยหลังเป็นวินาทีที่ปุ่ม "ส่งรหัสใหม่" (ใช้กับรอ 60 วินาที) — ส่งเป็น header แทน
function quotaExceeded(res, quota) {
  const hours = Math.round(OTP_SEND_LIMITS.perEmailWindowMs / (60 * 60 * 1000));
  const reason = {
    email: `ส่งรหัสยืนยันไปที่อีเมลนี้ครบ ${OTP_SEND_LIMITS.perEmail} ครั้งในช่วง ${hours} ชั่วโมงที่ผ่านมาแล้ว`,
    hour: 'ขณะนี้มีการขอรหัสยืนยันอีเมลจำนวนมาก ระบบจึงจำกัดการส่งชั่วคราว',
    day: 'วันนี้ระบบส่งอีเมลรหัสยืนยันครบจำนวนที่กำหนดแล้ว'
  }[quota.scope];
  const advice =
    quota.scope === 'email'
      ? ' (ถ้าคุณไม่ได้เป็นคนขอรหัสเอง อาจมีคนนำอีเมลนี้ไปกรอก กรุณาแจ้งเจ้าหน้าที่หรือผู้ดูแลระบบ — เจ้าหน้าที่สร้างบัญชีให้ได้โดยไม่ต้องรอรหัส)'
      : '';
  res.set('Retry-After', String(Math.ceil(quota.waitMs / 1000)));
  return res.status(429).json({
    error: `${reason} กรุณารอประมาณ ${limits.waitTextMs(quota.waitMs)}แล้วลองใหม่${advice}`,
    code: 'RATE_LIMITED'
  });
}

// ย้ายเบอร์ที่รอไว้ (pending_phone) มาเป็นเบอร์ของบัญชีที่เพิ่งยืนยันอีเมลสำเร็จ — เรียกใน transaction ของการยืนยัน
// ปล่อยเบอร์จากบัญชีอื่นที่ยังไม่ยืนยันก่อน แล้วตั้งให้บัญชีนี้ ถ้าตอนนี้เบอร์เป็นของบัญชีที่ยืนยันแล้วให้ข้าม (phone คง NULL)
// ผู้เรียกต้องล็อกเบอร์ไว้ก่อนแล้ว (db.lock('phone:' + เบอร์) ก่อนแตะแถวผู้ใช้) — ไม่งั้น 2 บัญชีที่รอเบอร์เดียวกันยืนยันพร้อมกัน
// จะเห็นว่าเบอร์ว่างทั้งคู่แล้วชน unique ของ users.phone (ได้ error 500)
async function claimPendingPhone(userId, pendingPhone) {
  if (!pendingPhone) return;
  await db.run(
    'UPDATE users SET phone = NULL WHERE phone = ? AND email_verified = 0 AND id <> ?',
    pendingPhone,
    userId
  );
  await db.run(
    'UPDATE users SET phone = ? WHERE id = ? AND NOT EXISTS (SELECT 1 FROM users o WHERE o.phone = ? AND o.id <> ?)',
    pendingPhone,
    userId,
    pendingPhone,
    userId
  );
  await db.run('UPDATE users SET pending_phone = NULL WHERE id = ?', userId);
}

router.post('/register', limits.register, async (req, res) => {
  const { password, role } = req.body;
  const name = cleanName(req.body.name);
  const email = normEmail(req.body.email);
  const phone = cleanPhone(req.body.phone);

  if (!name || !email || !password || !role) {
    return res.status(400).json({ error: 'กรุณากรอกข้อมูลให้ครบ' });
  }
  if (!isThaiName(name)) {
    return res.status(400).json({ error: THAI_NAME_ERROR });
  }
  if (!isEmail(email)) {
    return res.status(400).json({ error: 'รูปแบบอีเมลไม่ถูกต้อง' });
  }
  // จำกัดโดเมนอีเมลที่สมัครเองได้ (ตั้ง ALLOWED_EMAIL_DOMAINS) — ไม่ตั้ง = ทุกโดเมน
  const allowedDomains = config.registration.allowedEmailDomains;
  if (!isAllowedEmailDomain(email, allowedDomains)) {
    return res.status(400).json({
      error: `สมัครสมาชิกได้เฉพาะอีเมลของสถาบัน (${allowedDomains.map(d => '@' + d).join(', ')}) หากไม่มี กรุณาติดต่อเจ้าหน้าที่เพื่อสร้างบัญชีให้`
    });
  }
  if (phone && !isPhone(phone)) {
    return res.status(400).json({ error: PHONE_ERROR });
  }

  // สมัครเองได้แค่นักศึกษาและอาจารย์ (อาจารย์ต้องรออนุมัติ)
  const selfRegisterRoles = ['student', 'teacher'];
  if (!selfRegisterRoles.includes(role)) {
    return res.status(403).json({ error: 'role นี้ต้องให้ admin สร้างบัญชีให้' });
  }

  const pwProblem = passwordProblem(password);
  if (pwProblem) {
    return res.status(400).json({ error: pwProblem });
  }

  // อีเมลที่สมัครไว้แต่ยังไม่ยืนยัน = สมัครทับได้ (ข้อมูลและรหัสผ่านเป็นของคนที่สมัครล่าสุด)
  // กันคนอื่นจองอีเมลเราไว้ก่อน: ตอนยืนยันต้องใช้ทั้งรหัสจากอีเมล และรหัสผ่านที่ตั้งไว้ (ดู /register/verify)
  const existing = await db.get('SELECT id, email_verified FROM users WHERE email = ?', email);
  if (existing?.email_verified) {
    return res.status(400).json({ error: 'อีเมลนี้ถูกใช้ไปแล้ว' });
  }
  const hashedPassword = await bcrypt.hash(password, 10);

  // อาจารย์เท่านั้นที่ต้องรออนุมัติ role อื่นใช้งานได้ทันที (หลังยืนยันอีเมล)
  const status = role === 'teacher' ? 'pending' : 'active';

  try {
    // ทุกอย่างอยู่ใน transaction เดียว: สมัคร/สมัครทับ + จองโควตาส่งอีเมล — เกินโควตาแล้วย้อนทั้งหมด คำขอที่ถูกปฏิเสธไม่แก้ข้อมูลใคร
    const outcome = await db.transaction(async () => {
      // เบอร์ซ้ำกับบัญชีที่ยืนยันแล้ว = ห้าม · ซ้ำกับบัญชีอื่นที่ยังไม่ยืนยัน (เช่น ครั้งแรกพิมพ์อีเมลผิดแล้วมาสมัครใหม่)
      // = ให้คนที่สมัครล่าสุด แต่ "ยังไม่แย่ง": เก็บเป็น pending_phone แล้วย้ายตอนยืนยันอีเมลสำเร็จ (claimPendingPhone)
      // ไม่งั้นใครสมัครด้วยเบอร์ของคนอื่นก็ดึงเบอร์ออกจากบัญชีที่เจ้าของกำลังจะยืนยันได้ · เบอร์ไม่ค้างเกิน 7 วันเพราะระบบลบบัญชีค้าง
      // ล็อกเบอร์ก่อนแล้วค่อยเช็คใหม่ใต้ล็อก: 2 คำขอที่ตั้งเบอร์เดียวกันพร้อมกันจะไม่เห็นเบอร์ว่างทั้งคู่ แล้วชน unique (500)
      if (phone) await db.lock('phone:' + phone);
      const phoneOwner =
        phone &&
        (await db.get('SELECT id, email_verified FROM users WHERE phone = ? AND id <> ?', phone, existing?.id ?? 0));
      if (phoneOwner?.email_verified) return { error: 'เบอร์โทรนี้ถูกใช้ไปแล้ว' };
      const holdPhone = phoneOwner ? null : phone || null;
      const pendingPhone = phoneOwner ? phone : null;

      // สมัครทับต้องเช็ค email_verified = 0 ตอน UPDATE ด้วย: ถ้าเจ้าของเพิ่งยืนยันสำเร็จระหว่างที่เรากำลังทำ
      // (เช็คด้านบนผ่านไปแล้ว) ห้ามเขียนทับรหัสผ่านของบัญชีที่ยืนยันแล้ว
      let userId;
      if (existing) {
        const updated = await db.run(
          'UPDATE users SET name = ?, phone = ?, pending_phone = ?, password = ?, role = ?, status = ? WHERE id = ? AND email_verified = 0',
          name,
          holdPhone,
          pendingPhone,
          hashedPassword,
          role,
          status,
          existing.id
        );
        userId = updated.changes ? existing.id : null;
      } else {
        // ON CONFLICT: สมัครด้วยอีเมลใหม่เดียวกันพร้อมกัน คำขอที่แพ้ต้องไม่ชน unique แล้วได้ 500 (แถวที่ไม่ได้ INSERT ไม่มี lastInsertRowid)
        // ไม่ระบุคอลัมน์หลัง ON CONFLICT เพราะ email มี unique 2 ตัว (คอลัมน์ + LOWER(email)) — ระบุ (email) จะไม่ครอบตัวหลัง
        const inserted = await db.run(
          `
          INSERT INTO users (name, email, phone, pending_phone, password, role, status, email_verified)
          VALUES (?, ?, ?, ?, ?, ?, ?, 0)
          ON CONFLICT DO NOTHING
        `,
          name,
          email,
          holdPhone,
          pendingPhone,
          hashedPassword,
          role,
          status
        );
        if (!inserted.changes) {
          return { status: 409, error: 'มีการสมัครด้วยอีเมลนี้อยู่ กรุณารอสักครู่แล้วลองใหม่' };
        }
        userId = inserted.lastInsertRowid;
      }
      if (!userId) return { error: 'อีเมลนี้ถูกใช้ไปแล้ว' };

      // สมัครทับภายใน 60 วินาทีหลังส่งรหัส = ไม่ส่งซ้ำ (กันใช้การสมัครส่งอีเมลรัว ๆ) รหัสเดิมยังใช้ได้ และไม่กินโควตา
      const otp = existing && (await db.get('SELECT sent_at FROM email_otps WHERE user_id = ?', userId));
      const recentlySent = !!otp && Date.now() - Number(otp.sent_at) < OTP_RESEND_COOLDOWN_MS;
      if (!recentlySent) {
        // จองโควตาตรงนี้ = ก่อนส่งอีเมลจริง และเป็นคำสั่งสุดท้ายของ transaction (ผ่านแล้ว COMMIT ทันที)
        const quota = await reserveOtpSend(email);
        if (!quota.ok) throw new OtpQuotaError(quota);
      }
      return { userId, recentlySent };
    });
    if (outcome.error) {
      return res.status(outcome.status || 400).json({ error: outcome.error });
    }
    const { userId, recentlySent } = outcome;

    res.locals.audit = { actor: { id: userId, name, role }, targetId: userId };

    const sent = recentlySent ? true : await issueOtp({ id: userId, name, email });

    res.json({
      message: sent
        ? `สมัครสมาชิกสำเร็จ เราส่งรหัสยืนยัน 6 หลักไปที่ ${email} แล้ว กรุณากรอกรหัสภายใน 10 นาที`
        : 'สมัครสมาชิกสำเร็จ แต่ส่งอีเมลรหัสยืนยันไม่สำเร็จ กรุณากด "ส่งรหัสใหม่"',
      userId,
      needsVerification: true,
      email
    });
  } catch (err) {
    if (err instanceof OtpQuotaError) return quotaExceeded(res, err.quota);
    console.error('สมัครสมาชิกไม่สำเร็จ:', err.message);
    res.status(500).json({ error: 'สมัครสมาชิกไม่สำเร็จ กรุณาลองใหม่' });
  }
});

// ================= ยืนยันอีเมลด้วยรหัส OTP =================
router.post('/register/verify', limits.otpVerify, async (req, res) => {
  const { code, password } = req.body;
  const email = normEmail(req.body.email);
  if (!email || !code || !password) {
    return res.status(400).json({ error: 'กรุณากรอกอีเมล รหัสยืนยัน และรหัสผ่านที่ตั้งไว้ตอนสมัคร' });
  }

  const user = await db.get('SELECT * FROM users WHERE email = ?', email);
  if (!user || user.email_verified) {
    return res.status(400).json({ error: 'ไม่พบบัญชีที่รอยืนยันด้วยอีเมลนี้' });
  }
  // จองสิทธิ์เดา 1 ครั้งก่อนเทียบรหัส ด้วยคำสั่งเดียวที่เช็คเพดานกับบวกตัวนับพร้อมกัน (atomic)
  // — ถ้าอ่านค่าแล้วค่อยบวกทีหลัง คำขอที่ยิงมาพร้อมกันจะเห็นตัวนับเดิมทุกคำขอ แล้วเดาได้เกิน 5 ครั้งต่อรหัส
  // รหัสถูกก็ไม่ต้องคืนสิทธิ์ เพราะแถว OTP ถูกลบทิ้งตอนยืนยันสำเร็จ
  const otp = await db.get(
    'UPDATE email_otps SET attempts = attempts + 1 WHERE user_id = ? AND attempts < ? AND expires_at >= ? RETURNING attempts, code_hash',
    user.id,
    OTP_MAX_ATTEMPTS,
    Date.now()
  );
  if (!otp) {
    const state = await db.get('SELECT attempts, expires_at FROM email_otps WHERE user_id = ?', user.id);
    if (!state || Date.now() > Number(state.expires_at)) {
      return res.status(400).json({ error: 'รหัสยืนยันหมดอายุแล้ว กรุณากด "ส่งรหัสใหม่"', code: 'OTP_EXPIRED' });
    }
    if (state.attempts >= OTP_MAX_ATTEMPTS) {
      return res.status(400).json({ error: 'กรอกรหัสผิดเกินกำหนด กรุณากด "ส่งรหัสใหม่"', code: 'OTP_LOCKED' });
    }
    // รหัสเพิ่งถูกออกใหม่ระหว่างที่เรากำลังตรวจ (กดส่งรหัสใหม่พอดี)
    return res.status(409).json({ error: 'รหัสยืนยันเพิ่งถูกเปลี่ยน กรุณากรอกรหัสล่าสุดอีกครั้ง' });
  }
  // ต้องถูกทั้งรหัสจากอีเมล (เป็นเจ้าของอีเมล) และรหัสผ่าน (เป็นคนที่สมัคร) — ผิดอย่างใดอย่างหนึ่งนับเป็น 1 ครั้ง
  const codeOk = await bcrypt.compare(String(code).trim(), otp.code_hash);
  const passwordOk = await bcrypt.compare(String(password), user.password);
  if (!codeOk || !passwordOk) {
    const left = OTP_MAX_ATTEMPTS - otp.attempts; // otp.attempts = ค่าหลังบวกครั้งนี้แล้ว
    return res.status(400).json({
      error:
        left > 0 ? `รหัสยืนยันหรือรหัสผ่านไม่ถูกต้อง เหลืออีก ${left} ครั้ง` : 'กรอกผิดเกินกำหนด กรุณากด "ส่งรหัสใหม่"',
      code: left > 0 ? 'OTP_WRONG' : 'OTP_LOCKED'
    });
  }

  // ยืนยันได้เฉพาะเมื่อบัญชียังเป็นของคนเดิม: เงื่อนไข password = hash ที่เพิ่งตรวจ กันกรณีมีคนสมัครทับระหว่างที่เรากำลังเทียบรหัส
  // (ไม่งั้นบัญชีที่ถูกเปลี่ยนเป็นรหัสผ่านของผู้ร้ายจะถูกยืนยัน แล้วผู้ร้ายล็อกอินได้)
  const verified = await db.transaction(async () => {
    // ล็อกเบอร์ที่รอไว้ก่อนแตะแถวผู้ใช้ (ลำดับเดียวกับ /register และ POST /admin/users กันล็อกชนกันเอง)
    // ถ้ามีคนสมัครทับระหว่างทางจนเบอร์ที่รอเปลี่ยน รหัสผ่านก็ถูกเปลี่ยนด้วย UPDATE ข้างล่างจะไม่ผ่านอยู่แล้ว
    if (user.pending_phone) await db.lock('phone:' + user.pending_phone);
    const updated = await db.run(
      'UPDATE users SET email_verified = 1 WHERE id = ? AND email_verified = 0 AND password = ?',
      user.id,
      user.password
    );
    if (!updated.changes) return false;
    await db.run('DELETE FROM email_otps WHERE user_id = ?', user.id);
    await claimPendingPhone(user.id, user.pending_phone);
    return true;
  });
  if (!verified) {
    return res
      .status(409)
      .json({ error: 'ข้อมูลการสมัครเพิ่งถูกเปลี่ยน กรุณากรอกรหัสยืนยันและรหัสผ่านล่าสุดอีกครั้ง' });
  }
  res.locals.audit = { actor: { id: user.id, name: user.name, role: user.role }, targetId: user.id };

  // อาจารย์ยืนยันอีเมลแล้ว -> แจ้ง admin ทุกคนให้อนุมัติ
  if (user.role === 'teacher') {
    try {
      const admins = await db.all('SELECT * FROM users WHERE role = ?', 'admin');
      const { phone } = await db.get('SELECT phone FROM users WHERE id = ?', user.id); // เบอร์จริงหลังย้ายเบอร์ที่รอไว้แล้ว
      const message = `มีอาจารย์สมัครสมาชิกใหม่รอการอนุมัติ (ยืนยันอีเมลแล้ว)\n\nชื่อ: ${user.name}\nอีเมล: ${user.email}\nเบอร์โทร: ${phone || '-'}\n\nกรุณาเข้าระบบเพื่ออนุมัติหรือปฏิเสธคำขอนี้`;
      await notifyStudents(admins, null, message);
    } catch (err) {
      console.error('แจ้งเตือน admin ไม่สำเร็จ:', err.message);
    }
  }

  res.json({
    message:
      user.status === 'pending'
        ? 'ยืนยันอีเมลสำเร็จ — บัญชีอาจารย์ต้องรอแอดมินอนุมัติก่อน ระบบจะส่งอีเมลแจ้งเมื่ออนุมัติแล้ว'
        : 'ยืนยันอีเมลสำเร็จ เข้าสู่ระบบได้เลย',
    status: user.status
  });
});

// ================= ขอรหัส OTP ใหม่ =================
router.post('/register/resend', limits.otpResend, async (req, res) => {
  const email = normEmail(req.body.email);
  const user = email && (await db.get('SELECT * FROM users WHERE email = ?', email));
  if (!user || user.email_verified) {
    return res.status(400).json({ error: 'ไม่พบบัญชีที่รอยืนยันด้วยอีเมลนี้' });
  }
  const otp = await db.get('SELECT sent_at FROM email_otps WHERE user_id = ?', user.id);
  const wait = otp ? Number(otp.sent_at) + OTP_RESEND_COOLDOWN_MS - Date.now() : 0;
  if (wait > 0) {
    return res.status(429).json({
      error: `กรุณารออีก ${Math.ceil(wait / 1000)} วินาทีก่อนขอรหัสใหม่`,
      code: 'OTP_COOLDOWN',
      retryAfter: Math.ceil(wait / 1000)
    });
  }
  // จองโควตา "ก่อน" ส่งอีเมลจริง — ผ่านแล้วนับถาวร ต่อให้ client ตัดการเชื่อมต่อไปก่อนได้คำตอบ
  const quota = await reserveOtpSend(user.email);
  if (!quota.ok) return quotaExceeded(res, quota);
  res.locals.audit = { actor: { id: user.id, name: user.name, role: user.role }, targetId: user.id };
  const sent = await issueOtp(user);
  res.json({ message: sent ? `ส่งรหัสยืนยันใหม่ไปที่ ${email} แล้ว` : 'ส่งอีเมลไม่สำเร็จ กรุณาลองใหม่อีกครั้ง' });
});

// ================= LOGIN =================
router.post('/login', limits.loginPerIp, limits.loginPerAccount, limits.loginPerEmail, async (req, res) => {
  const { password } = req.body;
  const email = normEmail(req.body.email); // A@x.com = a@x.com
  // เอา remember ออกจาก body ก่อน audit log เก็บ: log ควรมีเฉพาะค่าที่มีผลจริง (details.remember ข้างล่าง)
  // ไม่ใช่ที่ผู้ใช้ส่งมา — อาจารย์ส่ง remember: true มาก็ไม่มีผล แต่ log จะดูเหมือนจดจำเครื่อง
  const wantsRemember = req.body.remember === true;
  delete req.body.remember;

  const user = await db.get('SELECT * FROM users WHERE email = ?', email);

  // ไม่บอกว่าผิดที่อีเมลหรือรหัสผ่าน (กันไล่เช็คว่าอีเมลไหนมีบัญชี) และเทียบรหัสเสมอให้เวลาตอบเท่ากัน
  const isMatch = await bcrypt.compare(String(password ?? ''), user ? user.password : DUMMY_HASH);
  if (!user || !isMatch) {
    return res.status(401).json({ error: 'อีเมลหรือรหัสผ่านไม่ถูกต้อง' });
  }

  if (!user.email_verified) {
    return res.status(403).json({
      error: 'กรุณายืนยันอีเมลก่อนเข้าสู่ระบบ (กรอกรหัส 6 หลักที่ส่งไปทางอีเมล)',
      code: 'EMAIL_NOT_VERIFIED',
      email: user.email
    });
  }
  if (user.status === 'pending') {
    return res
      .status(403)
      .json({ error: 'บัญชีนี้รอแอดมินอนุมัติ — ระบบจะส่งอีเมลแจ้งเมื่ออนุมัติแล้ว จึงเข้าสู่ระบบได้' });
  }
  if (user.status === 'rejected') {
    return res.status(403).json({ error: 'บัญชีนี้ไม่ได้รับการอนุมัติให้ใช้งาน' });
  }

  // สร้าง session ใหม่ + ล้าง session เก่าที่หมดอายุแล้วของผู้ใช้คนนี้
  // remember: นักศึกษาติ๊ก "จดจำเครื่องนี้" (role อื่นส่งมาก็ไม่มีผล — อาจารย์/เจ้าหน้าที่แก้ข้อมูลของคนอื่นได้)
  const remember = wantsRemember && user.role === 'student';
  const now = Math.floor(Date.now() / 1000);
  const sid = crypto.randomUUID();
  await db.run('DELETE FROM user_sessions WHERE user_id = ? AND expires_at < ?', user.id, now);
  await db.run(
    'INSERT INTO user_sessions (id, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)',
    sid,
    user.id,
    now,
    now + sessionMaxSeconds({ remember, role: user.role })
  );

  res.locals.audit = {
    actor: { id: user.id, name: user.name, role: user.role },
    ...(remember ? { details: { remember: true } } : {})
  };
  res.json({
    message: 'เข้าสู่ระบบสำเร็จ',
    token: issueToken(user, now, sid, { remember }),
    user: { id: user.id, name: user.name, role: user.role, ...(remember ? { remember: true } : {}) }
  });
});

// ================= ต่ออายุ token (หน้าเว็บเรียกให้อัตโนมัติระหว่างที่ผู้ใช้ยังใช้งานอยู่) =================
router.post('/auth/refresh', verifyToken, async (req, res) => {
  // token รุ่นเก่าที่ไม่มี sessionStart ใช้เวลาออก token แทน
  const sessionStart = req.user.sessionStart || req.user.iat;
  const now = Math.floor(Date.now() / 1000);
  // อ่านข้อมูลล่าสุดจากฐานข้อมูล (ถ้าถูกเปลี่ยน role ระหว่างใช้งาน token ใหม่จะได้ role ใหม่)
  // ไม่ใช่นักศึกษาแล้ว = เลิกจดจำเครื่อง (อายุ session กลับเป็น SESSION_MAX_HOURS)
  const user = await db.get('SELECT id, name, role FROM users WHERE id = ?', req.user.id);
  const remember = !!req.user.remember && user.role === 'student';
  // ครบพอดีก็ถือว่าครบ (>=) ไม่งั้นได้ token ที่ไม่เหลือเวลาแล้ว
  if (now - sessionStart >= sessionMaxSeconds({ remember, role: user.role })) {
    return res.status(401).json({
      error: remember
        ? `จดจำเครื่องนี้ครบ ${config.auth.rememberDays} วันแล้ว กรุณาเข้าสู่ระบบใหม่`
        : `ใช้งานต่อเนื่องครบ ${SESSION_MAX_HOURS} ชั่วโมงแล้ว กรุณาเข้าสู่ระบบใหม่`,
      code: 'SESSION_MAX'
    });
  }

  res.json({
    token: issueToken(user, sessionStart, req.user.sid, { remember }),
    user: { ...user, ...(remember ? { remember: true } : {}) }
  });
});

// ================= ออกจากระบบ: ยกเลิก session นี้ (token เดิมใช้ไม่ได้ทันที) =================
router.post('/auth/logout', verifyToken, async (req, res) => {
  await db.run('DELETE FROM user_sessions WHERE id = ?', req.user.sid);
  res.json({ message: 'ออกจากระบบแล้ว' });
});

// ================= เปลี่ยนรหัสผ่านของตัวเอง (ทุก role) =================
router.patch('/me/password', verifyToken, limits.passwordChange, async (req, res) => {
  const { current_password, new_password } = req.body;

  if (!current_password || !new_password) {
    return res.status(400).json({ error: 'กรุณากรอกรหัสผ่านเดิมและรหัสผ่านใหม่' });
  }
  const pwProblem = passwordProblem(new_password);
  if (pwProblem) {
    return res.status(400).json({ error: pwProblem });
  }

  const user = await db.get('SELECT * FROM users WHERE id = ?', req.user.id);
  if (!user || !(await bcrypt.compare(String(current_password), user.password))) {
    return res.status(400).json({ error: 'รหัสผ่านเดิมไม่ถูกต้อง' });
  }

  // เปลี่ยนรหัสแล้ว เครื่องอื่นที่ล็อกอินค้างไว้ต้องออกทันที (เผื่อบัญชีเคยถูกคนอื่นใช้) — เครื่องนี้ใช้ต่อได้
  await db.transaction(async () => {
    await db.run('UPDATE users SET password = ? WHERE id = ?', await bcrypt.hash(new_password, 10), req.user.id);
    await db.run('DELETE FROM user_sessions WHERE user_id = ? AND id <> ?', req.user.id, String(req.user.sid));
  });
  res.json({ message: 'เปลี่ยนรหัสผ่านสำเร็จ อุปกรณ์อื่นที่เข้าสู่ระบบไว้ถูกออกจากระบบแล้ว' });
});

module.exports = router;
