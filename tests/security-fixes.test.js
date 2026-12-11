// ทดสอบการแก้ปัญหาจากผลตรวจของ security-agent (13 ต.ค. 2569): M1 M2 L1 L2 L3 L5 L6 N1 N2 N3 N4 + hardening
// - ใช้ X-Forwarded-For ปลอม IP ต่อคำขอ (server ทดสอบเชื่อ proxy 1 ชั้น) เพื่อไม่ชนตัวจำกัด 5 ครั้ง/ชม./IP ของ /register
// - M1 / N3 ทดสอบแบบกำหนดจังหวะได้: ถือล็อกแถว/ล็อกเบอร์ไว้ใน Postgres ให้คำขอของ server ไปรอ แล้วค่อยปล่อย (ไม่พึ่งเวลา)
// - N1 ใช้ socket ดิบส่งคำขอแล้วตัดการเชื่อมต่อทันที + ใส่ประวัติการส่งลงตาราง otp_sends ตรง ๆ แทนการรอเวลา
const net = require('net');
const { Client } = require('pg');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const express = require('express');
const { check, expect, done } = require('./helpers').suite();
const { BASE_URL, readOtp, otpCount, sleep, JWT_SECRET } = require('./helpers');

let ipSeq = 0;
const nextIp = () => `10.20.${Math.floor(ipSeq / 250)}.${(ipSeq++ % 250) + 1}`;

// เรียก API โดยระบุ IP ได้ (ไม่ระบุ = สุ่ม IP ใหม่ทุกครั้ง)
async function call(method, urlPath, body, { token, ip = nextIp() } = {}) {
  const r = await fetch(BASE_URL + urlPath, {
    method,
    headers: {
      'Content-Type': 'application/json',
      'X-Forwarded-For': ip,
      ...(token ? { Authorization: 'Bearer ' + token } : {})
    },
    body: body ? JSON.stringify(body) : undefined
  });
  let data = null;
  try {
    data = await r.json();
  } catch {
    // ตอบไม่ใช่ JSON
  }
  return { status: r.status, data };
}

const reg = (email, extra = {}) =>
  call('POST', '/register', { name: 'สมชาย ใจดี', email, password: 'pass1234', role: 'student', ...extra });
const login = (email, password) => call('POST', '/login', { email, password });
const verify = (email, code, password = 'pass1234') => call('POST', '/register/verify', { email, code, password });

async function section(title, fn) {
  console.log(`--- ${title} ---`);
  try {
    await fn();
  } catch (err) {
    check(`${title}: finished without crashing`, false, err.stack || String(err));
  }
}

