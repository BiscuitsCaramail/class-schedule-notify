const { call, check, expect, done } = require('./helpers').suite();
const { registerVerified } = require('./helpers');
const login = async (e, p) => (await call('POST', '/login', null, { email: e, password: p })).data.token;

(async () => {
  const admin = await login('admin@t.com', 'admin123');
  await call('POST', '/admin/users', admin, {
    name: 'อาจารย์หนึ่ง ทดสอบ',
    email: 't1@t.com',
    password: 'pass1234',
    role: 'teacher'
  });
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
  const s2 = (
    await registerVerified(call, {
      name: 'นักศึกษาสอง ทดสอบ',
      email: 's2@t.com',
      password: 'pass1234',
      role: 'student'
    })
  ).data.userId;
  const tk1 = await login('t1@t.com', 'pass1234'),
    tk2 = await login('t2@t.com', 'pass1234');
  const sk1 = await login('s1@t.com', 'pass1234'),
    sk2 = await login('s2@t.com', 'pass1234');

  const c1 = (
    await call('POST', '/courses', tk1, {
      course_name: 'Math',
      day_of_week: 'Monday',
      start_time: '09:00',
      end_time: '11:00'
    })
  ).data.courseId;
  const c1b = (
    await call('POST', '/courses', tk1, {
      course_name: 'Stats',
      day_of_week: 'Tuesday',
      start_time: '09:00',
      end_time: '11:00'
    })
  ).data.courseId;
  const c2 = (
    await call('POST', '/courses', tk2, {
      course_name: 'Chem',
      day_of_week: 'Wednesday',
      start_time: '09:00',
      end_time: '11:00'
    })
  ).data.courseId;
  await call('POST', '/enroll', sk1, { course_id: c1 });
  await call('POST', '/enroll', sk1, { course_id: c1b });
  await call('POST', '/enroll', sk1, { course_id: c2 });
  await call('POST', '/enroll', sk2, { course_id: c2 });

  const list = expect('T1 GET /teacher/students', await call('GET', '/teacher/students', tk1), 200);
  const ok = list.length === 1 && list[0].id === s1 && list[0].courses.length === 2;
  check('T1 sees only S1 with 2 courses', ok, JSON.stringify(list));

  const sch = expect('T1 views S1 schedule (own student)', await call('GET', `/schedule/student/${s1}`, tk1), 200);
  console.log(`   S1 courses seen by T1: ${sch.map(c => c.course_name).join(', ')}`);
  expect('T1 views S1 exams', await call('GET', `/exams/student/${s1}`, tk1), 200);
  expect('T1 views S1 makeups', await call('GET', `/makeup-classes/student/${s1}`, tk1), 200);
  expect('T1 views S2 schedule (not their student) -> 403', await call('GET', `/schedule/student/${s2}`, tk1), 403);
  expect('T2 views S2 schedule', await call('GET', `/schedule/student/${s2}`, tk2), 200);
  expect('student cannot GET /teacher/students', await call('GET', '/teacher/students', sk1), 403);
  expect('S1 still views own schedule', await call('GET', `/schedule/student/${s1}`, sk1), 200);
  expect('S1 cannot view S2', await call('GET', `/schedule/student/${s2}`, sk1), 403);
  done();
})();
