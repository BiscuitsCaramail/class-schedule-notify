// ทดสอบการแก้ L1 / L2 จากผลตรวจซ้ำของ security-agent หลังรอบแก้ S4 (15 ต.ค. 2569)
// L1: POST /admin/users ปฏิเสธคำขอกลางทางแล้วต้อง ROLLBACK (เดิม return { error } ทำให้ COMMIT การปล่อยเบอร์ไปแล้ว)
//     และตอบข้อความให้ถูกเรื่องเมื่อผู้ถือเบอร์/เจ้าของใบสมัครเพิ่งยืนยันอีเมลพอดี (เดิม 409 ผิดเรื่อง หรือ 500)
// L2: ตัวล้างบัญชีที่ไม่ยืนยันอีเมลต้องตรวจซ้ำใต้ล็อกก่อนลบ ไม่ลบบัญชีที่เพิ่งถูกแอดมินสร้างทับ / สมัครทับ / ส่งรหัสใหม่
// - ทุกจังหวะกำหนดเอง: ถือ transaction ไว้ใน Postgres (sql) ให้คำขอของ server ไปรอล็อก แล้วค่อย COMMIT (ไม่พึ่งเวลา)
// - L2 เรียก runCleanup() ในโปรเซสนี้ (ต่อฐานข้อมูลเดียวกับ server ทดสอบ) · ทำก่อน L1 เพราะ server ทดสอบรันตัวล้างของตัวเองที่ ~10 วิหลังเปิด
const { Client } = require('pg');
const { check, expect, done } = require('./helpers').suite();
const { BASE_URL, sleep } = require('./helpers');

