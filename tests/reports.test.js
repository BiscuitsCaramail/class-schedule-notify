// ทดสอบรายงานปัญหา: แจ้ง / ดูของตัวเอง / ผู้ดูแลดู + อัปเดตสถานะ / ขึ้นหน้าภาพรวม / แจ้งกลับผู้แจ้ง
const { call, check, expect, done } = require('./helpers').suite();
const login = (e, p) => call('POST', '/login', null, { email: e, password: p });
const tokenOf = async (e, p) => (await login(e, p)).data?.token;

(async () => {
  const admin = await tokenOf('admin@t.com', 'admin123');
  for (const [key, name, role] of [
    ['sys', 'ผู้ดูแลระบบ ทดสอบ', 'system_admin'],
    ['stu', 'นักศึกษา ทดสอบ', 'student'],
    ['tea', 'อาจารย์ ทดสอบ', 'teacher'],
    ['rst', 'ฝ่ายห้องเรียน ทดสอบ', 'room_staff']
  ]) {
    await call('POST', '/admin/users', admin, {
      name,
      email: `${key}@t.com`,
      password: 'pass1234',
      role
    });
  }
  const sys = await tokenOf('sys@t.com', 'pass1234');
  const stu = await tokenOf('stu@t.com', 'pass1234');
  const tea = await tokenOf('tea@t.com', 'pass1234');

  console.log('--- แจ้งปัญหา ---');
  expect('not logged in -> 401', await call('POST', '/reports', null, { title: 'x', detail: 'y' }), 401);
  expect('missing title -> 400', await call('POST', '/reports', stu, { category: 'bug', detail: 'y' }), 400);
  expect('missing detail -> 400', await call('POST', '/reports', stu, { category: 'bug', title: 'x' }), 400);
  expect('bad category -> 400', await call('POST', '/reports', stu, { category: 'zzz', title: 'x', detail: 'y' }), 400);
  expect('title too long -> 400', await call('POST', '/reports', stu, { title: 'ก'.repeat(121), detail: 'y' }), 400);
  expect('detail too long -> 400', await call('POST', '/reports', stu, { title: 'x', detail: 'ก'.repeat(2001) }), 400);

  const r1 = expect(
    'student reports a bug',
    await call('POST', '/reports', stu, {
      category: 'bug',
      title: 'ลงทะเบียนไม่ได้',
      detail: 'กดลงทะเบียนแล้วขึ้น error',
      page: 'ลงทะเบียนวิชา'
    }),
    200
  );
  check('returns reportId', Number.isInteger(r1?.reportId), JSON.stringify(r1));
  const r2 = expect(
    'teacher reports a room problem (category default when missing = other)',
    await call('POST', '/reports', tea, { title: 'โปรเจคเตอร์เสีย', detail: 'ห้อง A101' }),
    200
  );

  const mine = expect('student sees own reports', await call('GET', '/reports/me', stu), 200);
  check('only own reports', mine?.length === 1 && mine[0].title === 'ลงทะเบียนไม่ได้', JSON.stringify(mine));
  check('new report status = open', mine?.[0].status === 'open');

  console.log('--- สิทธิ์ ---');
  expect('student cannot list all reports', await call('GET', '/reports', stu), 403);
  expect(
    'teacher cannot update report',
    await call('PATCH', `/reports/${r1.reportId}`, tea, { status: 'resolved' }),
    403
  );

  console.log('--- ผู้ดูแลดูรายงาน ---');
  const all = expect('admin lists active reports', await call('GET', '/reports?status=active', admin), 200);
  check('2 active reports', all?.reports.length === 2, JSON.stringify(all?.reports?.length));
  check('counts.open = 2', all?.counts.open === 2, JSON.stringify(all?.counts));
  const teaReport = all?.reports.find(r => r.id === r2.reportId);
  check('stores reporter name + role', teaReport?.user_name === 'อาจารย์ ทดสอบ' && teaReport?.user_role === 'teacher');
  check('category defaults to other', teaReport?.category === 'other');
  expect('system_admin can list too', await call('GET', '/reports', sys), 200);
  expect('bad status filter -> 400', await call('GET', '/reports?status=zzz', admin), 400);

  const dash = expect('admin dashboard', await call('GET', '/admin/dashboard', admin), 200);
  check('dashboard shows 2 new reports', dash?.reports?.open === 2, JSON.stringify(dash?.reports));
  check('dashboard lists recent reports', dash?.reports?.recent?.length === 2);

  console.log('--- อัปเดตสถานะ ---');
  expect('bad status -> 400', await call('PATCH', `/reports/${r1.reportId}`, admin, { status: 'zzz' }), 400);
  expect('unknown report -> 404', await call('PATCH', '/reports/99999', admin, { status: 'resolved' }), 404);
  expect(
    'system_admin marks in progress',
    await call('PATCH', `/reports/${r1.reportId}`, sys, { status: 'in_progress', admin_note: 'กำลังตรวจสอบ' }),
    200
  );
  expect(
    'admin resolves',
    await call('PATCH', `/reports/${r1.reportId}`, admin, { status: 'resolved', admin_note: 'แก้ไขแล้ว ลองใหม่ได้' }),
    200
  );
  const same = expect(
    'no change -> still 200',
    await call('PATCH', `/reports/${r1.reportId}`, admin, { status: 'resolved' }),
    200
  );
  check('no change message', same?.message === 'ไม่มีอะไรเปลี่ยนแปลง', JSON.stringify(same));

  const mine2 = (await call('GET', '/reports/me', stu)).data;
  check(
    'reporter sees resolved + reply',
    mine2?.[0].status === 'resolved' && mine2[0].admin_note === 'แก้ไขแล้ว ลองใหม่ได้'
  );
  const notes = (await call('GET', '/notifications/me', stu)).data || [];
  check(
    'reporter notified twice (in progress + resolved)',
    notes.filter(n => n.message.includes('ลงทะเบียนไม่ได้')).length === 2,
    JSON.stringify(notes)
  );

  const dash2 = (await call('GET', '/admin/dashboard', admin)).data;
  check(
    'dashboard: 1 open left',
    dash2?.reports?.open === 1 && dash2.reports.recent.length === 1,
    JSON.stringify(dash2?.reports)
  );
  check('dashboard: 1 resolved', dash2?.reports?.resolved === 1, JSON.stringify(dash2?.reports));
  const resolved = (await call('GET', '/reports?status=resolved', admin)).data;
  check(
    'filter resolved',
    resolved?.reports.length === 1 && resolved.reports[0].handled_by_name === 'ผู้ดูแล ทดสอบ',
    JSON.stringify(resolved?.reports?.[0])
  );

  console.log('--- Audit Log ---');
  const logs = (await call('GET', '/audit-logs?q=' + encodeURIComponent('รายงานปัญหา'), admin)).data?.logs || [];
  check(
    'report actions in audit log',
    logs.some(l => l.action === 'รายงานปัญหา') && logs.some(l => l.action === 'อัปเดตรายงานปัญหา'),
    JSON.stringify(logs.map(l => l.action))
  );

  console.log('--- กันส่งรัว ---');
  let last;
  for (let i = 0; i < 10; i++) last = await call('POST', '/reports', stu, { title: 'spam ' + i, detail: 'x' });
  check('11th report within an hour -> 429', last.status === 429, String(last.status));

  done();
})();