(async () => {
  const sql = new Client({ connectionString: process.env.DATABASE_URL }); // ถือ transaction
  const mon = new Client({ connectionString: process.env.DATABASE_URL }); // แอบดูว่าคำขอไปรอล็อกหรือยัง
  await sql.connect();
  await mon.connect();
  const rowOf = async email => (await mon.query('SELECT * FROM users WHERE email = $1', [email])).rows[0];

  // รอจน server มีคำขอไปรอล็อกอย่างน้อย n คำขอ (เช่นมาถึงคำสั่ง UPDATE ที่ชนกับ transaction ที่เราถืออยู่ หรือรอ advisory lock)
  async function waitForLockWaiters(n = 1, ms = 8000) {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      const { rows } = await mon.query(
        "SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'"
      );
      if (rows[0].n >= n) return true;
      await sleep(40);
    }
    return false;
  }

  // รันคำสั่งชุดหนึ่งใน transaction ที่เราถือไว้ (steps = [[sql, params], ...]) -> ยิงคำขอ -> รอให้คำขอไปติดล็อก
  // -> COMMIT -> คืนผลคำขอ · จำลองคำขออีกตัวที่ทำงานค้างอยู่กลางทาง ณ จังหวะที่เรากำหนดได้
  async function raceWithTx(steps, fireRequest, waiters = 1) {
    await sql.query('BEGIN');
    try {
      for (const [text, params] of steps) await sql.query(text, params);
      const pending = fireRequest();
      const waited = await waitForLockWaiters(waiters);
      await sql.query('COMMIT');
      return { waited, result: await pending };
    } catch (err) {
      await sql.query('ROLLBACK').catch(() => {});
      throw err;
    }
  }

  // ถือล็อกแถว (lockSql) -> ยิงคำขอ -> รอให้คำขอไปติดล็อก -> COMMIT -> คืนผลคำขอ
  const raceWithLock = (lockSql, params, fireRequest) => raceWithTx([[lockSql, params]], fireRequest);

  const adminToken = (await login('admin@t.com', 'admin123')).data.token;

  // ======================= M1: สมัครทับ vs ยืนยัน OTP =======================
  await section('M1: ยืนยัน OTP ต้องไม่ยึดบัญชีที่ถูกสมัครทับระหว่างทาง', async () => {
    // (ก) ผู้ร้ายสมัครทับ "หลัง" ที่ verify อ่านข้อมูลไปแล้ว แต่ก่อน verify เขียน
    const email = 'race-verify@t.com';
    expect('victim registers', await reg(email, { password: 'victimpw1' }), 200);
    const code = await readOtp(email);
    const attackerHash = bcrypt.hashSync('attackerpw1', 4);
    const a = await raceWithLock(
      "UPDATE users SET name = 'ผู้ร้าย แอบอ้าง', password = $1 WHERE email = $2",
      [attackerHash, email],
      () => verify(email, code, 'victimpw1')
    );
    check('(a) verify request really waited on the row lock', a.waited);
    check('(a) verify after password changed under it -> 409', a.result.status === 409, JSON.stringify(a.result));
    check(
      '(a) 409 message tells to re-enter latest code and password',
      /รหัสยืนยันและรหัสผ่านล่าสุด/.test(a.result.data?.error || ''),
      a.result.data?.error
    );
    check('(a) account NOT verified', (await rowOf(email)).email_verified === 0);
    check('(a) attacker cannot log in', (await login(email, 'attackerpw1')).status !== 200);

    // (ข) เจ้าของยืนยันสำเร็จ "ก่อน" ผู้ร้ายสมัครทับจะเขียน -> ผู้ร้ายต้องเขียนทับรหัสบัญชีที่ยืนยันแล้วไม่ได้
    const email2 = 'race-register@t.com';
    expect('victim2 registers', await reg(email2, { password: 'victimpw2' }), 200);
    const b = await raceWithLock('UPDATE users SET email_verified = 1 WHERE email = $1', [email2], () =>
      reg(email2, { name: 'ผู้ร้าย แอบอ้าง', password: 'attackerpw2' })
    );
    check('(b) register request really waited on the row lock', b.waited);
    check(
      '(b) overwrite of just-verified account -> 400 "อีเมลนี้ถูกใช้ไปแล้ว"',
      b.result.status === 400 && /อีเมลนี้ถูกใช้ไปแล้ว/.test(b.result.data?.error || ''),
      JSON.stringify(b.result)
    );
    check('(b) owner password intact (owner can log in)', (await login(email2, 'victimpw2')).status === 200);
    check('(b) attacker password not set', (await login(email2, 'attackerpw2')).status === 401);
    check('(b) name not overwritten', (await rowOf(email2)).name === 'สมชาย ใจดี');
  });

  await section('M1: สมัครทับ + verify พร้อมกัน (Promise.all หลายจังหวะ)', async () => {
    for (const delay of [0, 30, 60, 90, 120, 150]) {
      const email = `sweep${delay}@t.com`;
      expect(`sweep ${delay}ms: victim registers`, await reg(email, { password: 'victimpw1' }), 200);
      const code = await readOtp(email);
      const [ra, rv] = await Promise.all([
        reg(email, { name: 'ผู้ร้าย แอบอ้าง', password: 'attackerpw1' }),
        sleep(delay).then(() => verify(email, code, 'victimpw1'))
      ]);
      const attackerLogin = await login(email, 'attackerpw1');
      const victimLogin = await login(email, 'victimpw1');
      const label = `sweep ${delay}ms (attacker register ${ra.status}, victim verify ${rv.status})`;
      check(`${label}: attacker never gets in`, attackerLogin.status !== 200, String(attackerLogin.status));
      check(
        `${label}: if victim was told "verified", victim password works`,
        rv.status !== 200 || victimLogin.status === 200,
        `verify ${rv.status} login ${victimLogin.status}`
      );
      check(`${label}: never both succeed`, !(ra.status === 200 && rv.status === 200));
    }
  });

  // ======================= L1: ตัวนับ OTP ผิดต้อง atomic =======================
  await section('L1: เดารหัสผิดพร้อมกัน 10 คำขอ นับได้ไม่เกิน 5', async () => {
    const email = 'otp-parallel@t.com';
    expect('register', await reg(email), 200);
    const code = await readOtp(email);
    const wrong = code === '000000' ? '111111' : '000000';
    const results = await Promise.all(Array.from({ length: 10 }, () => verify(email, wrong)));
    const compared = results.filter(r => r.data?.code === 'OTP_WRONG').length;
    const { rows } = await mon.query(
      'SELECT attempts FROM email_otps o JOIN users u ON u.id = o.user_id WHERE u.email = $1',
      [email]
    );
    check(
      'all 10 rejected with 400',
      results.every(r => r.status === 400),
      JSON.stringify(results.map(r => r.status))
    );
    check('attempts stored in DB <= 5', rows[0].attempts <= 5, `attempts=${rows[0].attempts}`);
    check('guesses actually compared (OTP_WRONG) <= 5', compared <= 5, `compared=${compared}`);
    const afterLock = await verify(email, code);
    check(
      'locked: even the correct code is refused afterwards',
      afterLock.status === 400 && afterLock.data?.code === 'OTP_LOCKED',
      JSON.stringify(afterLock)
    );
  });

  await section('L1: ข้อความ "เหลืออีก N ครั้ง" ยังถูกต้อง', async () => {
    const email = 'otp-seq@t.com';
    expect('register', await reg(email), 200);
    const code = await readOtp(email);
    const wrong = code === '000000' ? '111111' : '000000';
    const outs = [];
    for (let i = 0; i < 5; i++) outs.push(await verify(email, wrong));
    check(
      'wrong #1-#4 say remaining 4,3,2,1',
      [4, 3, 2, 1].every(
        (n, i) => outs[i].data?.code === 'OTP_WRONG' && outs[i].data.error.includes(`เหลืออีก ${n} ครั้ง`)
      ),
      JSON.stringify(outs.slice(0, 4).map(r => r.data))
    );
    check('wrong #5 -> OTP_LOCKED', outs[4].data?.code === 'OTP_LOCKED', JSON.stringify(outs[4].data));
    const sixth = await verify(email, code);
    check('6th (correct code) -> OTP_LOCKED', sixth.data?.code === 'OTP_LOCKED', JSON.stringify(sixth.data));

    // ผิด 4 ครั้งแล้วถูก = ยังผ่าน (ครั้งที่ 5 ใช้สิทธิ์ได้)
    const email2 = 'otp-last@t.com';
    expect('register 2', await reg(email2), 200);
    const code2 = await readOtp(email2);
    const wrong2 = code2 === '000000' ? '111111' : '000000';
    for (let i = 0; i < 4; i++) await verify(email2, wrong2);
    expect('4 wrong then the correct code on the 5th try -> 200', await verify(email2, code2), 200);
    expect('and can log in', await login(email2, 'pass1234'), 200);
  });

  await section('L1: หมดอายุ/ไม่มีรหัส ยังตอบ OTP_EXPIRED', async () => {
    const email = 'otp-expired@t.com';
    expect('register', await reg(email), 200);
    const code = await readOtp(email);
    await mon.query('UPDATE email_otps SET expires_at = $1 WHERE user_id = (SELECT id FROM users WHERE email = $2)', [
      Date.now() - 1000,
      email
    ]);
    const r = await verify(email, code);
    check('expired -> OTP_EXPIRED', r.status === 400 && r.data?.code === 'OTP_EXPIRED', JSON.stringify(r));
  });

  // ======================= M2: จำกัดโดเมนอีเมลที่สมัครเองได้ (โควตาส่งอีเมลย้ายไปทดสอบที่ N1/N2 ท้ายไฟล์) =======================
  await section('M2: ALLOWED_EMAIL_DOMAINS (unit)', async () => {
    const { parseEmailDomains } = require('../src/config');
    const { isAllowedEmailDomain } = require('../src/middleware/validate');
    check(
      'parse: empty / unset -> [] (no restriction)',
      parseEmailDomains(undefined).length === 0 &&
        parseEmailDomains('').length === 0 &&
        parseEmailDomains(' , ,').length === 0
    );
    check(
      'parse: trims, lowercases, drops leading @ and blanks',
      JSON.stringify(parseEmailDomains(' Mail.XXX.ac.th , @xxx.ac.th ,,')) === '["mail.xxx.ac.th","xxx.ac.th"]',
      JSON.stringify(parseEmailDomains(' Mail.XXX.ac.th , @xxx.ac.th ,,'))
    );
    const allow = ['mail.xxx.ac.th', 'xxx.ac.th'];
    check(
      'no domains configured -> any email allowed',
      isAllowedEmailDomain('a@evil.com', []) && isAllowedEmailDomain('a@evil.com')
    );
    check(
      'listed domain allowed',
      isAllowedEmailDomain('a@mail.xxx.ac.th', allow) && isAllowedEmailDomain('b@xxx.ac.th', allow)
    );
    check('case-insensitive', isAllowedEmailDomain('A@MAIL.XXX.AC.TH', allow));
    check('other domain refused', !isAllowedEmailDomain('a@evil.com', allow));
    check('subdomain of a listed domain refused (exact match only)', !isAllowedEmailDomain('a@sub.xxx.ac.th', allow));
    check(
      'look-alike suffix refused',
      !isAllowedEmailDomain('a@xxx.ac.th.evil.com', allow) && !isAllowedEmailDomain('a@evilxxx.ac.th', allow)
    );
  });

  // ======================= L2: เบอร์โทร =======================
  await section('L2: รูปแบบเบอร์โทร (unit)', async () => {
    const { cleanPhone, isPhone, PHONE_ERROR } = require('../src/middleware/validate');
    check(
      'cleanPhone strips spaces, dashes, dots',
      cleanPhone(' 081-234 5678 ') === '0812345678' && cleanPhone('02.123.4567') === '021234567'
    );
    check(
      'cleanPhone: empty / not text -> ""',
      cleanPhone(undefined) === '' && cleanPhone(null) === '' && cleanPhone('   ') === ''
    );
    check('valid: 9 and 10 digits starting with 0', isPhone('0812345678') && isPhone('021234567'));
    check(
      'invalid: no leading 0, too short/long, letters, +66',
      !isPhone('812345678') &&
        !isPhone('08123456') &&
        !isPhone('08123456789') &&
        !isPhone('08123abcde') &&
        !isPhone('+66812345678')
    );
    check('error message in Thai', PHONE_ERROR === 'เบอร์โทรไม่ถูกต้อง (ตัวเลข 9–10 หลัก ขึ้นต้นด้วย 0)', PHONE_ERROR);
  });

  await section('L2: /register และ /admin/users ตรวจเบอร์ + ปรับรูปแบบ', async () => {
    for (const [i, phone] of ['12345', '1234567890', 'abcdefghij', '+66812345678', '08123'].entries()) {
      const r = await reg(`badphone${i}@t.com`, { phone });
      check(
        `register phone "${phone}" -> 400 with phone message`,
        r.status === 400 && r.data?.error === 'เบอร์โทรไม่ถูกต้อง (ตัวเลข 9–10 หลัก ขึ้นต้นด้วย 0)',
        JSON.stringify(r)
      );
    }
    const bad = await call(
      'POST',
      '/admin/users',
      { name: 'ผู้ใช้ เบอร์ผิด', email: 'badphone-admin@t.com', password: 'pass1234', role: 'student', phone: '999' },
      { token: adminToken }
    );
    check(
      'admin create with bad phone -> 400',
      bad.status === 400 && /เบอร์โทร/.test(bad.data?.error || ''),
      JSON.stringify(bad)
    );

    expect('register with "081-111 2222" accepted', await reg('phone-fmt@t.com', { phone: '081-111 2222' }), 200);
    check('stored normalized as 0811112222', (await rowOf('phone-fmt@t.com')).phone === '0811112222');
    expect(
      'admin create with "082.222.3333" accepted',
      await call(
        'POST',
        '/admin/users',
        {
          name: 'ผู้ใช้ เบอร์ดี',
          email: 'goodphone-admin@t.com',
          password: 'pass1234',
          role: 'student',
          phone: '082.222.3333'
        },
        { token: adminToken }
      ),
      200
    );
    check('admin-created stored normalized', (await rowOf('goodphone-admin@t.com')).phone === '0822223333');
    const dup = await reg('phone-dup@t.com', { phone: '0822223333' });
    check(
      'phone of verified (admin-created) account still refused',
      dup.status === 400 && /เบอร์โทรนี้ถูกใช้ไปแล้ว/.test(dup.data?.error || ''),
      JSON.stringify(dup)
    );
  });

  await section('L2: เบอร์ที่ค้างในบัญชีไม่ยืนยัน ย้ายตอนยืนยันสำเร็จ ไม่ใช่ตอนสมัคร', async () => {
    const P = '0899990001';
    // x ถือเบอร์ P (ยังไม่ยืนยัน) · y สมัครด้วยเบอร์เดิม -> ยังไม่แย่ง
    expect('x registers with P', await reg('hold-x@t.com', { phone: P }), 200);
    expect('y registers with the same P', await reg('hold-y@t.com', { phone: P }), 200);
    const x1 = await rowOf('hold-x@t.com');
    const y1 = await rowOf('hold-y@t.com');
    check('after y registers: x still holds P', x1.phone === P, JSON.stringify(x1.phone));
    check(
      'after y registers: y.phone is NULL, y.pending_phone = P',
      y1.phone === null && y1.pending_phone === P,
      JSON.stringify([y1.phone, y1.pending_phone])
    );
    expect('y verifies', await verify('hold-y@t.com', await readOtp('hold-y@t.com')), 200);
    const x2 = await rowOf('hold-x@t.com');
    const y2 = await rowOf('hold-y@t.com');
    check(
      'after y verifies: y.phone = P, pending cleared',
      y2.phone === P && y2.pending_phone === null,
      JSON.stringify([y2.phone, y2.pending_phone])
    );
    check('after y verifies: x released P', x2.phone === null, JSON.stringify(x2.phone));

    // ถ้าเจ้าของเบอร์ยืนยันก่อน: ผู้รอข้าม (phone คง NULL) แต่ยืนยันอีเมลได้ตามปกติ
    const Q = '0899990002';
    expect('x2 registers with Q', await reg('hold-x2@t.com', { phone: Q }), 200);
    expect('y2 registers with the same Q', await reg('hold-y2@t.com', { phone: Q }), 200);
    expect('x2 verifies first', await verify('hold-x2@t.com', await readOtp('hold-x2@t.com')), 200);
    expect('y2 verifies after (still succeeds)', await verify('hold-y2@t.com', await readOtp('hold-y2@t.com')), 200);
    const x3 = await rowOf('hold-x2@t.com');
    const y3 = await rowOf('hold-y2@t.com');
    check('verified owner keeps Q', x3.phone === Q, JSON.stringify(x3.phone));
    check(
      'waiting account skipped: phone NULL, pending cleared',
      y3.phone === null && y3.pending_phone === null,
      JSON.stringify([y3.phone, y3.pending_phone])
    );
    check('y2 can log in', (await login('hold-y2@t.com', 'pass1234')).status === 200);

    // แอดมินยังปล่อยเบอร์จากบัญชีไม่ยืนยันทันทีแบบเดิม
    expect('z registers with R', await reg('hold-z@t.com', { phone: '0899990003' }), 200);
    expect(
      'admin creates user with R held by unverified z',
      await call(
        'POST',
        '/admin/users',
        {
          name: 'สร้างโดย แอดมิน',
          email: 'hold-adm@t.com',
          password: 'pass1234',
          role: 'student',
          phone: '0899990003'
        },
        { token: adminToken }
      ),
      200
    );
    check(
      'R moved to admin-created account at once',
      (await rowOf('hold-adm@t.com')).phone === '0899990003' && (await rowOf('hold-z@t.com')).phone === null
    );

    const list = await call('GET', '/admin/users', null, { token: adminToken });
    check(
      'GET /admin/users does not expose pending_phone',
      Array.isArray(list.data) && list.data.length > 3 && list.data.every(u => !('pending_phone' in u)),
      JSON.stringify(list.data?.[0])
    );
  });

  // ======================= L3: ตัวตรวจอีเมล =======================
  await section('L3: isEmail เข้มขึ้น', async () => {
    const { isEmail } = require('../src/middleware/validate');
    for (const bad of [
      'a<b@x.com',
      'x,y@evil.com',
      'ชื่อ<a@b.com>',
      'a b@x.com',
      'a@b',
      'a@b.c',
      '@x.com',
      'a@@x.com',
      'a@x..com',
      `${'a'.repeat(250)}@x.com`
    ]) {
      check(`isEmail rejects "${bad.slice(0, 30)}"`, !isEmail(bad));
    }
    for (const good of ['first.last+tag@mail.example.ac.th', 'a@b.co', 'USER_1%x@Sub-Domain.example.com']) {
      check(`isEmail accepts "${good}"`, isEmail(good));
    }
    const r = await reg('a<b@x.com');
    check(
      'register with a<b@x.com -> 400 "รูปแบบอีเมลไม่ถูกต้อง"',
      r.status === 400 && /รูปแบบอีเมลไม่ถูกต้อง/.test(r.data?.error || ''),
      JSON.stringify(r)
    );
    const r2 = await call(
      'POST',
      '/admin/users',
      { name: 'ผู้ใช้ อีเมลผิด', email: 'x,y@evil.com', password: 'pass1234', role: 'student' },
      { token: adminToken }
    );
    check('admin create with x,y@evil.com -> 400', r2.status === 400, JSON.stringify(r2));
    expect(
      'register with first.last+tag@mail.example.ac.th -> 200',
      await reg('first.last+tag@mail.example.ac.th'),
      200
    );
    check(
      'login still does not validate email format (unknown -> 401)',
      (await login('a<b@x.com', 'pass1234')).status === 401
    );
  });

  // ======================= L5: ข้อมูลส่วนบุคคลใน log =======================
  await section('L5: ปิดบังอีเมล/เบอร์ใน log (unit)', async () => {
    const { maskEmail, smsLogLine } = require('../src/utils/privacy');
    check(
      'maskEmail keeps first char + domain',
      maskEmail('somchai@mail.xxx.ac.th') === 's***@mail.xxx.ac.th',
      maskEmail('somchai@mail.xxx.ac.th')
    );
    check('maskEmail short local part', maskEmail('a@b.co') === 'a***@b.co');
    check(
      'maskEmail garbage -> ***',
      maskEmail('') === '***' && maskEmail(undefined) === '***' && maskEmail('no-at-sign') === '***'
    );
    const prod = smsLogLine('0812345678', 'ข้อความลับ', true);
    check(
      'production SMS log has no phone and no message',
      !prod.includes('0812345678') && !prod.includes('ข้อความลับ') && /SMS/.test(prod),
      prod
    );
    const dev = smsLogLine('0812345678', 'ข้อความ', false);
    check('non-production SMS log keeps phone and message', dev.includes('0812345678') && dev.includes('ข้อความ'), dev);
  });

  await section('L5: log ของ server มีอีเมลเต็มเฉพาะบรรทัด [OTP-DEV]', async () => {
    const fs = require('fs');
    const email = 'maskme@t.com';
    expect('register (triggers the "no Gmail configured" log line)', await reg(email), 200);
    await readOtp(email);
    const log = fs.readFileSync(process.env.TEST_SERVER_LOG, 'utf8').split('\n');
    const withFull = log.filter(l => l.includes(email));
    check(
      'some line mentions the masked address m***@t.com',
      log.some(l => l.includes('m***@t.com'))
    );
    check(
      'full address appears only on [OTP-DEV] lines',
      withFull.length > 0 && withFull.every(l => l.includes('[OTP-DEV]')),
      JSON.stringify(withFull.filter(l => !l.includes('[OTP-DEV]')))
    );
  });

  // ======================= L6: SSL ไปฐานข้อมูล =======================
  await section('L6: เลือก ssl option (unit)', async () => {
    const { resolveDatabaseSsl } = require('../src/db/ssl');
    const cloud = 'postgresql://u:p@aws-0-x.pooler.supabase.com:5432/postgres';
    const pem = '-----BEGIN CERTIFICATE-----\nAAAA\n-----END CERTIFICATE-----';
    const a = resolveDatabaseSsl({ url: cloud });
    check(
      'cloud host, no CA -> unchanged (rejectUnauthorized:false)',
      JSON.stringify(a.ssl) === '{"rejectUnauthorized":false}',
      JSON.stringify(a.ssl)
    );
    const b = resolveDatabaseSsl({ url: cloud, caCert: pem });
    check(
      'cloud host + CA -> verify with that CA',
      b.ssl?.rejectUnauthorized === true && b.ssl.ca === pem,
      JSON.stringify(b.ssl)
    );
    const c = resolveDatabaseSsl({ url: cloud, caCert: pem.replace(/\n/g, '\\n') });
    check('CA written with literal \\n is converted to real newlines', c.ssl?.ca === pem, JSON.stringify(c.ssl));
    const d = resolveDatabaseSsl({ url: 'postgres://u:p@localhost:5432/db', caCert: pem });
    check('localhost -> no SSL even with CA', d.ssl === false);
    const e = resolveDatabaseSsl({ url: cloud, sslSetting: 'false', caCert: pem });
    check('DATABASE_SSL=false -> no SSL', e.ssl === false);
    const f = resolveDatabaseSsl({ url: 'postgres://u:p@localhost:5432/db', sslSetting: 'true' });
    check('DATABASE_SSL=true on localhost -> SSL (unverified without CA)', f.ssl?.rejectUnauthorized === false);
    const g = resolveDatabaseSsl({ url: `${cloud}?sslmode=require`, caCert: '   ' });
    check(
      'sslmode removed from URL; blank CA ignored',
      !g.connectionString.includes('sslmode') && g.ssl?.rejectUnauthorized === false,
      JSON.stringify(g)
    );
    const h = resolveDatabaseSsl({ url: `${cloud}?sslmode=disable` });
    check('sslmode=disable -> no SSL', h.ssl === false);
  });

  // ======================= Hardening =======================
  await section('Hardening: JWT รับเฉพาะ HS256', async () => {
    const good = (await login('admin@t.com', 'admin123')).data.token;
    const p = jwt.decode(good);
    expect('real HS256 token works', await call('GET', '/notifications/me', null, { token: good }), 200);
    const payload = { id: p.id, role: p.role, sessionStart: p.sessionStart, sid: p.sid };
    const hs512 = jwt.sign(payload, JWT_SECRET, { algorithm: 'HS512', expiresIn: '1h' });
    const r = await call('GET', '/notifications/me', null, { token: hs512 });
    check(
      'token signed HS512 with the right secret -> 401 TOKEN_INVALID',
      r.status === 401 && r.data?.code === 'TOKEN_INVALID',
      JSON.stringify(r)
    );
    const none = jwt.sign(payload, '', { algorithm: 'none' });
    check('alg none -> 401', (await call('GET', '/notifications/me', null, { token: none })).status === 401);
  });

  await section('Hardening: system_admin รีเซ็ตรหัสของ system_admin คนอื่นไม่ได้', async () => {
    const mk = (email, role) =>
      call(
        'POST',
        '/admin/users',
        { name: 'ผู้ดูแลระบบ ทดสอบ', email, password: 'pass1234', role },
        { token: adminToken }
      );
    const sys1 = (await mk('sys1@t.com', 'system_admin')).data?.userId;
    const sys2 = (await mk('sys2@t.com', 'system_admin')).data?.userId;
    const stu = (await mk('stu-reset@t.com', 'student')).data?.userId;
    const t1 = (await login('sys1@t.com', 'pass1234')).data.token;
    const r = await call('PATCH', `/admin/users/${sys2}/password`, { new_password: 'hacked1234' }, { token: t1 });
    check(
      'system_admin resets another system_admin -> 403 with explanation',
      r.status === 403 && /ผู้ดูแลระบบ/.test(r.data?.error || ''),
      JSON.stringify(r)
    );
    check('sys2 password unchanged', (await login('sys2@t.com', 'pass1234')).status === 200);
    check(
      'sys2 cannot be logged into with the attempted password',
      (await login('sys2@t.com', 'hacked1234')).status === 401
    );
    expect(
      'system_admin resets self -> 400',
      await call('PATCH', `/admin/users/${sys1}/password`, { new_password: 'newpass1234' }, { token: t1 }),
      400
    );
    expect(
      'system_admin resets a student -> 200',
      await call('PATCH', `/admin/users/${stu}/password`, { new_password: 'reset12345' }, { token: t1 }),
      200
    );
    expect(
      'admin resets a system_admin -> 200',
      await call('PATCH', `/admin/users/${sys2}/password`, { new_password: 'byadmin1234' }, { token: adminToken }),
      200
    );
    check('sys2 now logs in with the admin-set password', (await login('sys2@t.com', 'byadmin1234')).status === 200);
  });

  // ======================= N1 / N2: โควตาการส่งอีเมลรหัสยืนยัน (ตาราง otp_sends) =======================
  // เพดาน: ต่ออีเมล 3 ครั้ง/3 ชม. · ทั้งระบบ 60 ครั้ง/ชม. และ 200 ครั้ง/วัน (นับตอนจะส่งจริง ใน transaction + advisory lock)
  const PORT = Number(new URL(BASE_URL).port);
  const MIN = 60 * 1000;
  const HOUR = 60 * MIN;
  const resetSends = () => mon.query('TRUNCATE otp_sends');
  const sendsOf = async email =>
    (await mon.query('SELECT count(*)::int AS n FROM otp_sends WHERE email = $1', [email])).rows[0].n;
  const resend = email => call('POST', '/register/resend', { email });
  // ข้ามช่วงรอ 60 วินาทีระหว่างขอรหัส (เลื่อนเวลาส่งรหัสล่าสุดย้อนหลัง) โดยไม่ต้อง sleep
  const skipCooldown = email =>
    mon.query(
      'UPDATE email_otps SET sent_at = sent_at - 61000 WHERE user_id = (SELECT id FROM users WHERE email = $1)',
      [email]
    );
  // ใส่ประวัติการส่งของอีเมลสมมติ n ฉบับ: sent_at = now - startAgoMs - g * stepMs (g = 1..n)
  const seedSends = (n, startAgoMs, stepMs) =>
    mon.query(
      `INSERT INTO otp_sends (email, sent_at)
       SELECT 'seed' || g || '@x.com', ${Date.now() - startAgoMs} - g * ${stepMs} FROM generate_series(1, ${n}) g`
    );
  // รอจน server ส่งอีเมลฉบับที่ n ของอีเมลนี้ (นับจากบรรทัด [OTP-DEV] ใน log)
  async function waitForSent(email, n, ms = 5000) {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (otpCount(email) >= n) return true;
      await sleep(50);
    }
    return false;
  }
  // ส่ง POST แบบ socket ดิบ แล้วตัดการเชื่อมต่อทันทีที่เขียนเสร็จ (ไม่รอคำตอบ) — จำลอง client ที่หลุดก่อนได้คำตอบ
  function postThenHangUp(urlPath, body) {
    return new Promise((resolve, reject) => {
      const payload = Buffer.from(JSON.stringify(body));
      const head = Buffer.from(
        `POST ${urlPath} HTTP/1.1\r\nHost: localhost\r\nContent-Type: application/json\r\nX-Forwarded-For: ${nextIp()}\r\nContent-Length: ${payload.length}\r\nConnection: close\r\n\r\n`
      );
      const socket = net.connect(PORT, '127.0.0.1');
      socket.on('error', reject);
      socket.on('close', resolve);
      socket.on('connect', () => socket.write(Buffer.concat([head, payload]), () => socket.destroy()));
    });
  }

  await section('N1: ตัดการเชื่อมต่อก่อนได้คำตอบ (ขอรหัสใหม่) ต้องยังนับโควตา', async () => {
    await resetSends();
    const email = 'abort-resend@t.com';
    expect('register (email 1 of 3)', await reg(email), 200);
    for (const n of [2, 3]) {
      await skipCooldown(email);
      await postThenHangUp('/register/resend', { email });
      check(`aborted resend #${n}: server still sent the email`, await waitForSent(email, n));
    }
    await skipCooldown(email);
    const over = await resend(email);
    check(
      '4th request (client stayed) -> 429 RATE_LIMITED',
      over.status === 429 && over.data?.code === 'RATE_LIMITED',
      JSON.stringify(over)
    );
    check('only 3 emails really sent', otpCount(email) === 3, String(otpCount(email)));
    check('all 3 counted in otp_sends', (await sendsOf(email)) === 3, String(await sendsOf(email)));
  });

  await section('N1: ตัดการเชื่อมต่อก่อนได้คำตอบ (สมัคร) ต้องยังนับโควตา และ 429 ไม่แก้ข้อมูลบัญชี', async () => {
    await resetSends();
    const email = 'abort-register@t.com';
    const body = { name: 'สมชาย ใจดี', email, password: 'pass1234', role: 'student' };
    expect('register (email 1 of 3)', await reg(email), 200);
    for (const n of [2, 3]) {
      await skipCooldown(email);
      await postThenHangUp('/register', body);
      check(`aborted register #${n}: server still sent the email`, await waitForSent(email, n));
    }
    await skipCooldown(email);
    const over = await reg(email, { name: 'ผู้ร้าย แอบอ้าง', password: 'attackerpw1' });
    check(
      '4th request -> 429 RATE_LIMITED',
      over.status === 429 && over.data?.code === 'RATE_LIMITED',
      JSON.stringify(over)
    );
    check('only 3 emails really sent', otpCount(email) === 3, String(otpCount(email)));
    check('429 changed nothing: name kept', (await rowOf(email)).name === 'สมชาย ใจดี');
    check(
      '429 changed nothing: old password still the account password',
      (await login(email, 'attackerpw1')).status !== 200
    );
  });

  await section('N1: คำขอที่ไม่ได้ส่งอีเมลจริง (ข้อมูลผิด / ยังไม่ครบ 60 วิ) ไม่กินโควตา', async () => {
    await resetSends();
    const email = 'nosend@t.com';
    const bad = [];
    for (let i = 0; i < 6; i++) bad.push((await reg(email, { password: 'short' })).status);
    check(
      '6 invalid registrations -> 400 each',
      bad.every(s => s === 400),
      JSON.stringify(bad)
    );
    check('invalid requests used no quota', (await sendsOf(email)) === 0);

    expect('valid register (email 1 of 3)', await reg(email), 200);
    // สมัครทับภายใน 60 วิ = ไม่ส่งซ้ำ ไม่นับ
    for (let i = 0; i < 4; i++)
      expect(`re-register within 60s #${i + 1} -> 200 (sends nothing)`, await reg(email), 200);
    // ขอรหัสใหม่ไม่ครบ 60 วิ = 429 OTP_COOLDOWN ไม่นับ
    for (let i = 0; i < 4; i++) {
      const r = await resend(email);
      check(`resend within 60s #${i + 1} -> 429 OTP_COOLDOWN`, r.status === 429 && r.data?.code === 'OTP_COOLDOWN');
    }
    check('still exactly 1 counted', (await sendsOf(email)) === 1, String(await sendsOf(email)));
    check('still exactly 1 email sent', otpCount(email) === 1, String(otpCount(email)));

    // โควตาเหลือครบ: ขอได้อีก 2 แล้วครั้งที่ 3 โดนจำกัด
    for (const n of [2, 3]) {
      await skipCooldown(email);
      const r = await resend(email);
      check(`resend after cooldown (email ${n} of 3) -> 200`, r.status === 200, JSON.stringify(r));
    }
    await skipCooldown(email);
    const over = await resend(email);
    check(
      'next one -> 429 RATE_LIMITED',
      over.status === 429 && over.data?.code === 'RATE_LIMITED',
      JSON.stringify(over)
    );
  });

  await section('N1: ยิงพร้อมกัน — รวมกันไม่เกินเพดานต่ออีเมล', async () => {
    await resetSends();
    const email = 'burst@t.com';
    expect('register (email 1 of 3)', await reg(email), 200);
    await skipCooldown(email);
    // ถือล็อกตัวนับไว้ ให้ 8 คำขอผ่านด่านรอ 60 วิไปกองรอที่ตัวนับพร้อมกัน แล้วค่อยปล่อย
    const r = await raceWithTx(
      [["SELECT pg_advisory_xact_lock(hashtext('otp-send'))", []]],
      () => Promise.all(Array.from({ length: 8 }, () => resend(email))),
      8
    );
    check('all 8 requests queued on the counter lock', r.waited);
    const ok = r.result.filter(x => x.status === 200).length;
    const limited = r.result.filter(x => x.status === 429 && x.data?.code === 'RATE_LIMITED').length;
    check('exactly 2 more allowed (3 total)', ok === 2, JSON.stringify(r.result.map(x => x.status)));
    check('the other 6 -> 429 RATE_LIMITED', limited === 6, JSON.stringify(r.result.map(x => x.status)));
    check('3 emails sent / 3 counted', otpCount(email) === 3 && (await sendsOf(email)) === 3);
  });

  await section('N1: ยิงพร้อมกัน — รวมกันไม่เกินเพดานรวมทั้งระบบ 60/ชม.', async () => {
    const emails = Array.from({ length: 8 }, (_, i) => `sys-burst${i}@t.com`);
    for (const e of emails) expect(`register ${e}`, await reg(e), 200);
    for (const e of emails) await skipCooldown(e);
    await resetSends();
    await seedSends(55, 0, 1000); // ชั่วโมงนี้ส่งไปแล้ว 55 เหลือที่ว่าง 5
    const r = await raceWithTx(
      [["SELECT pg_advisory_xact_lock(hashtext('otp-send'))", []]],
      () => Promise.all(emails.map(e => resend(e))),
      8
    );
    check('all 8 requests queued on the counter lock', r.waited);
    const ok = r.result.filter(x => x.status === 200).length;
    const limited = r.result.filter(x => x.status === 429 && x.data?.code === 'RATE_LIMITED').length;
    check('exactly 5 allowed', ok === 5, JSON.stringify(r.result.map(x => x.status)));
    check('the other 3 -> 429 RATE_LIMITED', limited === 3, JSON.stringify(r.result.map(x => x.status)));
    const { rows } = await mon.query('SELECT count(*)::int AS n FROM otp_sends WHERE sent_at > $1', [
      Date.now() - HOUR
    ]);
    check('hourly total is exactly 60', rows[0].n === 60, String(rows[0].n));
  });

  await section('N1/N2: เพดานต่ออีเมล 3 ครั้ง/3 ชม. + ข้อความบอกเวลารอและทางติดต่อเจ้าหน้าที่', async () => {
    await resetSends();
    const email = 'window@t.com';
    expect('register (email 1 of 3)', await reg(email), 200);
    // อีก 2 ฉบับเมื่อ 170 นาทีก่อน (ยังอยู่ในช่วง 3 ชม. อีก 10 นาทีจะหลุด)
    await mon.query('INSERT INTO otp_sends (email, sent_at) VALUES ($1, $2), ($1, $3)', [
      email,
      Date.now() - 170 * MIN,
      Date.now() - 171 * MIN
    ]);
    await skipCooldown(email);
    const r = await resend(email);
    check(
      '3 in the last 3 hours -> 429 RATE_LIMITED',
      r.status === 429 && r.data?.code === 'RATE_LIMITED',
      JSON.stringify(r)
    );
    check('message says wait about 10 minutes', /รอประมาณ (9|10|11) นาที/.test(r.data?.error || ''), r.data?.error);
    check(
      'message says to contact staff / admin if not yours',
      /เจ้าหน้าที่|ผู้ดูแลระบบ/.test(r.data?.error || ''),
      r.data?.error
    );
    expect('another email is not affected', await reg('window-other@t.com'), 200);

    // เมื่อฉบับเก่าหลุดช่วง 3 ชม. ก็ขอได้อีก (เลื่อนทุกแถวย้อนหลัง 20 นาที: เหลือในช่วงแค่ฉบับแรก)
    await mon.query('UPDATE otp_sends SET sent_at = sent_at - $2 WHERE email = $1', [email, 20 * MIN]);
    expect('older sends expire -> allowed again', await resend(email), 200);

    // ส่งครบ 3 ฉบับเมื่อกี้ทั้งหมด: ต้องรอเกือบ 3 ชม. ข้อความบอกเป็นชั่วโมง
    const email2 = 'window2@t.com';
    expect('register window2', await reg(email2), 200);
    await mon.query('INSERT INTO otp_sends (email, sent_at) VALUES ($1, $2), ($1, $2)', [email2, Date.now() - 1000]);
    await skipCooldown(email2);
    const r2 = await resend(email2);
    check(
      'wait over 2 hours is shown in hours',
      r2.status === 429 && /รอประมาณ 3 ชั่วโมง/.test(r2.data?.error || ''),
      JSON.stringify(r2.data)
    );
  });

  await section('N1: เพดานรวมทั้งระบบ 60 ฉบับ/ชม. (นับจากตาราง ไม่ใช่ตัวนับในหน่วยความจำ)', async () => {
    await resetSends();
    await seedSends(58, 0, 1000); // ชั่วโมงนี้ส่งไปแล้ว 58 เหลือที่ว่าง 2
    expect('#59 allowed', await reg('hour-1@t.com'), 200);
    expect('#60 allowed', await reg('hour-2@t.com'), 200);
    const over = await reg('hour-3@t.com');
    check(
      '#61 -> 429 RATE_LIMITED with the busy-system message + wait time',
      over.status === 429 &&
        over.data?.code === 'RATE_LIMITED' &&
        /จำนวนมาก/.test(over.data?.error || '') &&
        /รอประมาณ \d+ นาที/.test(over.data?.error || ''),
      JSON.stringify(over)
    );
    check('429 left nothing behind: account not created', (await rowOf('hour-3@t.com')) === undefined);
    check('no email for the blocked request', otpCount('hour-3@t.com') === 0);
    // อยู่ที่เพดานแล้ว แต่สมัครทับภายใน 60 วิไม่ส่งอีเมลจึงไม่ต้องใช้โควตา
    expect('re-register within 60s at the cap -> still 200', await reg('hour-1@t.com'), 200);
    // ฉบับที่เกิน 1 ชม. ไม่นับ
    await mon.query('UPDATE otp_sends SET sent_at = sent_at - $1', [HOUR + MIN]);
    expect('after an hour the cap frees up', await reg('hour-3@t.com'), 200);
  });

  await section('N1: เพดานรวมทั้งระบบ 200 ฉบับ/วัน', async () => {
    await resetSends();
    // 199 ฉบับกระจายอยู่ระหว่าง 2–19 ชม.ก่อน (ชั่วโมงนี้ไม่มี จึงชนเฉพาะเพดานรายวัน)
    await seedSends(199, 2 * HOUR, 5 * MIN);
    expect('#200 allowed', await reg('day-1@t.com'), 200);
    const over = await reg('day-2@t.com');
    check(
      '#201 -> 429 RATE_LIMITED with the daily message + wait in hours',
      over.status === 429 &&
        over.data?.code === 'RATE_LIMITED' &&
        /วันนี้ระบบส่งอีเมลรหัสยืนยันครบ/.test(over.data?.error || '') &&
        /รอประมาณ \d+ ชั่วโมง/.test(over.data?.error || ''),
      JSON.stringify(over)
    );
    check('429 left nothing behind: account not created', (await rowOf('day-2@t.com')) === undefined);
  });

  await section('N1: ตาราง otp_sends มีดัชนีและเปิด RLS (การลบแถวเก่าทดสอบใน bugfixes.test.js)', async () => {
    const { rows } = await mon.query("SELECT indexname FROM pg_indexes WHERE tablename = 'otp_sends' ORDER BY 1");
    check(
      'otp_sends has indexes for (email, sent_at) and (sent_at)',
      rows.some(r => /email/.test(r.indexname)) && rows.some(r => /sent/.test(r.indexname)),
      JSON.stringify(rows)
    );
    const rls = await mon.query("SELECT relrowsecurity FROM pg_class WHERE relname = 'otp_sends'");
    check('otp_sends has row level security enabled', rls.rows[0]?.relrowsecurity === true, JSON.stringify(rls.rows));
  });

  // ======================= N3: เบอร์เดียวกัน ตั้งพร้อมกัน =======================
  // จำลองคำขออีกตัวที่ "ตั้งเบอร์ไปแล้วแต่ยังไม่ COMMIT" โดยทำตามกติกาของระบบ (ล็อก 'phone:' + เบอร์) แล้วดูว่าคำขอจริงรอและจบสวย ๆ
  const lockPhoneStep = phone => ['SELECT pg_advisory_xact_lock(hashtext($1))', ['phone:' + phone]];

  await section('N3: ยืนยันอีเมลของบัญชีที่รอเบอร์เดียวกัน ตอนอีกบัญชีกำลังได้เบอร์ ต้องไม่ 500', async () => {
    await resetSends();
    const P = '0877770001';
    expect('c holds P (unverified)', await reg('n3-c@t.com', { phone: P }), 200);
    expect('a registers with P (waits)', await reg('n3-a@t.com', { phone: P }), 200);
    expect('b registers with P (waits)', await reg('n3-b@t.com', { phone: P }), 200);
    check(
      'a and b are waiting',
      (await rowOf('n3-a@t.com')).pending_phone === P && (await rowOf('n3-b@t.com')).pending_phone === P
    );
    // เบอร์ว่างลงก่อนที่ a กับ b จะยืนยัน (เช่น บัญชี c ถูกระบบล้าง)
    await mon.query("UPDATE users SET phone = NULL WHERE email = 'n3-c@t.com'");
    const codeB = await readOtp('n3-b@t.com');
    const a = await rowOf('n3-a@t.com');
    // a กำลังยืนยันอยู่กลางทาง: ได้เบอร์ P แล้วแต่ยังไม่ COMMIT
    const r = await raceWithTx(
      [
        lockPhoneStep(P),
        ['UPDATE users SET email_verified = 1, phone = $1, pending_phone = NULL WHERE id = $2', [P, a.id]],
        ['DELETE FROM email_otps WHERE user_id = $1', [a.id]]
      ],
      () => verify('n3-b@t.com', codeB)
    );
    check('b request really waited', r.waited);
    check('b verify -> 200 (not 500)', r.result.status === 200, JSON.stringify(r.result));
    const b = await rowOf('n3-b@t.com');
    check(
      'b is verified without the phone',
      b.email_verified === 1 && b.phone === null && b.pending_phone === null,
      JSON.stringify(b)
    );
    check('a keeps the phone', (await rowOf('n3-a@t.com')).phone === P);
    check('b can log in', (await login('n3-b@t.com', 'pass1234')).status === 200);
    const { rows } = await mon.query('SELECT count(*)::int AS n FROM users WHERE phone = $1', [P]);
    check('phone belongs to exactly one account', rows[0].n === 1, String(rows[0].n));
  });

  await section('N3: ยืนยันอีเมลพร้อมกันจริง 2 บัญชีที่รอเบอร์เดียวกัน', async () => {
    const P = '0877770002';
    expect('c holds P', await reg('n3-c2@t.com', { phone: P }), 200);
    expect('a registers with P', await reg('n3-a2@t.com', { phone: P }), 200);
    expect('b registers with P', await reg('n3-b2@t.com', { phone: P }), 200);
    await mon.query("UPDATE users SET phone = NULL WHERE email = 'n3-c2@t.com'");
    const [codeA, codeB] = [await readOtp('n3-a2@t.com'), await readOtp('n3-b2@t.com')];
    const [ra, rb] = await Promise.all([verify('n3-a2@t.com', codeA), verify('n3-b2@t.com', codeB)]);
    check('both verify requests succeed (no 500)', ra.status === 200 && rb.status === 200, JSON.stringify([ra, rb]));
    const a = await rowOf('n3-a2@t.com');
    const b = await rowOf('n3-b2@t.com');
    check('both verified', a.email_verified === 1 && b.email_verified === 1);
    check(
      'exactly one of them holds the phone',
      [a.phone, b.phone].filter(p => p === P).length === 1,
      JSON.stringify([a.phone, b.phone])
    );
    check('nobody keeps a pending phone', a.pending_phone === null && b.pending_phone === null);
  });

  await section(
    'N3: /register และ POST /admin/users รอคนที่กำลังตั้งเบอร์เดียวกัน แล้วตอบตามกฎเดิม ไม่ 500',
    async () => {
      await resetSends();
      const simUser = (email, phone, verified) => [
        "INSERT INTO users (name, email, phone, password, role, status, email_verified) VALUES ('ผู้ใช้ จำลอง', $1, $2, 'x', 'student', 'active', $3)",
        [email, phone, verified]
      ];

      // เจ้าของเบอร์ที่ยืนยันแล้ว (ยังไม่ COMMIT) -> /register ต้องได้ 400 "เบอร์โทรนี้ถูกใช้ไปแล้ว"
      const P1 = '0877770003';
      const a = await raceWithTx([lockPhoneStep(P1), simUser('n3-sim1@t.com', P1, 1)], () =>
        reg('n3-late1@t.com', { phone: P1 })
      );
      check('register request really waited', a.waited);
      check(
        'register: phone of a just-verified account -> 400 (not 500)',
        a.result.status === 400 && /เบอร์โทรนี้ถูกใช้ไปแล้ว/.test(a.result.data?.error || ''),
        JSON.stringify(a.result)
      );
      check('register: nothing created for the refused request', (await rowOf('n3-late1@t.com')) === undefined);

      // เจ้าของเบอร์ที่ยังไม่ยืนยัน -> /register ต้องได้ 200 แบบรอเบอร์ (pending_phone)
      const P2 = '0877770004';
      const b = await raceWithTx([lockPhoneStep(P2), simUser('n3-sim2@t.com', P2, 0)], () =>
        reg('n3-late2@t.com', { phone: P2 })
      );
      check('register (unverified holder): waited', b.waited);
      check('register (unverified holder) -> 200', b.result.status === 200, JSON.stringify(b.result));
      const late2 = await rowOf('n3-late2@t.com');
      check(
        'register (unverified holder): waits with pending_phone',
        late2.phone === null && late2.pending_phone === P2,
        JSON.stringify(late2)
      );

      // admin สร้างบัญชี ตอนมีบัญชียืนยันแล้วกำลังได้เบอร์เดียวกัน -> 400
      const P3 = '0877770005';
      const c = await raceWithTx([lockPhoneStep(P3), simUser('n3-sim3@t.com', P3, 1)], () =>
        call(
          'POST',
          '/admin/users',
          { name: 'สร้างโดย แอดมิน', email: 'n3-adm1@t.com', password: 'pass1234', role: 'student', phone: P3 },
          { token: adminToken }
        )
      );
      check('admin create request really waited', c.waited);
      check(
        'admin create: phone of a just-verified account -> 400 (not 500)',
        c.result.status === 400 && /เบอร์โทรนี้ถูกใช้ไปแล้ว/.test(c.result.data?.error || ''),
        JSON.stringify(c.result)
      );
      check('admin create: nothing created for the refused request', (await rowOf('n3-adm1@t.com')) === undefined);

      // admin สร้างบัญชี ตอนมีบัญชีไม่ยืนยันกำลังถือเบอร์ -> 200 และได้เบอร์ (ปล่อยจากบัญชีไม่ยืนยันเหมือนเดิม)
      const P4 = '0877770006';
      const d = await raceWithTx([lockPhoneStep(P4), simUser('n3-sim4@t.com', P4, 0)], () =>
        call(
          'POST',
          '/admin/users',
          { name: 'สร้างโดย แอดมิน', email: 'n3-adm2@t.com', password: 'pass1234', role: 'student', phone: P4 },
          { token: adminToken }
        )
      );
      check('admin create (unverified holder): waited', d.waited);
      check('admin create (unverified holder) -> 200', d.result.status === 200, JSON.stringify(d.result));
      check(
        'admin create (unverified holder): new account got the phone, old one released',
        (await rowOf('n3-adm2@t.com')).phone === P4 && (await rowOf('n3-sim4@t.com')).phone === null
      );
    }
  );

  // ======================= N4: log ของ error 500 ไม่มีข้อมูลส่วนตัว =======================
  await section('N4: log ของ error 500 ไม่มี detail/parameters/query string (unit: แอปจำลอง)', async () => {
    const { errorHandler } = require('../src/middleware/error-handler');
    const app = express();
    app.get('/boom', () => {
      // หน้าตาเหมือน error ของ pg เมื่อเบอร์ซ้ำ: detail กับ parameters มีข้อมูลส่วนตัว
      throw Object.assign(new Error('duplicate key value violates unique constraint "users_phone_key"'), {
        code: '23505',
        constraint: 'users_phone_key',
        detail: 'Key (phone)=(0812345678) already exists.',
        parameters: ['0812345678', 'victim@example.com'],
        where: 'SQL statement "UPDATE users SET phone = 0812345678"'
      });
    });
    app.get('/bad', (req, res, next) =>
      next(Object.assign(new Error('bad input victim@example.com'), { status: 400 }))
    );
    app.use(errorHandler);
    const server = await new Promise(resolve => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const original = console.error;
    const lines = [];
    console.error = (...args) =>
      lines.push(args.map(a => (typeof a === 'string' ? a : require('util').inspect(a))).join(' '));
    let res;
    let bad;
    try {
      const base = `http://127.0.0.1:${server.address().port}`;
      res = await fetch(`${base}/boom?email=victim@example.com&phone=0812345678`);
      bad = await fetch(`${base}/bad?email=victim@example.com`);
    } finally {
      console.error = original;
      server.closeAllConnections?.();
      server.close();
    }
    const log = lines.join('\n');
    check(
      'response is a generic Thai 500',
      res.status === 500 && /เกิดข้อผิดพลาดภายในระบบ/.test((await res.json()).error)
    );
    check('4xx error is not logged', bad.status === 400 && !log.includes('bad input'));
    check('log names the method + path', log.includes('GET /boom'), log);
    check(
      'log has code, constraint and message',
      log.includes('23505') && log.includes('users_phone_key') && log.includes('duplicate key value'),
      log
    );
    check('log has the stack trace', /\n\s+at /.test(log), log);
    for (const secret of [
      '0812345678',
      'victim@example.com',
      'Key (phone)',
      'already exists',
      'email=',
      'phone=',
      'parameters',
      'UPDATE users'
    ]) {
      check(`log does not contain "${secret}"`, !log.includes(secret), log);
    }
  });

  await section('N4: อีเมลที่โผล่ในข้อความ error ถูกปิดบัง (maskEmailsIn + errorLogLine)', async () => {
    const { maskEmailsIn, errorLogLine } = require('../src/utils/privacy');
    check(
      'SMTP-style message: address masked, rest kept',
      maskEmailsIn('550 5.1.1 <victim@example.com>: Recipient address rejected') ===
        '550 5.1.1 <v***@example.com>: Recipient address rejected',
      maskEmailsIn('550 5.1.1 <victim@example.com>: Recipient address rejected')
    );
    check(
      'several addresses + subdomain',
      maskEmailsIn('a.b+c@mail.xxx.ac.th, other@x.org') === 'a***@mail.xxx.ac.th, o***@x.org',
      maskEmailsIn('a.b+c@mail.xxx.ac.th, other@x.org')
    );
    check(
      'text without an address and package paths are untouched',
      maskEmailsIn('connect ECONNREFUSED 127.0.0.1:5432') === 'connect ECONNREFUSED 127.0.0.1:5432' &&
        maskEmailsIn('at /app/node_modules/@scope/pkg/index.js:10:5') ===
          'at /app/node_modules/@scope/pkg/index.js:10:5'
    );
    check('null / undefined -> empty text', maskEmailsIn(undefined) === '' && maskEmailsIn(null) === '');
    const line = errorLogLine('POST', '/register', new Error('mail to victim@example.com failed'));
    check(
      'errorLogLine masks an address inside the message',
      line.includes('v***@example.com') && !line.includes('victim@example.com') && line.startsWith('[POST /register]'),
      line
    );
    check('errorLogLine copes with a thrown string', errorLogLine('GET', '/x', 'boom').includes('boom'));
  });

  await section('N4: log ของ server ทดสอบไม่มี detail ของฐานข้อมูล', async () => {
    const fs = require('fs');
    const log = fs.readFileSync(process.env.TEST_SERVER_LOG, 'utf8');
    check('no pg "Key (...)=(...)" detail in the server log', !/Key \(\w+\)=\(/.test(log));
    check('no "already exists" detail in the server log', !log.includes('already exists'));
  });

  await sql.end();
  await mon.end();
  done();
})();