let ipSeq = 0;
const nextIp = () => `10.40.${Math.floor(ipSeq / 250)}.${(ipSeq++ % 250) + 1}`;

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
  const mon = new Client({ connectionString: process.env.DATABASE_URL }); // อ่านผล + แอบดูว่ามีคำขอไปรอล็อกหรือยัง
  await sql.connect();
  await mon.connect();
  const rowOf = async email => (await mon.query('SELECT * FROM users WHERE email = $1', [email])).rows[0];
  const count = async (text, ...params) => (await mon.query(text, params)).rows[0].n;
  const DAY = 24 * 60 * 60 * 1000;

  // รอจนมีคำขออย่างน้อย n คำขอไปรอล็อก (รอล็อกแถว / รอ unique ของ INSERT / รอ advisory lock)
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

  // รันคำสั่งชุดหนึ่งใน transaction ที่เราถือไว้ (steps = [[sql, params], ...]) -> ยิงคำขอ -> รอให้ไปติดล็อก -> COMMIT -> คืนผลคำขอ
  // = จำลองคำขออีกตัวที่ทำงานค้างอยู่กลางทาง ณ จังหวะที่เรากำหนด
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

  const adminToken = (await login('admin@t.com', 'admin123')).data.token;
  const adminCreate = (email, extra = {}) =>
    call(
      'POST',
      '/admin/users',
      { name: 'วิชัย ตั้งให้', email, password: 'adminset1', role: 'student', ...extra },
      { token: adminToken }
    );

  // ======================= L2: ตัวล้างบัญชีไม่ยืนยันอีเมล =======================
  const db = require('../src/db');
  await db.ready;
  const { runCleanup } = require('../src/services/cleanup');

  // บัญชีที่สมัครค้างไว้ 10 วัน (รหัสล่าสุดส่งไปเมื่อ 10 วันก่อน = เข้าข่ายถูกล้าง) + แจ้งเตือน 1 รายการ
  async function seedStale(email) {
    const id = (
      await mon.query(
        "INSERT INTO users (name, email, password, role, status, email_verified) VALUES ('บัญชี ค้างเก่า', $1, 'x', 'student', 'active', 0) RETURNING id",
        [email]
      )
    ).rows[0].id;
    await mon.query(
      "INSERT INTO email_otps (user_id, code_hash, expires_at, attempts, sent_at) VALUES ($1, 'x', $2, 0, $2)",
      [id, Date.now() - 10 * DAY]
    );
    await mon.query('INSERT INTO notifications (student_id, message) VALUES ($1, $2)', [id, 'ประกาศถึงบัญชีค้าง']);
    return id;
  }
  const exists = async id => (await count('SELECT count(*)::int AS n FROM users WHERE id = $1', id)) === 1;

  await section('L2: ตัวควบคุม — บัญชีค้างจริงที่ไม่มีใครแตะ ถูกลบพร้อมข้อมูลที่ผูกอยู่', async () => {
    const id = await seedStale('l2-ctrl@t.com');
    await mon.query('INSERT INTO user_sessions (id, user_id, created_at, expires_at) VALUES ($1, $2, 1, 99999999999)', [
      'l2-ctrl-sess',
      id
    ]);
    const removed = await runCleanup();
    check('stale account removed (count 1)', removed.unverifiedAccounts === 1, JSON.stringify(removed));
    check('account row gone', !(await exists(id)));
    check(
      'its otp / notification / session gone too',
      (await count('SELECT count(*)::int AS n FROM email_otps WHERE user_id = $1', id)) === 0 &&
        (await count('SELECT count(*)::int AS n FROM notifications WHERE student_id = $1', id)) === 0 &&
        (await count("SELECT count(*)::int AS n FROM user_sessions WHERE id = 'l2-ctrl-sess'")) === 0
    );
  });

  await section(
    'L2: แอดมินสร้างบัญชีทับใบสมัครค้างระหว่างที่ตัวล้างกำลังจะลบ -> ตัวล้างต้องไม่ลบบัญชีนั้น',
    async () => {
      const control = await seedStale('l2-a-ctrl@t.com'); // id น้อยกว่า: ตัวล้างล็อกได้ก่อนแล้วไปรอที่แถวของ r
      const r = await seedStale('l2-a-replaced@t.com');
      // เหมือนที่ POST /admin/users ทำกับใบสมัครค้าง (ยังไม่ COMMIT): ตั้ง verified + ลบรหัส OTP ของผู้สมัคร
      const run = await raceWithTx(
        [
          ["UPDATE users SET name = 'วิชัย ตั้งให้', email_verified = 1 WHERE id = $1", [r]],
          ['DELETE FROM email_otps WHERE user_id = $1', [r]]
        ],
        () => runCleanup()
      );
      check('cleanup really waited on the row lock', run.waited);
      check('replaced account still exists', await exists(r));
      const after = await mon.query('SELECT name, email_verified FROM users WHERE id = $1', [r]);
      check(
        'it is the verified account the admin made (not wiped)',
        after.rows[0]?.email_verified === 1 && after.rows[0]?.name === 'วิชัย ตั้งให้',
        JSON.stringify(after.rows)
      );
      check('genuinely stale account still removed', !(await exists(control)));
      check('removed exactly 1', run.result.unverifiedAccounts === 1, JSON.stringify(run.result));
    }
  );

  await section('L2: สมัครทับ (/register) ระหว่างที่ตัวล้างกำลังจะลบ -> ตัวล้างต้องเห็นรหัสใหม่และไม่ลบ', async () => {
    const control = await seedStale('l2-b-ctrl@t.com');
    const r = await seedStale('l2-b-reregistered@t.com');
    // เหมือน /register สมัครทับ + issueOtp บันทึกรหัสใหม่ (sent_at ใหม่) แล้ว COMMIT
    const run = await raceWithTx(
      [
        ["UPDATE users SET name = 'ผู้สมัคร ใหม่ล่าสุด', password = 'newhash' WHERE id = $1", [r]],
        ['UPDATE email_otps SET sent_at = $2, expires_at = $3 WHERE user_id = $1', [r, Date.now(), Date.now() + 600000]]
      ],
      () => runCleanup()
    );
    check('cleanup really waited on the row lock', run.waited);
    check('re-registered account still exists', await exists(r));
    check(
      'its fresh otp row and notification are intact',
      (await count('SELECT count(*)::int AS n FROM email_otps WHERE user_id = $1', r)) === 1 &&
        (await count('SELECT count(*)::int AS n FROM notifications WHERE student_id = $1', r)) === 1
    );
    check('genuinely stale account still removed', !(await exists(control)));
    check('removed exactly 1', run.result.unverifiedAccounts === 1, JSON.stringify(run.result));
  });

  await section('L2: กำลังบันทึกรหัสใหม่ (issueOtp แก้แถว OTP โดยไม่แตะแถวผู้ใช้) -> ตัวล้างต้องไม่ลบ', async () => {
    const control = await seedStale('l2-c-ctrl@t.com');
    const r = await seedStale('l2-c-resend@t.com');
    const run = await raceWithTx(
      [
        ['UPDATE email_otps SET sent_at = $2, expires_at = $3 WHERE user_id = $1', [r, Date.now(), Date.now() + 600000]]
      ],
      () => runCleanup()
    );
    check('cleanup really waited on the otp row lock', run.waited);
    check('account that just got a new code still exists', await exists(r));
    check(
      'its otp row is the new one (not deleted)',
      (await count(
        'SELECT count(*)::int AS n FROM email_otps WHERE user_id = $1 AND sent_at > $2',
        r,
        Date.now() - DAY
      )) === 1
    );
    check('genuinely stale account still removed', !(await exists(control)));
    check('removed exactly 1', run.result.unverifiedAccounts === 1, JSON.stringify(run.result));
  });

  await section('L2: บัญชีเพิ่งยืนยันอีเมลระหว่างทาง (ผู้สมัครกด verify) -> ตัวล้างต้องไม่ลบ', async () => {
    const r = await seedStale('l2-d-verified@t.com');
    // เหมือน /register/verify ตอน COMMIT: email_verified = 1 + ลบแถว OTP
    const run = await raceWithTx(
      [
        ['UPDATE users SET email_verified = 1 WHERE id = $1', [r]],
        ['DELETE FROM email_otps WHERE user_id = $1', [r]]
      ],
      () => runCleanup()
    );
    check('cleanup really waited', run.waited);
    check('verified account still exists', await exists(r));
    check('nothing removed', run.result.unverifiedAccounts === 0, JSON.stringify(run.result));
  });

  await section(
    'L2 (ช่องที่เหลือ): บัญชีถูกลบก่อน issueOtp บันทึกรหัส -> ต้อง error ชัดเจน ไม่ใช่สำเร็จเงียบ ๆ',
    async () => {
      // /register สมัครทับบัญชีที่ค้างเกิน 7 วันแล้ว COMMIT แต่ issueOtp ยังไม่บันทึกรหัสใหม่ ตรงกับที่ตัวล้างรายวันกำลังลบ
      // ผลที่ยอมรับ: ผู้สมัครเห็น error แล้วสมัครใหม่ได้ · ที่ห้ามเกิดคือ "ได้อีเมลรหัสยืนยันแต่ไม่มีบัญชีรองรับ" (แถว OTP กำพร้า)
      const id = await seedStale('l2-e-gone@t.com');
      const removed = await runCleanup();
      check('stale account removed', removed.unverifiedAccounts === 1, JSON.stringify(removed));
      const { issueOtp } = require('../src/services/otp');
      let failure = null;
      try {
        await issueOtp({ id, name: 'บัญชี ค้างเก่า', email: 'l2-e-gone@t.com' });
      } catch (err) {
        failure = err;
      }
      check('issueOtp rejects with a foreign key violation', failure?.code === '23503', String(failure));
      check(
        'no orphan otp row left',
        (await count('SELECT count(*)::int AS n FROM email_otps WHERE user_id = $1', id)) === 0
      );
    }
  );

  // ======================= purgeOtpSends: ล็อกเดียวกับตอนจองโควตา =======================
  await section('purgeOtpSends ต่อคิวที่ล็อก otp-send เหมือนตอนจองโควตา', async () => {
    const { purgeOtpSends } = require('../src/services/otp');
    await mon.query('TRUNCATE otp_sends');
    await mon.query("INSERT INTO otp_sends (email, sent_at) VALUES ('purge-lock@x.com', $1)", [Date.now() - 3 * DAY]);
    const r = await raceWithTx([["SELECT pg_advisory_xact_lock(hashtext('otp-send'))", []]], () => purgeOtpSends());
    check('purge waited for the otp-send lock', r.waited);
    check('purge removed the old row after the lock was released', r.result === 1, String(r.result));
    check('row gone', (await count("SELECT count(*)::int AS n FROM otp_sends WHERE email = 'purge-lock@x.com'")) === 0);
  });

  // ======================= L1: POST /admin/users ต้อง ROLLBACK เมื่อปฏิเสธกลางทาง =======================
  await section(
    'L1-A: INSERT ชนกับคำขอสมัครที่กำลัง INSERT อีเมลเดียวกัน -> 409 และเบอร์ของบัญชีเดิมต้องไม่หาย',
    async () => {
      const P = '0866660001';
      expect('x registers with P (unverified)', await reg('l1a-x@t.com', { phone: P }), 200);
      // เหมือน /register ของอีเมล E ที่ INSERT แล้วยังไม่ COMMIT (แอดมินเช็คแล้วไม่เห็นแถวนี้)
      const r = await raceWithTx(
        [
          [
            "INSERT INTO users (name, email, password, role, status, email_verified) VALUES ('ผู้สมัคร พร้อมกัน', 'l1a-new@t.com', 'x', 'student', 'active', 0)",
            []
          ]
        ],
        () => adminCreate('l1a-new@t.com', { phone: P })
      );
      check('admin request really waited', r.waited);
      check(
        'admin create -> 409 (wait a moment and retry)',
        r.result.status === 409 && /กรุณารอสักครู่แล้วลองใหม่/.test(r.result.data?.error || ''),
        JSON.stringify(r.result)
      );
      check('x still holds P (release rolled back)', (await rowOf('l1a-x@t.com')).phone === P);
      const winner = await rowOf('l1a-new@t.com');
      check('the signup that won is untouched (not overwritten by admin)', winner?.name === 'ผู้สมัคร พร้อมกัน');
      check('winner did not get the phone', winner?.phone === null);
    }
  );

  await section(
    'L1-A2: อีเมลเดียวกันเพิ่งถูกสร้างและยืนยันแล้วพอดี -> 400 อีเมลถูกใช้ไปแล้ว และเบอร์ไม่หาย',
    async () => {
      const P = '0866660002';
      expect('x registers with P', await reg('l1a2-x@t.com', { phone: P }), 200);
      const r = await raceWithTx(
        [
          [
            "INSERT INTO users (name, email, password, role, status, email_verified) VALUES ('บัญชี ยืนยันแล้ว', 'l1a2-new@t.com', 'x', 'student', 'active', 1)",
            []
          ]
        ],
        () => adminCreate('l1a2-new@t.com', { phone: P })
      );
      check('admin request really waited', r.waited);
      check(
        'admin create -> 400 อีเมลนี้ถูกใช้ไปแล้ว',
        r.result.status === 400 && /อีเมลนี้ถูกใช้ไปแล้ว/.test(r.result.data?.error || ''),
        JSON.stringify(r.result)
      );
      check('x still holds P', (await rowOf('l1a2-x@t.com')).phone === P);
    }
  );

  await section(
    'L1-B: ผู้ถือเบอร์ยืนยันอีเมลพอดีระหว่างที่แอดมินสร้างบัญชีใหม่ด้วยเบอร์นั้น -> 400 เบอร์ถูกใช้ไปแล้ว',
    async () => {
      const P = '0866660003';
      expect('x registers with P', await reg('l1b-x@t.com', { phone: P }), 200);
      const x = await rowOf('l1b-x@t.com');
      // เหมือน /register/verify ของ x ที่ UPDATE email_verified = 1 แล้วยังไม่ COMMIT
      const r = await raceWithTx([['UPDATE users SET email_verified = 1 WHERE id = $1', [x.id]]], () =>
        adminCreate('l1b-new@t.com', { phone: P })
      );
      check('admin request really waited', r.waited);
      check(
        'admin create -> 400 เบอร์โทรนี้ถูกใช้ไปแล้ว (not 409 about the email)',
        r.result.status === 400 && /เบอร์โทรนี้ถูกใช้ไปแล้ว/.test(r.result.data?.error || ''),
        JSON.stringify(r.result)
      );
      const after = await rowOf('l1b-x@t.com');
      check('x is verified and keeps P', after.email_verified === 1 && after.phone === P, JSON.stringify(after));
      check('no account created for the refused request', (await rowOf('l1b-new@t.com')) === undefined);
    }
  );

  await section(
    'L1-C: เจ้าของใบสมัครยืนยันอีเมลพอดีระหว่างที่แอดมินสร้างทับ -> 400 และเบอร์ของบัญชีอื่นไม่หาย',
    async () => {
      const P = '0866660004';
      expect('r registers (unverified, no phone)', await reg('l1c-r@t.com', { password: 'victimpw1' }), 200);
      expect('x registers with P', await reg('l1c-x@t.com', { phone: P }), 200);
      const rr = await rowOf('l1c-r@t.com');
      const r = await raceWithTx([['UPDATE users SET email_verified = 1 WHERE id = $1', [rr.id]]], () =>
        adminCreate('l1c-r@t.com', { phone: P })
      );
      check('admin request really waited', r.waited);
      check(
        'admin create -> 400 อีเมลนี้ถูกใช้ไปแล้ว',
        r.result.status === 400 && /อีเมลนี้ถูกใช้ไปแล้ว/.test(r.result.data?.error || ''),
        JSON.stringify(r.result)
      );
      check('x still holds P (release rolled back)', (await rowOf('l1c-x@t.com')).phone === P);
      const after = await rowOf('l1c-r@t.com');
      check(
        'r is the owner’s verified account, not overwritten',
        after.email_verified === 1 && after.name === 'สมชาย ใจดี' && after.phone === null,
        JSON.stringify(after)
      );
      check('owner password still works', (await login('l1c-r@t.com', 'victimpw1')).status === 200);
      check('admin-set password does not work', (await login('l1c-r@t.com', 'adminset1')).status === 401);
    }
  );

  await section(
    'L1-C2: ทางสร้างทับ + ผู้ถือเบอร์ยืนยันพอดี -> 400 เบอร์ถูกใช้ไปแล้ว (ไม่ใช่ 500) และใบสมัครไม่ถูกแตะ',
    async () => {
      const P = '0866660005';
      expect('r registers', await reg('l1c2-r@t.com', { password: 'victimpw2' }), 200);
      expect('x registers with P', await reg('l1c2-x@t.com', { phone: P }), 200);
      const x = await rowOf('l1c2-x@t.com');
      const r = await raceWithTx([['UPDATE users SET email_verified = 1 WHERE id = $1', [x.id]]], () =>
        adminCreate('l1c2-r@t.com', { phone: P })
      );
      check('admin request really waited', r.waited);
      check('no 500', r.result.status !== 500, JSON.stringify(r.result));
      check(
        'admin create -> 400 เบอร์โทรนี้ถูกใช้ไปแล้ว',
        r.result.status === 400 && /เบอร์โทรนี้ถูกใช้ไปแล้ว/.test(r.result.data?.error || ''),
        JSON.stringify(r.result)
      );
      const after = await rowOf('l1c2-r@t.com');
      check(
        'pending signup untouched (still unverified, same name, no phone)',
        after.email_verified === 0 && after.name === 'สมชาย ใจดี' && after.phone === null,
        JSON.stringify(after)
      );
      check('x keeps P', (await rowOf('l1c2-x@t.com')).phone === P);
    }
  );

  await section('L1: ไม่มี race — ปล่อยเบอร์จากบัญชีค้าง + แทนที่ใบสมัครค้าง ยังทำงานครบเหมือนเดิม', async () => {
    const P = '0866660006';
    expect('r registers', await reg('l1d-r@t.com', { password: 'victimpw3' }), 200);
    expect('x registers with P', await reg('l1d-x@t.com', { phone: P }), 200);
    const rr = await rowOf('l1d-r@t.com');
    await mon.query('INSERT INTO user_sessions (id, user_id, created_at, expires_at) VALUES ($1, $2, 1, 99999999999)', [
      'l1d-stale-sess',
      rr.id
    ]);
    const res = await adminCreate('l1d-r@t.com', { phone: P });
    check(
      'replace pending signup + take the phone -> 200 replacedPending',
      res.status === 200 && res.data?.replacedPending === true,
      JSON.stringify(res)
    );
    const after = await rowOf('l1d-r@t.com');
    check(
      'same row, verified, active, got the phone',
      after.id === rr.id && after.email_verified === 1 && after.status === 'active' && after.phone === P
    );
    check('x released the phone', (await rowOf('l1d-x@t.com')).phone === null);
    check(
      'applicant otp + stale session removed',
      (await count('SELECT count(*)::int AS n FROM email_otps WHERE user_id = $1', rr.id)) === 0 &&
        (await count("SELECT count(*)::int AS n FROM user_sessions WHERE id = 'l1d-stale-sess'")) === 0
    );
    check('admin-set password logs in', (await login('l1d-r@t.com', 'adminset1')).status === 200);

    // อีเมลใหม่ + เบอร์ที่บัญชีค้างถืออยู่ -> ได้เบอร์ บัญชีค้างปล่อยเบอร์
    const P2 = '0866660007';
    expect('y registers with P2', await reg('l1d-y@t.com', { phone: P2 }), 200);
    const created = await adminCreate('l1d-new@t.com', { phone: P2 });
    check(
      'new account -> 200',
      created.status === 200 && created.data?.replacedPending === false,
      JSON.stringify(created)
    );
    check(
      'new account holds P2, y released it',
      (await rowOf('l1d-new@t.com')).phone === P2 && (await rowOf('l1d-y@t.com')).phone === null
    );

    // เบอร์ของบัญชีที่ยืนยันแล้ว -> 400 และไม่แตะใคร
    const dup = await adminCreate('l1d-dup@t.com', { phone: P2 });
    check(
      'verified holder -> 400 เบอร์โทรนี้ถูกใช้ไปแล้ว',
      dup.status === 400 && /เบอร์โทรนี้ถูกใช้ไปแล้ว/.test(dup.data?.error || ''),
      JSON.stringify(dup)
    );
    check('no account created', (await rowOf('l1d-dup@t.com')) === undefined);
  });

  await sql.end();
  await mon.end();
  await db.end();
  done();
})();
