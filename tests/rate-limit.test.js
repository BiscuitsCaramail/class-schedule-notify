// ทดสอบ rate limiting (server ใหม่ต่อชุด จึงเริ่มนับจาก 0)
const { call, check, done } = require('./helpers').suite();
const { BASE_URL } = require('./helpers');
const login = (email, password) => call('POST', '/login', null, { email, password });

(async () => {
  const admin = (await login('admin@t.com', 'admin123')).data.token;
  await call('POST', '/admin/users', admin, {
    name: 'ผู้ใช้เอ ทดสอบ',
    email: 'a@t.com',
    password: 'right123',
    role: 'student'
  });
  await call('POST', '/admin/users', admin, {
    name: 'ผู้ใช้บี ทดสอบ',
    email: 'b@t.com',
    password: 'right234',
    role: 'student'
  });

  console.log('--- ล็อกอินสำเร็จไม่ถูกนับ ---');
  let ok = 0;
  for (let i = 0; i < 12; i++) if ((await login('a@t.com', 'right123')).status === 200) ok++;
  check('12 successful logins in a row all allowed', ok === 12, `${ok}/12`);

  console.log('--- สมัครสมาชิก 5 ครั้ง/ชั่วโมง ---');
  const regs = [];
  for (let i = 0; i < 6; i++)
    regs.push(
      (
        await call('POST', '/register', null, {
          name: 'ทดสอบ สมัคร',
          email: `r${i}@t.com`,
          password: 'pass1234',
          role: 'student'
        })
      ).status
    );
  check(
    'register #1-5 allowed',
    regs.slice(0, 5).every(s => s === 200),
    JSON.stringify(regs)
  );
  const reg6 = await call('POST', '/register', null, {
    name: 'ทดสอบ สมัคร',
    email: 'r9@t.com',
    password: 'pass1234',
    role: 'student'
  });
  check(
    'register #6 blocked 429',
    reg6.status === 429 && reg6.data?.code === 'RATE_LIMITED',
    JSON.stringify(reg6.data)
  );

  console.log('--- รหัสผิด 5 ครั้งต่อบัญชี ---');
  const wrong = [];
  for (let i = 0; i < 5; i++) wrong.push((await login('a@t.com', 'nope')).status);
  check(
    '5 wrong passwords -> 401 each',
    wrong.every(s => s === 401),
    JSON.stringify(wrong)
  );
  const locked = await login('a@t.com', 'right123');
  check('6th attempt (even correct password) -> 429', locked.status === 429, JSON.stringify(locked.data));
  check('Thai message with minutes', /รอประมาณ \d+ นาที/.test(locked.data?.error || ''), locked.data?.error);
  check(
    'RateLimit headers sent',
    !!(locked.headers.get('ratelimit') || locked.headers.get('ratelimit-policy')),
    [...locked.headers.keys()].join(',')
  );
  check('email case-insensitive (A@T.COM also locked)', (await login('A@T.COM', 'right123')).status === 429);
  check('other account b@ still logs in', (await login('b@t.com', 'right234')).status === 200);

  console.log('--- รวมทั้งเครื่อง ผิดได้ 20 ครั้ง ---');
  // นับต่อ IP แล้ว 5 ครั้ง (+ 1 ครั้งที่โดน 429 ของ a@ และ A@T.COM ที่ถูกบล็อกตั้งแต่ตัวนับแรก ไม่ถึงตัวนับต่อ IP?) -> ยิงจนกว่าจะโดน
  let firstBlock = null;
  for (let i = 0; i < 25 && firstBlock === null; i++) {
    const r = await login(`ghost${i}@t.com`, 'x');
    if (r.status === 429) firstBlock = i;
  }
  check(
    'per-IP limit kicks in within 20 total failures',
    firstBlock !== null && firstBlock <= 15,
    `blocked at ghost #${firstBlock}`
  );
  const bNow = await login('b@t.com', 'right234');
  check('after IP lock, even valid account from same IP -> 429', bNow.status === 429, String(bNow.status));

  console.log('--- เปลี่ยนรหัสผ่าน: รหัสเดิมผิด 5 ครั้ง/ผู้ใช้ ---');
  const pw = [];
  for (let i = 0; i < 5; i++)
    pw.push((await call('PATCH', '/me/password', admin, { current_password: 'bad', new_password: 'newpass1' })).status);
  check(
    '5 wrong current passwords -> 400 each',
    pw.every(s => s === 400),
    JSON.stringify(pw)
  );
  const pw6 = await call('PATCH', '/me/password', admin, { current_password: 'admin123', new_password: 'newpass1' });
  check('6th -> 429', pw6.status === 429, JSON.stringify(pw6.data));

  console.log('--- API รวม 300 ครั้ง/นาที, ไฟล์หน้าเว็บไม่นับ ---');
  // ยิง 610 ครั้ง: ต่อให้ช่วงนับ 1 นาทีเริ่มใหม่กลางทาง ก็ต้องมีช่วงหนึ่งเกิน 300 แน่นอน (กันทดสอบผ่านบ้างไม่ผ่านบ้าง)
  const results = await Promise.all(
    Array.from({ length: 610 }, () => call('GET', '/rooms', admin).then(r => r.status))
  );
  const n429 = results.filter(s => s === 429).length;
  check(
    'flood of 610 API calls -> some 429',
    n429 > 0,
    `429 count ${n429} statuses ${JSON.stringify(results.reduce((a, s) => ((a[s] = (a[s] || 0) + 1), a), {}))}`
  );
  const page = await fetch(BASE_URL + '/index.html');
  check('static page still served (200) while API is limited', page.status === 200, String(page.status));

  done();
})();
