// ทดสอบ: ออกจากระบบแล้ว token ใช้ไม่ได้ทันที (ตาราง user_sessions) + logout() ในหน้าเว็บ
const { call, check, expect, done } = require('./helpers').suite();
const { importFrontend } = require('./frontend');
const jwt = require('jsonwebtoken');
const { Client } = require('pg');
const { registerVerified, sleep } = require('./helpers');
const SECRET = 'test-secret';
const login = async (e, p) => (await call('POST', '/login', null, { email: e, password: p })).data?.token;

(async () => {
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  const sessionsOf = async uid => (await db.query('SELECT * FROM user_sessions WHERE user_id = $1', [uid])).rows;

  const admin = await login('admin@t.com', 'admin123');
  const sid = (
    await registerVerified(call, {
      name: 'นักศึกษาหนึ่ง ทดสอบ',
      email: 's1@t.com',
      password: 'pass1234',
      role: 'student'
    })
  ).data.userId;

  console.log('--- ล็อกอิน 2 เครื่อง ---');
  const a = await login('s1@t.com', 'pass1234');
  const b = await login('s1@t.com', 'pass1234');
  check('two logins -> two different sessions', jwt.decode(a).sid !== jwt.decode(b).sid);
  check('two session rows in DB', (await sessionsOf(sid)).length === 2);
  expect('token A works', await call('GET', '/notifications/me', a), 200);
  expect('token B works', await call('GET', '/notifications/me', b), 200);

  console.log('--- ออกจากระบบเครื่อง A ---');
  await sleep(1100); // ให้ iat ของ token ที่ต่ออายุต่างจากเดิม
  const aRefreshed = expect('refresh A before logout', await call('POST', '/auth/refresh', a), 200).token;
  expect('logout A', await call('POST', '/auth/logout', a), 200);
  const r1 = expect('token A after logout -> 401', await call('GET', '/notifications/me', a), 401);
  check(
    'code SESSION_REVOKED + Thai message',
    r1.code === 'SESSION_REVOKED' && r1.error.includes('ออกจากระบบแล้ว'),
    JSON.stringify(r1)
  );
  expect('refreshed copy of A also revoked (same session)', await call('GET', '/notifications/me', aRefreshed), 401);
  expect('cannot refresh revoked token', await call('POST', '/auth/refresh', a), 401);
  expect('logout A again -> 401', await call('POST', '/auth/logout', a), 401);
  expect('token B still works (other device)', await call('GET', '/notifications/me', b), 200);
  check('one session row left', (await sessionsOf(sid)).length === 1);

  console.log('--- กรณีอื่น ---');
  expect('logout without token -> 401', await call('POST', '/auth/logout'), 401);
  const fake = jwt.sign(
    { id: sid, role: 'student', sessionStart: Math.floor(Date.now() / 1000), sid: 'not-a-real-session' },
    SECRET,
    { expiresIn: '1h' }
  );
  expect('valid signature but unknown session -> 401', await call('GET', '/notifications/me', fake), 401);
  const other = await login('admin@t.com', 'admin123');
  const stolen = jwt.sign(
    { id: sid, role: 'student', sessionStart: Math.floor(Date.now() / 1000), sid: jwt.decode(other).sid },
    SECRET,
    { expiresIn: '1h' }
  );
  expect("another user's session id does not work", await call('GET', '/notifications/me', stolen), 401);

  // session ที่หมดอายุถูกล้างตอนล็อกอินครั้งถัดไป
  await db.query('UPDATE user_sessions SET expires_at = 1 WHERE user_id = $1', [sid]);
  const c = await login('s1@t.com', 'pass1234');
  const left = await sessionsOf(sid);
  check(
    'expired sessions cleaned on next login',
    left.length === 1 && left[0].id === jwt.decode(c).sid,
    JSON.stringify(left)
  );
  check(
    'session expires_at = login + 12h',
    Math.abs(left[0].expires_at - left[0].created_at - 12 * 3600) <= 1,
    JSON.stringify(left[0])
  );

  expect('admin deletes S1', await call('DELETE', `/admin/users/${sid}`, admin), 200);
  check('deleting user removes their sessions', (await sessionsOf(sid)).length === 0);

  await sleep(300);
  const logs = (await call('GET', '/audit-logs', admin)).data.logs;
  check(
    'logout recorded in audit log as "ออกจากระบบ"',
    logs.some(l => l.action === 'ออกจากระบบ' && l.user_name === 'นักศึกษาหนึ่ง ทดสอบ'),
    JSON.stringify(logs.map(l => l.action))
  );
  await db.end();

  console.log('--- หน้าเว็บ: logout() ---');
  const calls = [];
  const fetchStub = (url, opts) => {
    calls.push({ url, opts });
    return Promise.resolve({});
  };
  const { logout } = await importFrontend('app/auth.js', { fetch: fetchStub });
  const { saveSession } = await importFrontend('core/session.js', { fetch: fetchStub });
  const liveToken = jwt.sign({ id: 1, role: 'student', sid: 'x' }, SECRET, { expiresIn: '1h' });
  const deadToken = jwt.sign({ id: 1, role: 'student', sid: 'x' }, SECRET, { expiresIn: -10 });

  saveSession({ token: liveToken, user: { id: 1, role: 'student' } });
  logout();
  check(
    'manual logout calls POST /auth/logout with token + keepalive',
    calls.length === 1 &&
      calls[0].url === '/auth/logout' &&
      calls[0].opts.method === 'POST' &&
      calls[0].opts.headers.Authorization === 'Bearer ' + liveToken &&
      calls[0].opts.keepalive === true,
    JSON.stringify(calls)
  );

  calls.length = 0;
  saveSession({ token: liveToken, user: { id: 1, role: 'student' } });
  logout('ออกจากระบบอัตโนมัติ เนื่องจากไม่มีการใช้งานเกิน 30 นาที');
  check('idle logout also revokes', calls.length === 1);

  calls.length = 0;
  saveSession({ token: liveToken, user: { id: 1, role: 'student' } });
  logout('ออกจากระบบแล้ว', { revoke: false });
  check('revoke:false (server already rejected) -> no request', calls.length === 0);

  saveSession({ token: deadToken, user: { id: 1, role: 'student' } });
  logout('หมดเวลา');
  check('expired token -> no request', calls.length === 0);

  logout();
  check('already logged out -> no request', calls.length === 0);

  done();
})();
