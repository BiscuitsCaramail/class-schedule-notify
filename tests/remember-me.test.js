// ทดสอบรอบ 4 ของการปรับ UX (16 ต.ค. 2569)
// 1) "จดจำเครื่องนี้" — นักศึกษาเท่านั้น: token/session อายุ 30 วัน ต่ออายุแล้วยังจำ · role อื่นส่งมาก็ไม่มีผล
//    ถูกเปลี่ยนเป็น role อื่น = token จดจำใช้ไม่ได้ทันที (ไม่ให้ token 30 วันได้สิทธิ์อาจารย์)
// 2) หน้าเว็บ: เน็ตหลุดได้ข้อความไทย · 502 ได้ข้อความ "เซิร์ฟเวอร์ยังไม่พร้อม" · สัปดาห์ไม่มีอะไรเปลี่ยนซ่อนกล่อง
//    · แถววันนี้เด่น · ช่องวันที่มีวันที่แบบ พ.ศ. · อีเมลล่าสุดจำไว้กรอกให้
// 3) ผลตรวจความปลอดภัยของฟีเจอร์นี้ (31 ต.ค. 2569): token ต่ออายุแล้วต้องไม่เกินอายุสูงสุดของ session · session ที่
//    expires_at ผ่านไปแล้วใช้ไม่ได้ · ค่า REMEMBER_DAYS / SESSION_MAX_HOURS ถูกจำกัดช่วง · audit log ไม่บันทึก remember
//    ที่ไม่มีผล · อีเมลล่าสุดจำเฉพาะเครื่องที่จดจำ และลบเมื่อออกจากระบบ
const { call, check, expect, done } = require('./helpers').suite();
const { importFrontend } = require('./frontend');
const jwt = require('jsonwebtoken');
const { Client } = require('pg');
const { registerVerified } = require('./helpers');
const SECRET = 'test-secret';
const DAY = 86400;

