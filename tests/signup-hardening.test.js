// ทดสอบการแก้ 4 ข้อจากผลตรวจของ security-agent หลังงาน N1–N4 (14 ต.ค. 2569)
// 1) alias ของอีเมล (+tag / จุดของ gmail) ต้องถูกนับโควตาส่งรหัสยืนยันรวมกับอีเมลหลัก
// 2) แอดมินสร้างบัญชีทับบัญชีที่สมัครค้างไว้ได้ โดยรหัส OTP/รหัสผ่านของผู้สมัครค้างใช้ไม่ได้
// 3) สมัครด้วยอีเมลใหม่เดียวกันพร้อมกันต้องไม่ได้ 500
// 4) otp_sends ที่เก่ากว่า 1 วันถูกลบทุกครั้งที่จองโควตา
// - ใช้ X-Forwarded-For ปลอม IP ต่อคำขอ เพื่อไม่ชนตัวจำกัด 5 ครั้ง/ชม./IP ของ /register
const { Client } = require('pg');
const { check, expect, done } = require('./helpers').suite();
const { BASE_URL, readOtp, sleep } = require('./helpers');

let ipSeq = 0;
const nextIp = () => `10.30.${Math.floor(ipSeq / 250)}.${(ipSeq++ % 250) + 1}`;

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
const verify = (email, code, password) => call('POST', '/register/verify', { email, code, password });

async function section(title, fn) {
  console.log(`--- ${title} ---`);
  try {
    await fn();
  } catch (err) {
    check(`${title}: finished without crashing`, false, err.stack || String(err));
  }
}

