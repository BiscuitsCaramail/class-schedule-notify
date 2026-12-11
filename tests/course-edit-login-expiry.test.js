// ทดสอบ PUT /courses/:id (academic_staff แก้วิชา) + การหมดอายุล็อกอิน
const { call, check, expect, done } = require('./helpers').suite();
const { registerVerified } = require('./helpers');
const jwt = require('jsonwebtoken');
const SECRET = 'test-secret';
const login = async (e, p) => (await call('POST', '/login', null, { email: e, password: p })).data?.token;

(async () => {
  const admin = await login('admin@t.com', 'admin123');
  await call('POST', '/admin/users', admin, {
    name: 'ฝ่ายวิชาการ ทดสอบ',
    email: 'aca@t.com',
    password: 'pass1234',
    role: 'academic_staff'
  });
  await call('POST', '/admin/users', admin, {
    name: 'ฝ่ายห้องเรียน ทดสอบ',
    email: 'room@t.com',
    password: 'pass1234',
    role: 'room_staff'
  });
  const t1 = (
    await call('POST', '/admin/users', admin, {
      name: 'อาจารย์หนึ่ง ทดสอบ',
      email: 't1@t.com',
      password: 'pass1234',
      role: 'teacher'
    })
  ).data.userId;
  await call('POST', '/admin/users', admin, {
    name: 'อาจารย์สอง ทดสอบ',
    email: 't2@t.com',
    password: 'pass1234',
    role: 'teacher'
  });
  const s1 = (
    await registerVerified(call, {
      name: 'นักศึกษาหนึ่ง ทดสอบ',
      email: 's1@t.com',
      password: 'pass1234',
      role: 'student'
    })
  ).data.userId;
  const aca = await login('aca@t.com', 'pass1234'),
    room = await login('room@t.com', 'pass1234');
  const tk = await login('t1@t.com', 'pass1234'),
    tk2 = await login('t2@t.com', 'pass1234'),
    sk = await login('s1@t.com', 'pass1234');
  await call('POST', '/rooms', room, { code: 'A101' });
  await call('POST', '/rooms', room, { code: 'A102' });

  console.log('--- POST /courses ชื่อวันมาตรฐาน ---');
  const math = expect(
    'create with "monday"',
    await call('POST', '/courses', tk, {
      course_name: 'Math',
      day_of_week: 'monday',
      start_time: '09:00',
      end_time: '11:00',
      room: 'A101'
    }),
    200
  ).courseId;
  expect(
    'create with bad day "Mon"',
    await call('POST', '/courses', tk, {
      course_name: 'X',
      day_of_week: 'Mon',
      start_time: '09:00',
      end_time: '10:00'
    }),
    400
  );
  const getCourse = async id => (await call('GET', '/courses', admin)).data.find(c => c.id === id);
  check('stored as "Monday"', (await getCourse(math)).day_of_week === 'Monday');
  await call('POST', '/courses', tk, {
    course_name: 'Stats',
    day_of_week: 'Tuesday',
    start_time: '13:00',
    end_time: '15:00'
  });
  await call('POST', '/courses', tk2, {
    course_name: 'Chem',
    day_of_week: 'Wednesday',
    start_time: '09:00',
    end_time: '11:00',
    room: 'A102'
  });
  const chemOther = (
    await call('POST', '/courses', tk2, {
      course_name: 'Bio',
      day_of_week: 'Thursday',
      start_time: '09:00',
      end_time: '11:00',
      room: 'A101'
    })
  ).data.courseId;
  await call('POST', '/enroll', sk, { course_id: math });
  await call('POST', '/enroll', sk, { course_id: chemOther });

  console.log('--- PUT /courses/:id ---');
  expect('teacher cannot edit -> 403', await call('PUT', `/courses/${math}`, tk, { course_name: 'M' }), 403);
  expect('student cannot edit -> 403', await call('PUT', `/courses/${math}`, sk, { course_name: 'M' }), 403);
  expect('404 unknown course', await call('PUT', '/courses/999', aca, { course_name: 'M' }), 404);
  expect(
    'no changes -> 400',
    await call('PUT', `/courses/${math}`, aca, { course_name: 'Math', day_of_week: 'Monday' }),
    400
  );
  expect('bad day -> 400', await call('PUT', `/courses/${math}`, aca, { day_of_week: 'Funday' }), 400);
  expect(
    'bad time -> 400',
    await call('PUT', `/courses/${math}`, aca, { start_time: '12:00', end_time: '11:00' }),
    400
  );
  expect('empty name -> 400', await call('PUT', `/courses/${math}`, aca, { course_name: '  ' }), 400);
  expect('rename only', await call('PUT', `/courses/${math}`, aca, { course_name: 'คณิตศาสตร์ 1' }), 200);
  check(
    'name updated, schedule unchanged',
    (c => c.course_name === 'คณิตศาสตร์ 1' && c.day_of_week === 'Monday' && c.start_time === '09:00')(
      await getCourse(math)
    )
  );
  expect(
    'teacher clash (Stats Tue 13-15) -> 409',
    await call('PUT', `/courses/${math}`, aca, { day_of_week: 'Tuesday', start_time: '14:00', end_time: '16:00' }),
    409
  );
  expect(
    'room clash (Chem Wed A102? no, Bio Thu A101) -> 409',
    await call('PUT', `/courses/${math}`, aca, { day_of_week: 'Thursday', start_time: '10:00', end_time: '12:00' }),
    409
  );
  // S1 ลง Math + Bio (Thu 09-11 A101) -> ย้าย Math ไป Thu 11-12 ในห้อง A101 ไม่ชนห้อง แต่ชนนักศึกษา? ไม่ชน (ต่อกันพอดี) -> ใช้ Thu 10:30 ห้องชน... ใช้ห้อง A101 ชนห้องก่อน
  // ทดสอบนักศึกษาชน: ย้าย Math ไปห้องอื่นก่อนแล้วย้ายเวลาไปทับ Bio
  await call('PATCH', `/courses/${math}/room`, aca, { room: 'A102' });
  const conf = expect(
    'student conflict (S1 has Bio Thu 09-11) -> 409',
    await call('PUT', `/courses/${math}`, aca, { day_of_week: 'Thursday', start_time: '10:00', end_time: '12:00' }),
    409
  );
  check(
    'conflicts list names S1 + Bio',
    conf.conflicts?.[0]?.studentName === 'นักศึกษาหนึ่ง ทดสอบ' && conf.conflicts[0].conflictCourseName === 'Bio',
    JSON.stringify(conf)
  );

  // มีงดเรียนที่ยังไม่ถึงวัน -> แก้วัน-เวลาไม่ได้
  const d = new Date();
  d.setDate(d.getDate() + ((8 - d.getDay()) % 7 || 7));
  const nextMon = d.toLocaleDateString('sv-SE');
  await call('POST', `/courses/${math}/cancel-once`, tk, { cancel_date: nextMon });
  expect('pending cancel -> 409', await call('PUT', `/courses/${math}`, aca, { day_of_week: 'Friday' }), 409);
  expect(
    'rename still allowed with pending cancel',
    await call('PUT', `/courses/${math}`, aca, { course_name: 'คณิตศาสตร์ 2' }),
    200
  );
  const cid = (await call('GET', '/teacher/schedule-changes', tk)).data.cancels[0].id;
  await call('DELETE', `/courses/${math}/cancel-once/${cid}`, tk);

  expect(
    'admin moves Math to Friday 08:00-10:00 (lowercase day)',
    await call('PUT', `/courses/${math}`, admin, { day_of_week: 'friday', start_time: '08:00', end_time: '10:00' }),
    200
  );
  check(
    'schedule updated + day normalized',
    (c => c.day_of_week === 'Friday' && c.start_time === '08:00' && c.end_time === '10:00')(await getCourse(math))
  );
  const sn = (await call('GET', '/notifications/me', sk)).data;
  check(
    'student notified of time change',
    sn.some(n => n.message.includes('เวลาเรียนเปลี่ยนจาก วันจันทร์ 09:00-11:00 เป็น วันศุกร์ 08:00-10:00')),
    JSON.stringify(sn.map(n => n.message))
  );
  const tn = (await call('GET', '/notifications/me', tk)).data;
  check(
    'teacher notified too',
    tn.some(n => n.message.includes('มีการแก้ไขโดยเจ้าหน้าที่'))
  );

  console.log('--- หมดอายุล็อกอิน ---');
  const p = jwt.decode(sk);
  check('login token lives ~1h', p.exp - p.iat === 3600, JSON.stringify(p));
  check(
    'login token has sessionStart',
    typeof p.sessionStart === 'number' && Math.abs(p.sessionStart - p.iat) <= 1,
    JSON.stringify(p)
  );
  check('login token has session id (sid)', typeof p.sid === 'string' && p.sid.length >= 32, JSON.stringify(p));

  const expired = jwt.sign({ id: s1, role: 'student', sessionStart: p.sessionStart, sid: p.sid }, SECRET, {
    expiresIn: -10
  });
  const ex = expect('expired token -> 401', await call('GET', '/notifications/me', expired), 401);
  check(
    'code TOKEN_EXPIRED + Thai message',
    ex.code === 'TOKEN_EXPIRED' && ex.error.includes('หมดเวลา'),
    JSON.stringify(ex)
  );
  check(
    'bad signature -> TOKEN_INVALID',
    (await call('GET', '/notifications/me', jwt.sign({ id: s1 }, 'wrong'))).data.code === 'TOKEN_INVALID'
  );

  await new Promise(r => setTimeout(r, 1100)); // ให้ iat ต่างกัน
  const rf = expect('refresh', await call('POST', '/auth/refresh', sk), 200);
  const p2 = jwt.decode(rf.token);
  check(
    'refreshed token keeps sessionStart + sid, new exp later',
    p2.sessionStart === p.sessionStart && p2.sid === p.sid && p2.exp > p.exp,
    JSON.stringify({ p, p2 })
  );
  check('refresh returns user', rf.user?.id === s1 && rf.user.role === 'student');
  expect('refreshed token works', await call('GET', '/notifications/me', rf.token), 200);

  const old = jwt.sign(
    { id: s1, role: 'student', sessionStart: Math.floor(Date.now() / 1000) - 13 * 3600, sid: p.sid },
    SECRET,
    { expiresIn: '1h' }
  );
  const sm = expect('refresh after 13h session -> 401', await call('POST', '/auth/refresh', old), 401);
  check('code SESSION_MAX', sm.code === 'SESSION_MAX', JSON.stringify(sm));
  expect('...but that token still works until it expires', await call('GET', '/notifications/me', old), 200);

  const legacy = jwt.sign({ id: s1, role: 'student' }, SECRET, { expiresIn: '7d' });
  const lg = expect(
    'legacy token (no session id) -> 401 ต้องล็อกอินใหม่',
    await call('POST', '/auth/refresh', legacy),
    401
  );
  check('legacy token code SESSION_REVOKED', lg.code === 'SESSION_REVOKED', JSON.stringify(lg));

  // เปลี่ยน role -> มีผลทันทีกับ token เดิม
  expect('student cannot GET /teacher/students', await call('GET', '/teacher/students', sk), 403);
  await call('PATCH', `/admin/users/${s1}/role`, admin, { new_role: 'teacher' });
  expect('after role change, same token passes teacher route', await call('GET', '/teacher/students', sk), 200);
  check('refresh reflects new role', (await call('POST', '/auth/refresh', sk)).data.user.role === 'teacher');

  // ลบบัญชี -> token เดิมใช้ไม่ได้ทันที
  const t2tok = await login('t2@t.com', 'pass1234');
  await call('DELETE', `/courses/${chemOther}`, admin); // ไม่มี route นี้ ใช้ admin ลบวิชาก่อน
  for (const c of (await call('GET', '/courses', admin)).data.filter(c => c.teacher_name === 'อาจารย์สอง ทดสอบ'))
    await call('DELETE', `/admin/courses/${c.id}`, admin);
  const t2id = (await call('GET', '/admin/users', admin)).data.find(u => u.email === 't2@t.com').id;
  expect('admin deletes T2', await call('DELETE', `/admin/users/${t2id}`, admin), 200);
  const gone = expect('deleted user token -> 401', await call('GET', '/notifications/me', t2tok), 401);
  check('code ACCOUNT_DISABLED', gone.code === 'ACCOUNT_DISABLED', JSON.stringify(gone));
  check('t1 id used', !!t1);

  done();
})();