(async () => {
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  const sessionRow = async sid => (await db.query('SELECT * FROM user_sessions WHERE id = $1', [sid])).rows[0];

  const admin = (await call('POST', '/login', null, { email: 'admin@t.com', password: 'admin123' })).data.token;
  await call('POST', '/admin/users', admin, {
    name: 'อาจารย์จดจำ ทดสอบ',
    email: 't1@t.com',
    password: 'pass1234',
    role: 'teacher'
  });
  const s1 = (
    await registerVerified(call, {
      name: 'นักศึกษาจดจำ ทดสอบ',
      email: 's1@t.com',
      password: 'pass1234',
      role: 'student'
    })
  ).data.userId;
  const login = (email, extra = {}) => call('POST', '/login', null, { email, password: 'pass1234', ...extra });

  console.log('--- นักศึกษาติ๊ก "จดจำเครื่องนี้" ---');
  const r = expect('student login remember:true', await login('s1@t.com', { remember: true }), 200);
  const p = jwt.decode(r.token);
  check('response user.remember = true', r.user.remember === true, JSON.stringify(r.user));
  check('token has remember + lives 30 days', p.remember === true && p.exp - p.iat === 30 * DAY, JSON.stringify(p));
  const row = await sessionRow(p.sid);
  check('session row lasts 30 days', Number(row.expires_at) - Number(row.created_at) === 30 * DAY, JSON.stringify(row));
  expect('remembered token works', await call('GET', '/notifications/me', r.token), 200);

  const plain = expect('student login without remember', await login('s1@t.com'), 200);
  const pp = jwt.decode(plain.token);
  check('no remember -> short token (1h)', !pp.remember && !plain.user.remember && pp.exp - pp.iat === 3600);
  check(
    'no remember -> session row 12h',
    Number((await sessionRow(pp.sid)).expires_at) - Number((await sessionRow(pp.sid)).created_at) === 12 * 3600
  );
  const str = expect('remember as string "true" is ignored', await login('s1@t.com', { remember: 'true' }), 200);
  check('string remember -> not remembered', !jwt.decode(str.token).remember && !str.user.remember);

  console.log('--- role อื่นส่ง remember มาก็ไม่มีผล ---');
  const t = expect('teacher login remember:true', await login('t1@t.com', { remember: true }), 200);
  const tp = jwt.decode(t.token);
  check('teacher not remembered', !t.user.remember && !tp.remember && tp.exp - tp.iat === 3600, JSON.stringify(tp));
  check(
    'teacher session row stays 12h',
    Number((await sessionRow(tp.sid)).expires_at) - Number((await sessionRow(tp.sid)).created_at) === 12 * 3600
  );

  console.log('--- ต่ออายุ ---');
  const now = Math.floor(Date.now() / 1000);
  const forge = (startAgo, extra = {}, sid = p.sid) =>
    jwt.sign({ id: s1, role: 'student', sessionStart: now - startAgo, sid, ...extra }, SECRET, {
      expiresIn: '1h'
    });
  const rf = expect(
    'remembered session 2 days old -> refresh ok',
    await call('POST', '/auth/refresh', forge(2 * DAY, { remember: true })),
    200
  );
  check(
    'refresh keeps remember',
    jwt.decode(rf.token).remember === true && rf.user.remember === true,
    JSON.stringify(rf.user)
  );
  const sm = expect(
    'remembered session 31 days old -> 401',
    await call('POST', '/auth/refresh', forge(31 * DAY, { remember: true })),
    401
  );
  check('SESSION_MAX says 30 days', sm.code === 'SESSION_MAX' && sm.error.includes('30 วัน'), JSON.stringify(sm));
  const nm = expect(
    'not remembered, 13h old -> 401 (unchanged rule)',
    await call('POST', '/auth/refresh', forge(13 * 3600)),
    401
  );
  check(
    'hours message for normal session',
    nm.code === 'SESSION_MAX' && nm.error.includes('ชั่วโมง'),
    JSON.stringify(nm)
  );

  console.log('--- token ที่ต่ออายุแล้วต้องไม่เกินอายุสูงสุดของ session ---');
  const nowSec = () => Math.floor(Date.now() / 1000);
  // เหลือ 5 นาทีก่อนครบ 30 วัน: เดิมได้ token อายุเต็ม 30 วันนับจากตอนนี้ (ไปหมดวันที่ ~60) ต้องถูกตัดที่ครบ 30 วันนับจากล็อกอิน
  const nearRemember = expect(
    'remembered session 5 min before 30-day limit -> refresh ok',
    await call('POST', '/auth/refresh', forge(30 * DAY - 300, { remember: true })),
    200
  );
  const rememberLimit = now - (30 * DAY - 300) + 30 * DAY;
  const rememberExp = jwt.decode(nearRemember.token).exp;
  check(
    'refreshed remembered token ends by sessionStart + 30 days',
    rememberExp <= rememberLimit && rememberExp > nowSec(),
    `exp=${rememberExp} limit=${rememberLimit}`
  );
  // session ปกติ 12 ชม.: เดิมเกินได้ราว 1 ชม. (token อายุ 1 ชม. ที่ต่อตอนใกล้ครบ 12 ชม.)
  const nearNormal = expect(
    'normal session 5 min before 12h limit -> refresh ok',
    await call('POST', '/auth/refresh', forge(12 * 3600 - 300, {}, pp.sid)),
    200
  );
  const normalLimit = now - (12 * 3600 - 300) + 12 * 3600;
  const normalExp = jwt.decode(nearNormal.token).exp;
  check(
    'refreshed normal token ends by sessionStart + 12h',
    normalExp <= normalLimit && normalExp > nowSec(),
    `exp=${normalExp} limit=${normalLimit}`
  );
  const farNormal = expect(
    'normal session 2h old -> full 1h token (not cut)',
    await call('POST', '/auth/refresh', forge(2 * 3600, {}, pp.sid)),
    200
  );
  const farP = jwt.decode(farNormal.token);
  check('far from the limit -> normal 1h lifetime', farP.exp - farP.iat === 3600, JSON.stringify(farP));
  // เหลือไม่ถึงวินาที: ไม่ออก token ที่หมดอายุไปแล้ว (อายุอย่างน้อย 1 วินาที)
  const { issueToken } = require('../src/services/tokens');
  const edge = jwt.decode(issueToken({ id: s1, role: 'student' }, nowSec() - 12 * 3600, 'sid-x'));
  check('no time left -> token lives at least 1s', edge.exp - edge.iat === 1, JSON.stringify(edge));

  console.log('--- session ที่ expires_at ผ่านไปแล้วใช้ไม่ได้ (ตัวล้างข้อมูลยังไม่ได้ลบแถว) ---');
  const stale = expect('fresh login for expiry test', await login('s1@t.com'), 200);
  expect('before expiry -> 200', await call('GET', '/notifications/me', stale.token), 200);
  const staleSid = jwt.decode(stale.token).sid;
  await db.query('UPDATE user_sessions SET expires_at = $1 WHERE id = $2', [nowSec() - 10, staleSid]);
  const gone = expect('expires_at in the past -> 401', await call('GET', '/notifications/me', stale.token), 401);
  check(
    'code SESSION_EXPIRED + Thai message',
    gone.code === 'SESSION_EXPIRED' && gone.error.includes('ครบกำหนด'),
    JSON.stringify(gone)
  );
  check('the row is still there (rejected by verifyToken, not by cleanup)', !!(await sessionRow(staleSid)));
  expect('cannot refresh an expired session', await call('POST', '/auth/refresh', stale.token), 401);
  await db.query('UPDATE user_sessions SET expires_at = $1 WHERE id = $2', [nowSec() + 60, staleSid]);
  expect('expires_at in the future -> 200', await call('GET', '/notifications/me', stale.token), 200);

  console.log('--- audit log บันทึกเฉพาะ remember ที่มีผลจริง ---');
  // เข้าสู่ระบบแล้วรอแถว audit "ใหม่" (บันทึกหลังตอบกลับ) — นับแถวก่อน ไม่งั้นอาจได้แถวของการล็อกอินครั้งก่อน
  const loginAudit = async (name, email, extra) => {
    const rowsOf = async () =>
      (
        await db.query('SELECT details FROM audit_logs WHERE action = $1 AND user_name = $2 ORDER BY id', [
          'เข้าสู่ระบบ',
          name
        ])
      ).rows;
    const before = (await rowsOf()).length;
    await login(email, extra);
    for (let i = 0; i < 30; i++) {
      const rows = await rowsOf();
      if (rows.length > before) return JSON.parse(rows[rows.length - 1].details);
      await new Promise(r => setTimeout(r, 100));
    }
    return null;
  };
  const mentionsRemember = d => !d || 'remember' in d || 'remember' in (d.body || {});
  const teacherAudit = await loginAudit('อาจารย์จดจำ ทดสอบ', 't1@t.com', { remember: true }); // ไม่มีผลกับอาจารย์
  check(
    'teacher remember:true ignored -> no remember in audit',
    !mentionsRemember(teacherAudit),
    JSON.stringify(teacherAudit)
  );
  const studentAudit = await loginAudit('นักศึกษาจดจำ ทดสอบ', 's1@t.com', { remember: true });
  check(
    'student remember -> details.remember true, not duplicated in body',
    studentAudit?.remember === true && !('remember' in (studentAudit.body || {})),
    JSON.stringify(studentAudit)
  );
  const plainAudit = await loginAudit('นักศึกษาจดจำ ทดสอบ', 's1@t.com', { remember: 'true' }); // ไม่ใช่ boolean = ไม่จำ
  check('student not remembered -> no remember in audit', !mentionsRemember(plainAudit), JSON.stringify(plainAudit));

  console.log('--- ค่า config จำกัดช่วง ---');
  const { parseBoundedInt } = require('../src/config');
  const days = v => parseBoundedInt(v, 30, 1, 90);
  const hours = v => parseBoundedInt(v, 12, 1, 168);
  check('unset/empty -> default', days(undefined) === 30 && days('') === 30 && hours(undefined) === 12);
  check('invalid text / 0 / negative -> default', days('abc') === 30 && days('0') === 30 && days('-5') === 30);
  check('fraction below 1 -> default · above -> rounded down', days('0.5') === 30 && days('7.9') === 7);
  check('in range -> as given', days('45') === 45 && days('90') === 90 && hours('1') === 1 && hours('168') === 168);
  check('above max -> max', days('500') === 90 && days('1e9') === 90 && hours('1000') === 168);
  check('Infinity -> default', days('Infinity') === 30 && hours('-Infinity') === 12);

  console.log('--- เปลี่ยน role แล้ว token จดจำใช้ไม่ได้ ---');
  const normal = expect('fresh normal login', await login('s1@t.com'), 200).token;
  expect(
    'admin changes student -> teacher',
    await call('PATCH', `/admin/users/${s1}/role`, admin, { new_role: 'teacher' }),
    200
  );
  const rv = expect('remembered token after role change -> 401', await call('GET', '/notifications/me', r.token), 401);
  check(
    'code SESSION_REVOKED + Thai message',
    rv.code === 'SESSION_REVOKED' && rv.error.includes('สิทธิ์'),
    JSON.stringify(rv)
  );
  expect('cannot refresh it either', await call('POST', '/auth/refresh', r.token), 401);
  expect('normal (short) token keeps working with new role', await call('GET', '/teacher/students', normal), 200);
  await db.end();

  console.log('--- หน้าเว็บ ---');
  const api = await importFrontend('core/api.js');
  globalThis.fetch = async () => {
    throw new TypeError('Failed to fetch');
  };
  const net = await api.api('GET', '/x').catch(e => e);
  check(
    'network error -> Thai message + code NETWORK',
    net.code === 'NETWORK' && net.message.includes('เชื่อมต่อเซิร์ฟเวอร์ไม่ได้'),
    net.message
  );
  globalThis.fetch = async () => ({ status: 502, ok: false, json: async () => JSON.parse('<html>') });
  const bad = await api.api('GET', '/x').catch(e => e);
  check('502 (proxy page, not JSON) -> "ยังไม่พร้อม"', bad.message.includes('ยังไม่พร้อม'), bad.message);
  globalThis.fetch = async () => ({ status: 500, ok: false, json: async () => ({ error: 'ข้อความจาก server' }) });
  check('server JSON error kept as is', (await api.api('GET', '/x').catch(e => e)).message === 'ข้อความจาก server');

  const tt = await importFrontend('components/timetable.js');
  const fmt = await importFrontend('core/format.js');
  const today = fmt.today();
  const week = fmt.mondayOf(today);
  const course = { id: 1, course_name: 'วิชา<ก>', day_of_week: 1, start_time: '09:00', end_time: '12:00' };
  const quiet = { courses: [course], cancels: [], makeups: [], exams: [] };
  check('quiet week + hideEmpty -> no box', tt.weekChanges(quiet, week, { hideEmpty: true }) === '');
  check(
    'quiet week without hideEmpty -> "no changes" text',
    tt.weekChanges(quiet, week).includes('ไม่มีการเปลี่ยนแปลง')
  );
  const busy = {
    ...quiet,
    exams: [{ course_id: 1, course_name: 'วิชา<ก>', exam_date: today, start_time: '13:00', end_time: '15:00' }]
  };
  const html = tt.weekChanges(busy, week, { hideEmpty: true });
  check(
    "today's row highlighted + labelled + escaped",
    html.includes('class="is-today"') && html.includes('<b>วันนี้</b>') && html.includes('วิชา&lt;ก&gt;'),
    html
  );
  check('todayBanner removed (merged into weekChanges)', tt.todayBanner === undefined);

  const ui = await importFrontend('core/ui.js');
  const d = ui.dateInput('d', '2026-10-22');
  check('dateInput shows Thai BE date under the box', /<small class="date-echo"[^>]*>[^<]*2569<\/small>/.test(d), d);
  check(
    'empty dateInput -> empty echo (hidden by CSS)',
    ui.dateInput('d').includes('<small class="date-echo" aria-hidden="true"></small>')
  );
  check(
    'room actions in more menu: danger item marked',
    ui
      .moreMenu([{ act: 'delete', id: 3, label: 'ลบห้อง', danger: true }])
      .includes('class="danger" data-act="delete" data-id="3"')
  );

  const session = await importFrontend('core/session.js');
  const auth = await importFrontend('app/auth.js'); // logout() ตัวจริงของหน้าเว็บ (โมดูลเดียวกับที่ session ใช้)
  session.saveLastEmail('s1@t.com');
  check('last email remembered for next login', session.lastEmail() === 's1@t.com');
  check('remembered() false without session', session.remembered() === false);

  console.log('--- อีเมลล่าสุด: จำเฉพาะเครื่องที่จดจำ และลบเมื่อออกจากระบบ ---');
  // หลังล็อกอิน: ไม่ได้จดจำ (user.remember ไม่มี) -> ไม่เก็บ + ลบค่าเก่าของคนก่อน
  session.saveLastEmail('previous@t.com');
  session.rememberLastEmail({ id: 1, role: 'student' }, 's1@t.com');
  check('login without remember -> no lastEmail (stale one cleared too)', session.lastEmail() === '');
  session.rememberLastEmail({ id: 2, role: 'teacher' }, 't1@t.com');
  check('teacher login -> no lastEmail', session.lastEmail() === '');
  session.rememberLastEmail({ id: 1, role: 'student', remember: true }, 's1@t.com');
  check('login confirmed as remembered -> lastEmail saved', session.lastEmail() === 's1@t.com');
  session.rememberLastEmail({ id: 1, role: 'student' }, 's1@t.com');
  check('next login without remember -> lastEmail removed', session.lastEmail() === '');

  // ออกจากระบบ (logout ตัวจริง; revoke:false = ไม่ยิง fetch)
  const signIn = user => session.saveSession({ token: 'x.y.z', user: { id: 1, name: 'ก ข', ...user } });
  session.saveLastEmail('s1@t.com');
  signIn({ role: 'student', remember: true });
  auth.logout('', { revoke: false });
  check('manual logout (remembered) -> lastEmail removed', session.lastEmail() === '');
  check('manual logout -> session cleared', session.session === null);

  session.saveLastEmail('s1@t.com');
  signIn({ role: 'student', remember: true });
  auth.logout('หมดเวลาการเข้าสู่ระบบ กรุณาเข้าสู่ระบบใหม่', { revoke: false });
  check(
    'auto logout of a remembered device keeps lastEmail (owner asked to be remembered)',
    session.lastEmail() === 's1@t.com'
  );

  session.saveLastEmail('old@t.com'); // ค่าที่เหลือจากเวอร์ชันเก่า
  signIn({ role: 'student' });
  auth.logout('ออกจากระบบอัตโนมัติ เนื่องจากไม่มีการใช้งานเกิน 30 นาที', { revoke: false });
  check('auto logout of a non-remembered session -> lastEmail removed', session.lastEmail() === '');

  session.saveLastEmail('t1@t.com');
  signIn({ role: 'teacher' });
  auth.logout();
  check('manual logout (teacher) -> lastEmail removed', session.lastEmail() === '');

  done();
})();
