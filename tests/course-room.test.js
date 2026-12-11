// ทดสอบเปลี่ยนห้องประจำของวิชา + GET /rooms แนบรายชื่อวิชา
const { call, check, expect, done } = require('./helpers').suite();
const { registerVerified } = require('./helpers');
const login = async (e, p) => (await call('POST', '/login', null, { email: e, password: p })).data?.token;
const roomOf = async (tk, teacherId, courseId) =>
  (await call('GET', `/courses/teacher/${teacherId}`, tk)).data.find(c => c.id === courseId).room;

(async () => {
  const admin = await login('admin@t.com', 'admin123');
  await call('POST', '/admin/users', admin, {
    name: 'ฝ่ายห้องเรียน ทดสอบ',
    email: 'room@t.com',
    password: 'pass1234',
    role: 'room_staff'
  });
  await call('POST', '/admin/users', admin, {
    name: 'ฝ่ายวิชาการ ทดสอบ',
    email: 'aca@t.com',
    password: 'pass1234',
    role: 'academic_staff'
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
  await registerVerified(call, {
    name: 'นักศึกษาหนึ่ง ทดสอบ',
    email: 's1@t.com',
    password: 'pass1234',
    role: 'student'
  });
  const room = await login('room@t.com', 'pass1234'),
    aca = await login('aca@t.com', 'pass1234');
  const tk = await login('t1@t.com', 'pass1234'),
    tk2 = await login('t2@t.com', 'pass1234'),
    sk = await login('s1@t.com', 'pass1234');

  for (const code of ['A101', 'A102', 'B203', 'C301']) await call('POST', '/rooms', room, { code });
  await call('PUT', '/rooms/4', room, { is_active: false }); // C301 ปิด

  const math = (
    await call('POST', '/courses', tk, {
      course_name: 'Math',
      day_of_week: 'Monday',
      start_time: '09:00',
      end_time: '11:00',
      room: 'A101'
    })
  ).data.courseId;
  await call('POST', '/courses', tk2, {
    course_name: 'Chem',
    day_of_week: 'Monday',
    start_time: '10:00',
    end_time: '12:00',
    room: 'A102'
  });
  await call('POST', '/enroll', sk, { course_id: math });

  let rooms = expect('student GET /rooms', await call('GET', '/rooms', sk), 200);
  check(
    'A101 lists Math, A102 lists Chem, B203 empty',
    rooms
      .find(r => r.code === 'A101')
      .courses.map(c => c.course_name)
      .join() === 'Math' &&
      rooms
        .find(r => r.code === 'A102')
        .courses.map(c => c.course_name)
        .join() === 'Chem' &&
      rooms.find(r => r.code === 'B203').courses.length === 0,
    JSON.stringify(rooms.map(r => [r.code, r.courses.map(c => c.course_name)]))
  );

  expect('no room -> 400', await call('PATCH', `/courses/${math}/room`, tk, {}), 400);
  expect('unknown room -> 400', await call('PATCH', `/courses/${math}/room`, tk, { room: 'Z9' }), 400);
  expect('inactive C301 -> 400', await call('PATCH', `/courses/${math}/room`, tk, { room: 'C301' }), 400);
  expect('same room a101 -> 400', await call('PATCH', `/courses/${math}/room`, tk, { room: 'a101' }), 400);
  expect('busy A102 (Chem Mon 10-12) -> 409', await call('PATCH', `/courses/${math}/room`, tk, { room: 'A102' }), 409);
  expect('other teacher -> 403', await call('PATCH', `/courses/${math}/room`, tk2, { room: 'B203' }), 403);
  expect('student -> 403', await call('PATCH', `/courses/${math}/room`, sk, { room: 'B203' }), 403);
  expect('room_staff -> 403', await call('PATCH', `/courses/${math}/room`, room, { room: 'B203' }), 403);
  expect('missing course -> 404', await call('PATCH', '/courses/999/room', aca, { room: 'B203' }), 404);

  // จอง B203 วันจันทร์ในอนาคต ชนเวลาเรียน -> เปลี่ยนไป B203 ไม่ได้
  const d = new Date();
  d.setDate(d.getDate() + ((8 - d.getDay()) % 7 || 7));
  const nextMon = d.toLocaleDateString('sv-SE');
  const bk = (
    await call('POST', '/room-bookings', room, {
      room_code: 'B203',
      booking_date: nextMon,
      start_time: '10:00',
      end_time: '11:00',
      purpose: 'ประชุม'
    })
  ).data.bookingId;
  expect(
    'B203 booked next Monday 10-11 -> 409',
    await call('PATCH', `/courses/${math}/room`, tk, { room: 'B203' }),
    409
  );
  await call('PATCH', `/room-bookings/${bk}/cancel`, room);

  expect(
    'teacher moves Math to b203 (after booking cancelled)',
    await call('PATCH', `/courses/${math}/room`, tk, { room: 'b203', note: 'แอร์เสีย' }),
    200
  );
  check('stored canonical B203', (await roomOf(tk, t1, math)) === 'B203');
  const notes = (await call('GET', '/notifications/me', sk)).data;
  check(
    'student notified about room change',
    notes.some(n => n.message.includes('ย้ายห้องเรียนจาก A101 เป็น B203') && n.message.includes('แอร์เสีย')),
    JSON.stringify(notes)
  );

  rooms = (await call('GET', '/rooms', sk)).data;
  check(
    'A101 now empty, B203 lists Math',
    rooms.find(r => r.code === 'A101').courses.length === 0 &&
      rooms.find(r => r.code === 'B203').courses.some(c => c.course_name === 'Math')
  );

  expect(
    'academic_staff moves Math back to A101',
    await call('PATCH', `/courses/${math}/room`, aca, { room: 'A101' }),
    200
  );
  expect('admin moves Math to B203', await call('PATCH', `/courses/${math}/room`, admin, { room: 'B203' }), 200);

  const av = (await call('GET', '/rooms/available?day_of_week=Monday&start=09:00&end=11:00', tk)).data.map(r => r.code);
  check(
    'weekly available for Math slot excludes B203 (own) & A102 (Chem), includes A101',
    av.includes('A101') && !av.includes('B203') && !av.includes('A102') && !av.includes('C301'),
    JSON.stringify(av)
  );

  done();
})();