(async () => {
  const mon = new Client({ connectionString: process.env.DATABASE_URL });
  await mon.connect();
  const DAY = 24 * 60 * 60 * 1000;
  const rowOf = async email => (await mon.query('SELECT * FROM users WHERE email = $1', [email])).rows[0];
  const sendsOf = async key =>
    (await mon.query('SELECT count(*)::int AS n FROM otp_sends WHERE email = $1', [key])).rows[0].n;
  const seedSend = (key, ago) =>
    mon.query('INSERT INTO otp_sends (email, sent_at) VALUES ($1, $2)', [key, Date.now() - ago]);
  const adminToken = (await login('admin@t.com', 'admin123')).data.token;
  const adminCreate = (email, extra = {}) =>
    call(
      'POST',
      '/admin/users',
      { name: 'วิชัย ตั้งให้', email, password: 'adminset1', role: 'student', ...extra },
      { token: adminToken }
    );

  // ======================= ข้อ 1: key นับโควตา =======================
  await section('1: emailQuotaKey (unit)', async () => {
    const { emailQuotaKey, normEmail } = require('../src/middleware/validate');
    const key = emailQuotaKey;
    check('plain email unchanged', key('victim@gmail.com') === 'victim@gmail.com');
    check('upper case folded', key('VICTIM@Gmail.com') === 'victim@gmail.com');
    check('gmail dots removed', key('v.i.c.t.i.m@gmail.com') === 'victim@gmail.com');
    check('gmail +tag removed', key('victim+x1@gmail.com') === 'victim@gmail.com');
    check('gmail dots + tag together', key('v.ictim+a.b@gmail.com') === 'victim@gmail.com');
    check('googlemail merged into gmail', key('VICTIM@googlemail.com') === 'victim@gmail.com');
    check('googlemail dots removed too', key('v.ictim@googlemail.com') === 'victim@gmail.com');
    check('+tag removed on other domains', key('work+news@school.ac.th') === 'work@school.ac.th');
    check('dots kept on other domains', key('a.b@example.com') === 'a.b@example.com');
    check('dotted and undotted differ on other domains', key('a.b@example.com') !== key('ab@example.com'));
    check('empty local part after tag -> original email', key('+abc@x.com') === '+abc@x.com');
    check('only dots in gmail local -> original email', key('...@gmail.com') === '...@gmail.com');
    check('no @ -> normalized as is', key(' ABC ') === 'abc');
    check(
      'normEmail itself is unchanged (stored email keeps dots/tag)',
      normEmail('V.i+x@Gmail.com') === 'v.i+x@gmail.com'
    );
  });

  await section('1: alias ถูกนับรวมกับอีเมลหลัก (ผ่าน API)', async () => {
    await mon.query('TRUNCATE otp_sends');
    // ผู้เคราะห์ร้ายส่งครบ 3 ฉบับแล้ว
    for (let i = 0; i < 3; i++) await seedSend('victim@gmail.com', 1000 + i);
    for (const alias of ['victim@gmail.com', 'v.ictim@gmail.com', 'victim+x1@gmail.com', 'VICTIM@googlemail.com']) {
      const r = await reg(alias);
      check(`${alias} -> 429 RATE_LIMITED`, r.status === 429 && r.data?.code === 'RATE_LIMITED', JSON.stringify(r));
      check(`${alias}: 429 created no account`, !(await rowOf(alias.toLowerCase())));
    }
    check('nothing more counted', (await sendsOf('victim@gmail.com')) === 3);

    // โดเมนอื่น: +tag รวม
    for (let i = 0; i < 3; i++) await seedSend('work@school.ac.th', 1000 + i);
    const tag = await reg('work+a@school.ac.th');
    check('+tag on another domain -> 429', tag.status === 429, JSON.stringify(tag));
    // โดเมนอื่น: จุดไม่รวม
    for (let i = 0; i < 3; i++) await seedSend('ab@example.com', 1000 + i);
    expect('dotted address on another domain is NOT merged', await reg('a.b@example.com'), 200);
    check('counted under its own key', (await sendsOf('a.b@example.com')) === 1);

    // อีเมลจริงที่เก็บในบัญชีต้องไม่ถูกเปลี่ยน — มีแค่ key ในตารางโควตา
    expect('alias that is under the cap registers', await reg('Dot.Ted+x@Gmail.com'), 200);
    check('stored email keeps dots and tag', !!(await rowOf('dot.ted+x@gmail.com')));
    check('quota key stored in otp_sends', (await sendsOf('dotted@gmail.com')) === 1);

    // resend ใช้ key เดียวกัน
    await mon.query('TRUNCATE otp_sends');
    expect('register resend-victim', await reg('rs.victim+t@gmail.com'), 200);
    await mon.query(
      'UPDATE email_otps SET sent_at = sent_at - 61000 WHERE user_id = (SELECT id FROM users WHERE email = $1)',
      ['rs.victim+t@gmail.com']
    );
    await seedSend('rsvictim@gmail.com', 1000);
    await seedSend('rsvictim@gmail.com', 2000);
    const rs = await call('POST', '/register/resend', { email: 'rs.victim+t@gmail.com' });
    check(
      'resend counts the alias together -> 429',
      rs.status === 429 && rs.data?.code === 'RATE_LIMITED',
      JSON.stringify(rs)
    );
  });

  // ======================= ข้อ 2: แอดมินสร้างบัญชีทับใบสมัครค้าง =======================
  await section('2: แอดมินสร้างบัญชีแทนที่ใบสมัครที่ค้างอยู่', async () => {
    await mon.query('TRUNCATE otp_sends');
    const email = 'pending-replace@t.com';
    expect('applicant registers (unverified)', await reg(email, { password: 'victimpw1', phone: '0811111111' }), 200);
    const code = await readOtp(email);
    const before = await rowOf(email);

    const r = await adminCreate(email, { phone: '0811111111' });
    check('admin create over unverified signup -> 200', r.status === 200, JSON.stringify(r));
    check(
      'response says it replaced the pending signup',
      r.data?.replacedPending === true && /แทนที่ใบสมัคร/.test(r.data?.message || ''),
      JSON.stringify(r.data)
    );
    const after = await rowOf(email);
    check(
      'same row reused, now verified + active',
      after.id === before.id && after.email_verified === 1 && after.status === 'active'
    );
    check(
      'name / phone set by admin, pending_phone cleared',
      after.name === 'วิชัย ตั้งให้' && after.phone === '0811111111' && after.pending_phone === null
    );
    check(
      "applicant's OTP row deleted",
      (await mon.query('SELECT count(*)::int n FROM email_otps WHERE user_id = $1', [after.id])).rows[0].n === 0
    );
    const v = await verify(email, code, 'victimpw1');
    check('old OTP + applicant password cannot verify (400)', v.status === 400, JSON.stringify(v));
    check('admin-set password logs in', (await login(email, 'adminset1')).status === 200);
    check("applicant's password cannot log in", (await login(email, 'victimpw1')).status === 401);
    const over = await reg(email, { name: 'ผู้ร้าย แอบอ้าง', password: 'attackerpw1' });
    check('register over the admin-created account -> 400', over.status === 400, JSON.stringify(over));
    check('attacker password cannot log in', (await login(email, 'attackerpw1')).status === 401);
    check('admin-set password still works', (await login(email, 'adminset1')).status === 200);
    const again = await adminCreate(email);
    check(
      'verified email still -> 400 "อีเมลนี้ถูกใช้ไปแล้ว"',
      again.status === 400 && /ถูกใช้ไปแล้ว/.test(again.data?.error || ''),
      JSON.stringify(again)
    );
    const audit = (
      await mon.query("SELECT details FROM audit_logs WHERE path = '/admin/users' ORDER BY id DESC LIMIT 1")
    ).rows[0];
    check('audit recorded', !!audit);
  });

  await section('2: ล้าง session เก่าของแถวที่ถูกแทนที่', async () => {
    const email = 'pending-session@t.com';
    expect('applicant registers', await reg(email), 200);
    const id = (await rowOf(email)).id;
    await mon.query('INSERT INTO user_sessions (id, user_id, created_at, expires_at) VALUES ($1, $2, 1, 99999999999)', [
      'stale-sess-for-replace',
      id
    ]);
    expect('admin replaces', await adminCreate(email), 200);
    check(
      'stale session removed',
      (await mon.query("SELECT count(*)::int n FROM user_sessions WHERE id = 'stale-sess-for-replace'")).rows[0].n === 0
    );
  });

  await section('2: แอดมินสร้างพร้อมกับผู้สมัครกด verify — รหัสผ่านผู้สมัครต้องไม่ได้บัญชีที่แอดมินสร้าง', async () => {
    for (const delay of [0, 40, 80, 120, 160]) {
      const email = `pend-race${delay}@t.com`;
      expect(`race ${delay}ms: applicant registers`, await reg(email, { password: 'victimpw1' }), 200);
      const code = await readOtp(email);
      const [ra, rv] = await Promise.all([
        adminCreate(email),
        sleep(delay).then(() => verify(email, code, 'victimpw1'))
      ]);
      const adminLogin = await login(email, 'adminset1');
      const victimLogin = await login(email, 'victimpw1');
      const label = `race ${delay}ms (admin ${ra.status}, verify ${rv.status})`;
      check(`${label}: no 500`, ra.status !== 500 && rv.status !== 500);
      if (ra.status === 200) {
        check(
          `${label}: admin won -> applicant password never works`,
          victimLogin.status !== 200,
          String(victimLogin.status)
        );
        check(`${label}: admin won -> admin password works`, adminLogin.status === 200);
      } else {
        check(
          `${label}: applicant verified first -> admin told email is used`,
          ra.status === 400 && rv.status === 200,
          JSON.stringify([ra, rv])
        );
        check(
          `${label}: applicant verified first -> applicant password works, admin one does not`,
          victimLogin.status === 200 && adminLogin.status !== 200
        );
      }
    }
  });

  // ======================= ข้อ 3: INSERT พร้อมกัน =======================
  await section('3: สมัครอีเมลใหม่เดียวกันพร้อมกัน 5 คำขอ ต้องไม่มี 500', async () => {
    await mon.query('TRUNCATE otp_sends');
    const email = 'same-new@t.com';
    const rs = await Promise.all(Array.from({ length: 5 }, () => reg(email)));
    const statuses = rs.map(r => r.status);
    check('no 500', !statuses.includes(500), JSON.stringify(statuses));
    check('at least one 200', statuses.includes(200), JSON.stringify(statuses));
    check(
      'others are 200 or 409 (Thai message)',
      rs.every(r => r.status === 200 || (r.status === 409 && /กรุณารอสักครู่แล้วลองใหม่/.test(r.data?.error || ''))),
      JSON.stringify(rs)
    );
    check(
      'exactly one account',
      (await mon.query('SELECT count(*)::int n FROM users WHERE email = $1', [email])).rows[0].n === 1
    );
    check('otp_sends has exactly 1 row for it', (await sendsOf(email)) === 1, String(await sendsOf(email)));
  });

  await section('3: แอดมินสร้างอีเมลใหม่เดียวกันพร้อมกัน ต้องไม่มี 500', async () => {
    const email = 'same-admin@t.com';
    const rs = await Promise.all(Array.from({ length: 5 }, () => adminCreate(email)));
    const statuses = rs.map(r => r.status);
    check('no 500', !statuses.includes(500), JSON.stringify(statuses));
    check('exactly one 200', statuses.filter(s => s === 200).length === 1, JSON.stringify(statuses));
    check(
      'the rest are 400/409',
      rs.every(r => [200, 400, 409].includes(r.status))
    );
  });

  // ======================= ข้อ 4: ลบ otp_sends เก่าตอนจองโควตา =======================
  await section('4: reserveOtpSend ลบประวัติเก่ากว่า 1 วัน แต่เก็บที่ยังอยู่ในช่วง', async () => {
    await mon.query('TRUNCATE otp_sends');
    await seedSend('old-a@x.com', DAY + 60000);
    await seedSend('old-b@x.com', 3 * DAY);
    await seedSend('keep-a@x.com', DAY - 60000);
    await seedSend('keep-b@x.com', 1000);
    expect('a send triggers the purge', await reg('purge-trigger@t.com'), 200);
    check('older than 1 day removed', (await sendsOf('old-a@x.com')) === 0 && (await sendsOf('old-b@x.com')) === 0);
    check('within 1 day kept', (await sendsOf('keep-a@x.com')) === 1 && (await sendsOf('keep-b@x.com')) === 1);
    check('own send counted', (await sendsOf('purge-trigger@t.com')) === 1);
  });

  await section('4: เพดาน 200/วันยังทำงานหลังเพิ่มการลบ', async () => {
    await mon.query('TRUNCATE otp_sends');
    await mon.query(
      `INSERT INTO otp_sends (email, sent_at)
       SELECT 'seed' || g || '@x.com', ${Date.now() - 2 * 3600 * 1000} - g * 300000 FROM generate_series(1, 199) g`
    );
    await mon.query("INSERT INTO otp_sends (email, sent_at) VALUES ('ancient@x.com', $1)", [Date.now() - 5 * DAY]);
    expect('#200 allowed (ancient row not counted)', await reg('cap-1@t.com'), 200);
    const over = await reg('cap-2@t.com');
    check('#201 -> 429', over.status === 429 && over.data?.code === 'RATE_LIMITED', JSON.stringify(over));
    check('ancient row purged', (await sendsOf('ancient@x.com')) === 0);
  });

  await section('4: startCleanup ตั้งตัวลบรายชั่วโมงแยกจากรอบรายวัน', async () => {
    const intervals = [];
    const realSetInterval = global.setInterval;
    global.setInterval = (fn, ms) => {
      intervals.push(ms);
      return { unref() {} };
    };
    const realSetTimeout = global.setTimeout;
    global.setTimeout = () => ({ unref() {} });
    try {
      require('../src/services/cleanup').startCleanup();
    } finally {
      global.setInterval = realSetInterval;
      global.setTimeout = realSetTimeout;
    }
    check('has a daily interval', intervals.includes(DAY), JSON.stringify(intervals));
    check('has an hourly interval', intervals.includes(DAY / 24), JSON.stringify(intervals));
  });

  await mon.end();
  await require('../src/db').end(); // startCleanup ข้างบนโหลด db ของ server มาในโปรเซสนี้
  done();
})();
