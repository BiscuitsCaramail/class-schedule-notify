// ทดสอบการแก้ช่องโหว่: security headers / ข้อความล็อกอินไม่บอกว่าอีเมลมีจริงไหม / รหัสผ่านขั้นต่ำ 8 ตัว
// / เปลี่ยนหรือรีเซ็ตรหัสผ่านแล้ว session อื่นหลุดทันที
const { call, check, expect, done } = require('./helpers').suite();
const { BASE_URL } = require('./helpers');
const login = (e, p) => call('POST', '/login', null, { email: e, password: p });
const tokenOf = async (e, p) => (await login(e, p)).data?.token;

(async () => {
  console.log('--- Security headers ---');
  for (const path of ['/', '/courses']) {
    const r = await fetch(BASE_URL + path);
    const h = r.headers;
    check(
      `${path}: CSP blocks inline/foreign scripts`,
      /script-src 'self'(;|$)/.test(h.get('content-security-policy') || ''),
      h.get('content-security-policy')
    );
    check(`${path}: CSP forbids framing`, /frame-ancestors 'none'/.test(h.get('content-security-policy') || ''));
    check(`${path}: X-Frame-Options DENY`, h.get('x-frame-options') === 'DENY');
    check(`${path}: nosniff`, h.get('x-content-type-options') === 'nosniff');
    check(`${path}: Referrer-Policy`, h.get('referrer-policy') === 'no-referrer');
    check(`${path}: no X-Powered-By`, !h.get('x-powered-by'), h.get('x-powered-by'));
    check(`${path}: no HSTS over plain http`, !h.get('strict-transport-security'));
  }
  const html = await (await fetch(BASE_URL + '/')).text();
  check('index.html has no inline <script>', !/<script>/.test(html) && html.includes('/js/theme-init.js'));
  check('theme-init.js served', (await fetch(BASE_URL + '/js/theme-init.js')).status === 200);

  console.log('--- ข้อความล็อกอิน ---');
  const admin = await tokenOf('admin@t.com', 'admin123');
  const ghost = await login('nobody@t.com', 'whatever1');
  const wrongPw = await login('admin@t.com', 'wrong-password');
  check('unknown email -> 401', ghost.status === 401);
  check('wrong password -> 401', wrongPw.status === 401);
  check(
    'same message for unknown email and wrong password',
    ghost.data?.error === wrongPw.data?.error && ghost.data?.error === 'อีเมลหรือรหัสผ่านไม่ถูกต้อง',
    JSON.stringify([ghost.data, wrongPw.data])
  );
  expect(
    'login with object password -> 400 malformed (not 500)',
    await call('POST', '/login', null, { email: 'admin@t.com', password: { a: 1 } }),
    400
  );

  console.log('--- รหัสผ่านขั้นต่ำ 8 ตัว ---');
  expect(
    'register with 7-char password -> 400',
    await call('POST', '/register', null, {
      name: 'นักศึกษา ทดสอบ',
      email: 's@t.com',
      password: '1234567',
      role: 'student'
    }),
    400
  );
  expect(
    'register with Thai password over 72 bytes -> 400',
    await call('POST', '/register', null, {
      name: 'นักศึกษา ทดสอบ',
      email: 's@t.com',
      password: 'ก'.repeat(25),
      role: 'student'
    }),
    400
  );
  expect(
    'admin creates user with short password -> 400',
    await call('POST', '/admin/users', admin, {
      name: 'ผู้ใช้ยู ทดสอบ',
      email: 'u@t.com',
      password: 'short',
      role: 'student'
    }),
    400
  );
  const uid = expect(
    'admin creates user with 8-char password',
    await call('POST', '/admin/users', admin, {
      name: 'ผู้ใช้ยู ทดสอบ',
      email: 'u@t.com',
      password: 'eight888',
      role: 'student'
    }),
    200
  )?.userId;
  await call('POST', '/admin/users', admin, {
    name: 'ผู้ดูแลระบบ ทดสอบ',
    email: 'sys@t.com',
    password: 'sys12345',
    role: 'system_admin'
  });
  const sys = await tokenOf('sys@t.com', 'sys12345');
  expect(
    'reset to short password -> 400',
    await call('PATCH', `/admin/users/${uid}/password`, sys, { new_password: 'abc' }),
    400
  );

  console.log('--- เปลี่ยนรหัสผ่านแล้ว session อื่นหลุด ---');
  const phone = await tokenOf('u@t.com', 'eight888');
  const laptop = await tokenOf('u@t.com', 'eight888');
  expect(
    'change to short password -> 400',
    await call('PATCH', '/me/password', laptop, { current_password: 'eight888', new_password: 'short' }),
    400
  );
  const changed = expect(
    'change own password on laptop',
    await call('PATCH', '/me/password', laptop, { current_password: 'eight888', new_password: 'newpass88' }),
    200
  );
  check(
    'message says other devices were signed out',
    /อุปกรณ์อื่น/.test(changed?.message || ''),
    JSON.stringify(changed)
  );
  expect('laptop (this device) still works', await call('GET', '/notifications/me', laptop), 200);
  const phoneAfter = await call('GET', '/notifications/me', phone);
  check(
    'phone (other device) -> 401 SESSION_REVOKED',
    phoneAfter.status === 401 && phoneAfter.data?.code === 'SESSION_REVOKED',
    JSON.stringify(phoneAfter.data)
  );

  console.log('--- รีเซ็ตรหัสผ่านโดยผู้ดูแลแล้วทุก session ของบัญชีนั้นหลุด ---');
  const tablet = await tokenOf('u@t.com', 'newpass88');
  expect(
    'system_admin resets password',
    await call('PATCH', `/admin/users/${uid}/password`, sys, { new_password: 'reset888' }),
    200
  );
  check('laptop -> 401 after reset', (await call('GET', '/notifications/me', laptop)).status === 401);
  check('tablet -> 401 after reset', (await call('GET', '/notifications/me', tablet)).status === 401);
  check('sys own session unaffected', (await call('GET', '/admin/users', sys)).status === 200);
  check('user logs in with reset password', !!(await tokenOf('u@t.com', 'reset888')));

  console.log('--- "วันนี้" ตามเวลาไทย ไม่ขึ้นกับเขตเวลาของ server ---');
  const thaiToday = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Bangkok' });
  const savedTz = process.env.TZ;
  for (const tz of ['UTC', 'Pacific/Pago_Pago', 'Pacific/Kiritimati', 'America/Los_Angeles']) {
    process.env.TZ = tz;
    delete require.cache[require.resolve('../src/utils/datetime')];
    const dt = require('../src/utils/datetime');
    check(`server TZ=${tz}: localToday() = Thai date`, dt.localToday() === thaiToday, dt.localToday());
    check(`server TZ=${tz}: weekday of a date unchanged`, dt.getDayOfWeekFromDate('2026-10-09') === 'Friday');
  }
  process.env.TZ = savedTz;
  if (savedTz === undefined) delete process.env.TZ;

  console.log('--- TRUST_PROXY ---');
  const { parseTrustProxy } = require('../src/config');
  check(
    'TRUST_PROXY parsing (empty=1, false, number, subnet)',
    parseTrustProxy('') === 1 &&
      parseTrustProxy(undefined) === 1 &&
      parseTrustProxy('false') === false &&
      parseTrustProxy('2') === 2 &&
      parseTrustProxy('loopback') === 'loopback'
  );

  console.log('--- ปลอม X-Forwarded-For ก็หลบการจำกัดล็อกอินผิดไม่ได้ ---');
  await call('POST', '/admin/users', admin, {
    name: 'ผู้ใช้วี ทดสอบ',
    email: 'victim@t.com',
    password: 'victim123',
    role: 'student'
  });
  const spoofed = [];
  for (let i = 0; i < 12; i++) {
    const r = await fetch(BASE_URL + '/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `10.9.${i}.${i}` },
      body: JSON.stringify({ email: 'Victim@t.com', password: 'guess' + i })
    });
    spoofed.push(r.status);
  }
  check(
    'different fake IP each try: blocked after 10 wrong passwords for the same email',
    spoofed.slice(0, 10).every(s => s === 401) && spoofed.slice(10).every(s => s === 429),
    JSON.stringify(spoofed)
  );

  console.log('--- แอดมินล็อกตัวเองออกไม่ได้ ---');
  const meId = (await call('GET', '/admin/users', admin)).data.find(u => u.email === 'admin@t.com').id;
  const self = await call('PATCH', `/admin/users/${meId}/role`, admin, { new_role: 'student' });
  check('admin cannot change own role -> 400', self.status === 400, JSON.stringify(self.data));
  check('still an admin afterwards', (await call('GET', '/admin/users', admin)).status === 200);
  await call('POST', '/admin/users', admin, {
    name: 'แอดมินสอง ทดสอบ',
    email: 'a2@t.com',
    password: 'admin2222',
    role: 'admin'
  });
  const a2 = (await call('GET', '/admin/users', admin)).data.find(u => u.email === 'a2@t.com').id;
  expect(
    'admin can still demote another admin',
    await call('PATCH', `/admin/users/${a2}/role`, admin, { new_role: 'teacher' }),
    200
  );

  console.log('--- แจ้งเตือนบันทึกครบทันที (อีเมลส่งเบื้องหลัง) ---');
  const ann = expect(
    'announcement to all users responds immediately',
    await call('POST', '/announcements', admin, { message: 'ทดสอบประกาศ' }),
    200
  );
  const sysNotes = (await call('GET', '/notifications/me', sys)).data || [];
  check(
    'in-app notification saved for recipients before response',
    ann?.recipients >= 5 && sysNotes.some(n => n.message === 'ประกาศ: ทดสอบประกาศ'),
    JSON.stringify(ann)
  );

  done();
})();
