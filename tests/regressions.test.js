const { call, check, expect, done } = require('./helpers').suite();
const { registerVerified } = require('./helpers');
const login = async (e, p) => (await call('POST', '/login', null, { email: e, password: p })).data?.token;

// วันที่ตามเวลาเครื่อง
const iso = d => d.toLocaleDateString('sv-SE');
const base = new Date();
base.setHours(0, 0, 0, 0);
const nextDow = (dow, weeksAhead = 0) => {
  const d = new Date(base);
  d.setDate(d.getDate() + 1 + ((dow - d.getDay() + 7 - 1) % 7) + 7 * weeksAhead);
  return iso(d);
}; // วัน dow ถัดไป (ไม่รวมวันนี้)
const MON1 = nextDow(1),
  MON2 = nextDow(1, 1),
  MON3 = nextDow(1, 2),
  TUE1 = nextDow(2),
  THU2 = nextDow(4, 1),
  THU3 = nextDow(4, 2);
const pastMon = (() => {
  const d = new Date(MON1 + 'T00:00:00');
  d.setDate(d.getDate() - 14);
  return iso(d);
})();

(async () => {
  const admin = await login('admin@t.com', 'admin123');
  await call('POST', '/admin/users', admin, {
    name: 'ผู้ดูแลระบบ ทดสอบ',
    email: 'sys@t.com',
    password: 'pass1234',
    role: 'system_admin'
  });
  await call('POST', '/admin/users', admin, {
    name: 'ฝ่ายห้องเรียน ทดสอบ',
    email: 'room@t.com',
    password: 'pass1234',
    role: 'room_staff'
  });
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
  await registerVerified(call, { name: 'นักศึกษาสอง ทดสอบ', email: 's2@t.com', password: 'pass1234', role: 'student' });
  const sys = await login('sys@t.com', 'pass1234'),
    room = await login('room@t.com', 'pass1234');
  const tk = await login('t1@t.com', 'pass1234'),
    tk2 = await login('t2@t.com', 'pass1234'),
    sk = await login('s1@t.com', 'pass1234');

  await call('POST', '/rooms', room, { code: 'A101' });
  const math = (
    await call('POST', '/courses', tk, {
      course_name: 'Math',
      day_of_week: 'Monday',
      start_time: '09:00',
      end_time: '11:00',
      room: 'A101'
    })
  ).data.courseId;
  await call('POST', '/enroll', sk, { course_id: math });

  console.log('--- ย้ายถาวรถูกนำออก ---');
  expect(
    'PUT /reschedule -> 404',
    await call('PUT', `/courses/${math}/reschedule`, tk, {
      day_of_week: 'Tuesday',
      start_time: '09:00',
      end_time: '10:00'
    }),
    404
  );

  console.log('--- ตรวจวันที่ ---');
  expect(
    'cancel-once bad format',
    await call('POST', `/courses/${math}/cancel-once`, tk, { cancel_date: '2026-13-01' }),
    400
  );
  expect(
    'cancel-once 2026-02-30 (no such date)',
    await call('POST', `/courses/${math}/cancel-once`, tk, { cancel_date: '2026-02-30' }),
    400
  );
  expect(
    'cancel-once past Monday',
    await call('POST', `/courses/${math}/cancel-once`, tk, { cancel_date: pastMon }),
    400
  );
  expect(
    'cancel-once wrong weekday (Tuesday)',
    await call('POST', `/courses/${math}/cancel-once`, tk, { cancel_date: TUE1 }),
    400
  );
  expect(
    `cancel-once next Monday ${MON1}`,
    await call('POST', `/courses/${math}/cancel-once`, tk, { cancel_date: MON1, reason: 'ประชุม' }),
    200
  );
  expect(
    'cancel-once same day again',
    await call('POST', `/courses/${math}/cancel-once`, tk, { cancel_date: MON1 }),
    400
  );
  expect(
    'exam past date',
    await call('POST', `/courses/${math}/exams`, tk, { exam_date: pastMon, start_time: '13:00', end_time: '14:00' }),
    400
  );
  expect(
    'move-once original wrong weekday',
    await call('POST', `/courses/${math}/move-once`, tk, {
      original_date: TUE1,
      new_date: THU2,
      start_time: '09:00',
      end_time: '11:00'
    }),
    400
  );
  expect(
    'move-once original already cancelled',
    await call('POST', `/courses/${math}/move-once`, tk, {
      original_date: MON1,
      new_date: THU2,
      start_time: '09:00',
      end_time: '11:00'
    }),
    400
  );
  expect(
    'move-once new_date in past',
    await call('POST', `/courses/${math}/move-once`, tk, {
      original_date: MON2,
      new_date: pastMon,
      start_time: '09:00',
      end_time: '11:00'
    }),
    400
  );
  expect(
    `move-once ${MON2} -> ${THU2}`,
    await call('POST', `/courses/${math}/move-once`, tk, {
      original_date: MON2,
      new_date: THU2,
      start_time: '09:00',
      end_time: '11:00'
    }),
    200
  );
  expect(
    'booking past date',
    await call('POST', '/room-bookings', room, {
      room_code: 'A101',
      booking_date: pastMon,
      start_time: '09:00',
      end_time: '10:00'
    }),
    400
  );

  console.log('--- undo งดเรียน ---');
  let ch = (await call('GET', '/teacher/schedule-changes', tk)).data;
  const cancel1 = ch.cancels.find(c => c.cancel_date === MON1);
  const bk = expect(
    'room_staff books A101 on cancelled Monday',
    await call('POST', '/room-bookings', room, {
      room_code: 'A101',
      booking_date: MON1,
      start_time: '09:00',
      end_time: '10:00',
      purpose: 'Meeting'
    }),
    200
  ).bookingId;
  expect(
    'undo cancel blocked: room now booked -> 409',
    await call('DELETE', `/courses/${math}/cancel-once/${cancel1.id}`, tk),
    409
  );
  await call('PATCH', `/room-bookings/${bk}/cancel`, room);
  expect(
    'other teacher cannot undo -> 403',
    await call('DELETE', `/courses/${math}/cancel-once/${cancel1.id}`, tk2),
    403
  );
  expect(
    'undo cancel after booking removed',
    await call('DELETE', `/courses/${math}/cancel-once/${cancel1.id}`, tk),
    200
  );
  expect('undo cancel again -> 404', await call('DELETE', `/courses/${math}/cancel-once/${cancel1.id}`, tk), 404);
  ch = (await call('GET', '/teacher/schedule-changes', tk)).data;
  check('Monday cancel removed', !ch.cancels.some(c => c.cancel_date === MON1));

  console.log('--- undo ชดเชย ---');
  const mk = ch.makeups.find(m => m.original_date === MON2);
  const linkedCancel = ch.cancels.find(c => c.cancel_date === MON2);
  expect(
    'undo cancel linked to makeup -> 400',
    await call('DELETE', `/courses/${math}/cancel-once/${linkedCancel.id}`, tk),
    400
  );
  expect('undo makeup', await call('DELETE', `/courses/${math}/makeup/${mk.id}`, tk), 200);
  ch = (await call('GET', '/teacher/schedule-changes', tk)).data;
  check(
    'makeup + its cancel both removed',
    !ch.makeups.length && !ch.cancels.some(c => c.cancel_date === MON2),
    JSON.stringify(ch)
  );

  // undo ชดเชยที่วันเดิมถูกจองห้องไปแล้ว -> ต้อง rollback ทั้งหมด
  await call('POST', `/courses/${math}/move-once`, tk, {
    original_date: MON3,
    new_date: THU3,
    start_time: '09:00',
    end_time: '11:00'
  });
  const bk2 = (
    await call('POST', '/room-bookings', room, {
      room_code: 'A101',
      booking_date: MON3,
      start_time: '10:00',
      end_time: '11:00',
      purpose: 'Seminar'
    })
  ).data.bookingId;
  ch = (await call('GET', '/teacher/schedule-changes', tk)).data;
  const mk3 = ch.makeups.find(m => m.original_date === MON3);
  expect(
    'undo makeup blocked: original day room booked -> 409',
    await call('DELETE', `/courses/${math}/makeup/${mk3.id}`, tk),
    409
  );
  ch = (await call('GET', '/teacher/schedule-changes', tk)).data;
  check(
    'rollback kept makeup + cancel',
    ch.makeups.some(m => m.id === mk3.id) && ch.cancels.some(c => c.cancel_date === MON3),
    JSON.stringify(ch)
  );
  check('booking id used', !!bk2);

  console.log('--- รหัสผ่าน ---');
  expect(
    'me/password wrong current',
    await call('PATCH', '/me/password', sk, { current_password: 'nope', new_password: 'abcd1234' }),
    400
  );
  expect(
    'me/password too short',
    await call('PATCH', '/me/password', sk, { current_password: 'pass1234', new_password: 'ab' }),
    400
  );
  expect(
    'me/password ok',
    await call('PATCH', '/me/password', sk, { current_password: 'pass1234', new_password: 'newpass12' }),
    200
  );
  check('login with new password', !!(await login('s1@t.com', 'newpass12')));
  check('old password rejected', !(await login('s1@t.com', 'pass1234')));
  expect(
    'system_admin resets student password',
    await call('PATCH', `/admin/users/${s1}/password`, sys, { new_password: 'reset123' }),
    200
  );
  check('student logs in with reset password', !!(await login('s1@t.com', 'reset123')));
  expect(
    'system_admin cannot reset admin -> 403',
    await call('PATCH', '/admin/users/1/password', sys, { new_password: 'hack1234' }),
    403
  );
  expect(
    'admin cannot reset own via admin route -> 400',
    await call('PATCH', '/admin/users/1/password', admin, { new_password: 'xxxx1234' }),
    400
  );
  expect(
    'student cannot reset others -> 403',
    // ใช้ token ใหม่: token เดิมของนักศึกษาหลุดไปแล้วตอนถูกรีเซ็ตรหัสผ่าน
    await call('PATCH', `/admin/users/1/password`, await login('s1@t.com', 'reset123'), { new_password: 'hack1234' }),
    403
  );

  console.log('--- system_admin ---');
  expect('system_admin GET /admin/users', await call('GET', '/admin/users', sys), 200);
  expect('system_admin cannot delete user -> 403', await call('DELETE', `/admin/users/${s1}`, sys), 403);
  expect(
    'system_admin cannot change role -> 403',
    await call('PATCH', `/admin/users/${s1}/role`, sys, { new_role: 'admin' }),
    403
  );

  console.log('--- ประกาศ ---');
  expect('empty announcement -> 400', await call('POST', '/announcements', sys, { message: '  ' }), 400);
  expect('teacher cannot announce -> 403', await call('POST', '/announcements', tk, { message: 'hi' }), 403);
  const an = expect(
    'system_admin announces to students',
    await call('POST', '/announcements', sys, { message: 'ปิดปรับปรุง', role: 'student' }),
    200
  );
  check('sent to 2 students', an.recipients === 2, JSON.stringify(an));
  const sk2 = await login('s1@t.com', 'reset123');
  const notes = (await call('GET', '/notifications/me', sk2)).data;
  check(
    'student sees announcement in notifications',
    notes.some(n => n.message.includes('ประกาศ: ปิดปรับปรุง'))
  );
  const tnotes = (await call('GET', '/notifications/me', tk)).data;
  check('teacher did not get student-only announcement', !tnotes.some(n => n.message.includes('ปิดปรับปรุง')));

  done();
})();
