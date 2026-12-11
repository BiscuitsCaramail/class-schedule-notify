// ทดสอบระบบห้องเรียนตาม room-staff.md ส่วนที่ 5 (ตัดเคส reschedule ที่ถูกนำออกแล้ว)
const { call, check, expect, done } = require('./helpers').suite();
const { registerVerified } = require('./helpers');
const login = async (e, p) => (await call('POST', '/login', null, { email: e, password: p })).data?.token;

// ระบบไม่รับวันที่ผ่านไปแล้ว จึงนับจาก "จันทร์สัปดาห์หน้า" (เดิมใช้ 19 ต.ค. 2569 ตายตัว แล้วทดสอบพังเมื่อวันนั้นผ่านไป)
// ลำดับวันเหมือนเดิมทุกอย่าง: จันทร์ · พุธ (+2) · เสาร์ (+5) · จันทร์ถัดไป (+7) · อังคารถัดไป (+8) · จันทร์อีกสัปดาห์ (+14)
const base = new Date();
base.setHours(0, 0, 0, 0);
base.setDate(base.getDate() - ((base.getDay() + 6) % 7) + 7);
const dayOf = i => {
  const d = new Date(base);
  d.setDate(d.getDate() + i);
  return d.toLocaleDateString('sv-SE');
};
const [MON, WED, SAT, NEXT_MON, NEXT_TUE, MON_AFTER] = [0, 2, 5, 7, 8, 14].map(dayOf);

(async () => {
  // 5.0 เตรียม
  const admin = await login('admin@t.com', 'admin123');
  await call('POST', '/admin/users', admin, {
    name: 'เจ้าหน้าที่ห้องเรียน ทดสอบ',
    email: 'room@example.com',
    password: 'pass1234',
    role: 'room_staff'
  });
  await call('POST', '/admin/users', admin, {
    name: 'เจ้าหน้าที่ทะเบียน ทดสอบ',
    email: 'academic@example.com',
    password: 'pass1234',
    role: 'academic_staff'
  });
  const staff = await login('academic@example.com', 'pass1234');
  await call('POST', '/admin/users', staff, {
    name: 'อาจารย์สมชาย ใจดี',
    email: 'somchai@example.com',
    password: 'pass1234',
    role: 'teacher'
  });
  const t2id = (
    await call('POST', '/admin/users', staff, {
      name: 'อาจารย์สมหญิง ใจงาม',
      email: 'somying@example.com',
      password: 'pass1234',
      role: 'teacher'
    })
  ).data.userId;
  await registerVerified(call, {
    name: 'นักศึกษาบี ทดสอบ',
    email: 'b@example.com',
    password: 'pass1234',
    role: 'student'
  });
  const room = await login('room@example.com', 'pass1234'),
    tk = await login('somchai@example.com', 'pass1234');
  const tk2 = await login('somying@example.com', 'pass1234'),
    stu = await login('b@example.com', 'pass1234');

  console.log('--- 5.1 จัดการห้อง ---');
  expect('add A101', await call('POST', '/rooms', room, { code: 'A101', building: 'อาคาร A', capacity: 40 }), 200);
  expect('add A102', await call('POST', '/rooms', room, { code: 'A102', building: 'อาคาร A', capacity: 30 }), 200);
  expect('add B203', await call('POST', '/rooms', room, { code: 'B203', building: 'อาคาร B', capacity: 60 }), 200);
  expect('duplicate A101', await call('POST', '/rooms', room, { code: 'A101' }), 400);
  expect('duplicate a101 (case-insensitive)', await call('POST', '/rooms', room, { code: 'a101' }), 400);
  expect('no code', await call('POST', '/rooms', room, {}), 400);
  expect('teacher adds room -> 403', await call('POST', '/rooms', tk, { code: 'X1' }), 403);
  expect('admin adds room (allowed)', await call('POST', '/rooms', admin, { code: 'TMP1' }), 200);
  const rooms = expect('student GET /rooms', await call('GET', '/rooms', stu), 200);
  check('student sees 4 rooms', rooms.length === 4, JSON.stringify(rooms));
  expect('PUT /rooms/1 capacity 45', await call('PUT', '/rooms/1', room, { capacity: 45 }), 200);
  const r1 = (await call('GET', '/rooms', stu)).data.find(r => r.id === 1);
  check('capacity 45, building unchanged', r1.capacity === 45 && r1.building === 'อาคาร A', JSON.stringify(r1));
  expect('PUT /rooms/999', await call('PUT', '/rooms/999', room, { capacity: 1 }), 404);

  console.log('--- 5.2 วิชาต้องใช้ห้องที่มีจริง ---');
  expect(
    'room Z999',
    await call('POST', '/courses', tk, {
      course_name: 'ทดสอบ',
      day_of_week: 'Tuesday',
      start_time: '09:00',
      end_time: '10:00',
      room: 'Z999'
    }),
    400
  );
  expect(
    'no room',
    await call('POST', '/courses', tk, {
      course_name: 'ไม่ระบุห้อง',
      day_of_week: 'Thursday',
      start_time: '09:00',
      end_time: '10:00'
    }),
    200
  );

  console.log('--- 5.3 ห้องชน: คาบปกติ ---');
  const math = expect(
    'Math Mon 09-11 A101',
    await call('POST', '/courses', tk, {
      course_name: 'คณิตศาสตร์พื้นฐาน',
      day_of_week: 'Monday',
      start_time: '09:00',
      end_time: '11:00',
      room: 'A101'
    }),
    200
  ).courseId;
  expect(
    'Chem Mon 10-12 A101 -> 409',
    await call('POST', '/courses', tk2, {
      course_name: 'เคมีทั่วไป',
      day_of_week: 'Monday',
      start_time: '10:00',
      end_time: '12:00',
      room: 'A101'
    }),
    409
  );
  const chem = expect(
    'Chem Mon 10-12 A102',
    await call('POST', '/courses', tk2, {
      course_name: 'เคมีทั่วไป',
      day_of_week: 'Monday',
      start_time: '10:00',
      end_time: '12:00',
      room: 'A102'
    }),
    200
  ).courseId;
  expect(
    'staff creates Bio for T2 Mon 09:30 A101 -> 409',
    await call('POST', '/courses', staff, {
      course_name: 'ชีววิทยา',
      teacher_id: t2id,
      day_of_week: 'Monday',
      start_time: '09:30',
      end_time: '10:00',
      room: 'A101'
    }),
    409
  );
  const bio = expect(
    'Bio Mon 11-13 A101 (adjacent)',
    await call('POST', '/courses', tk2, {
      course_name: 'ชีววิทยา',
      day_of_week: 'Monday',
      start_time: '12:00',
      end_time: '13:00',
      room: 'a101'
    }),
    200
  ).courseId;
  const bioRow = (await call('GET', `/courses/teacher/${t2id}`, tk2)).data.find(c => c.id === bio);
  check('room stored canonical "A101"', bioRow.room === 'A101', bioRow.room);

  console.log('--- 5.5 คืนห้องด้วยการยกเลิกคาบ แล้วจองแทน ---');
  const bk = {
    room_code: 'A101',
    booking_date: MON,
    start_time: '09:00',
    end_time: '10:00',
    purpose: 'ประชุมภาควิชา'
  };
  expect('book over Math -> 409', await call('POST', '/room-bookings', room, bk), 409);
  expect(
    'cancel-once Math on Monday',
    await call('POST', `/courses/${math}/cancel-once`, tk, { cancel_date: MON, reason: 'ติดประชุม' }),
    200
  );
  const bk1 = expect('book again -> ok (room freed)', await call('POST', '/room-bookings', room, bk), 200).bookingId;
  expect(
    'book 10:00-11:00',
    await call('POST', '/room-bookings', room, { ...bk, start_time: '10:00', end_time: '11:00', purpose: 'อบรม' }),
    200
  );
  expect(
    'book 09:30-10:30 -> 409 own bookings',
    await call('POST', '/room-bookings', room, { ...bk, start_time: '09:30', end_time: '10:30' }),
    409
  );
  expect(
    'book next Monday 26 -> 409 (not cancelled)',
    await call('POST', '/room-bookings', room, { ...bk, booking_date: NEXT_MON }),
    409
  );
  expect('teacher books -> 403', await call('POST', '/room-bookings', tk, bk), 403);
  expect('bad date 19-10-2026', await call('POST', '/room-bookings', room, { ...bk, booking_date: '19-10-2026' }), 400);
  const bk3 = expect(
    'book Sat 24 13-15 สัมมนา',
    await call('POST', '/room-bookings', room, {
      room_code: 'A101',
      booking_date: SAT,
      start_time: '13:00',
      end_time: '15:00',
      purpose: 'สัมมนา'
    }),
    200
  ).bookingId;

  console.log('--- 5.6 สอบ + คืนห้องด้วยการยกเลิกจอง ---');
  const exam = { exam_date: SAT, start_time: '13:00', end_time: '14:00', room: 'A101' };
  expect('exam over booking -> 409', await call('POST', `/courses/${math}/exams`, tk, exam), 409);
  expect('cancel booking 3', await call('PATCH', `/room-bookings/${bk3}/cancel`, room), 200);
  expect('cancel again -> 400', await call('PATCH', `/room-bookings/${bk3}/cancel`, room), 400);
  expect('exam now ok', await call('POST', `/courses/${math}/exams`, tk, exam), 200);
  expect('exam room Z999 -> 400', await call('POST', `/courses/${math}/exams`, tk, { ...exam, room: 'Z999' }), 400);
  expect(
    'exam in own class slot (Mon 26 09:30 A101) -> ok, own course excluded',
    await call('POST', `/courses/${math}/exams`, tk, {
      exam_date: NEXT_MON,
      start_time: '09:30',
      end_time: '10:30',
      room: 'A101'
    }),
    200
  );
  const all = expect('GET /room-bookings', await call('GET', '/room-bookings', room), 200);
  check(
    'cancelled booking kept as history',
    all.some(b => b.id === bk3 && b.status === 'cancelled'),
    JSON.stringify(all)
  );
  expect('GET /room-bookings?date=Monday', await call('GET', `/room-bookings?date=${MON}`, admin), 200);
  expect('teacher GET /room-bookings -> 403', await call('GET', '/room-bookings', tk), 403);

  console.log('--- 5.7 ชดเชย ---');
  expect(
    'Chem move-once 19 -> 21 A101 09-11',
    await call('POST', `/courses/${chem}/move-once`, tk2, {
      original_date: MON,
      new_date: WED,
      start_time: '09:00',
      end_time: '11:00',
      room: 'A101'
    }),
    200
  );
  expect(
    'Math move-once 26 -> 21 09:30 A101 -> 409',
    await call('POST', `/courses/${math}/move-once`, tk, {
      original_date: MON_AFTER,
      new_date: WED,
      start_time: '09:30',
      end_time: '10:30',
      room: 'A101'
    }),
    409
  );

  console.log('--- 5.8 วิชาใหม่ทุกสัปดาห์ทับการใช้ครั้งเดียวในอนาคต ---');
  expect(
    'new course Wed 09-10 A101 -> 409 (makeup on 21)',
    await call('POST', '/courses', tk, {
      course_name: 'สถิติ',
      day_of_week: 'Wednesday',
      start_time: '09:00',
      end_time: '10:00',
      room: 'A101'
    }),
    409
  );

  console.log('--- 5.9 ห้องว่าง ---');
  const av = expect(
    'available 26 09-10',
    await call('GET', `/rooms/available?date=${NEXT_MON}&start=09:00&end=10:00`, stu),
    200
  );
  check(
    'A102, B203, TMP1 free; no A101',
    !av.some(r => r.code === 'A101') && ['A102', 'B203', 'TMP1'].every(c => av.some(r => r.code === c)),
    JSON.stringify(av.map(r => r.code))
  );
  const av19 = (await call('GET', `/rooms/available?date=${MON}&start=09:00&end=10:00`, stu)).data;
  check('19th: no A101 (booking)', !av19.some(r => r.code === 'A101'), JSON.stringify(av19.map(r => r.code)));
  expect('missing end -> 400', await call('GET', `/rooms/available?date=${NEXT_MON}&start=09:00`, stu), 400);
  expect('start > end -> 400', await call('GET', `/rooms/available?date=${NEXT_MON}&start=10:00&end=09:00`, stu), 400);
  const avw = expect(
    'weekly Monday 10-11 min 35',
    await call('GET', '/rooms/available?day_of_week=Monday&start=10:00&end=11:00&min_capacity=35', tk),
    200
  );
  check(
    'weekly: only B203 (A101 Math, A102 Chem, TMP1 no capacity)',
    avw.length === 1 && avw[0].code === 'B203',
    JSON.stringify(avw.map(r => r.code))
  );

  console.log('--- 5.10 ตารางการใช้ห้อง ---');
  const s = expect('A101 schedule 19', await call('GET', `/rooms/A101/schedule?date=${MON}`, room), 200);
  const sch = s.schedule;
  check(
    'sorted by time, Math cancelled, 2 bookings, Bio regular',
    sch[0].start_time === '09:00' &&
      sch.some(x => x.title === 'คณิตศาสตร์พื้นฐาน' && x.cancelled === true) &&
      sch.filter(x => x.type === 'จองห้อง').length === 2 &&
      sch.some(x => x.title === 'ชีววิทยา' && x.cancelled === false),
    JSON.stringify(sch)
  );
  expect('academic_staff views', await call('GET', `/rooms/a101/schedule?date=${MON}`, staff), 200);
  expect('teacher views -> 403', await call('GET', `/rooms/A101/schedule?date=${MON}`, tk), 403);
  expect('Z999 -> 404', await call('GET', `/rooms/Z999/schedule?date=${MON}`, room), 404);
  expect('no date -> 400', await call('GET', '/rooms/A101/schedule', room), 400);

  console.log('--- 5.11 ลบ / ปิดใช้งาน ---');
  expect('delete A101 in use -> 409', await call('DELETE', '/rooms/1', room), 409);
  expect('delete B203 unused', await call('DELETE', '/rooms/3', room), 200);
  expect('deactivate A102', await call('PUT', '/rooms/2', room, { is_active: false }), 200);
  const av27 = (await call('GET', `/rooms/available?date=${NEXT_TUE}&start=09:00&end=10:00`, stu)).data;
  check('A102 hidden when inactive', !av27.some(r => r.code === 'A102'), JSON.stringify(av27.map(r => r.code)));
  expect(
    'course in inactive A102 -> 400',
    await call('POST', '/courses', tk, {
      course_name: 'ฟิสิกส์',
      day_of_week: 'Friday',
      start_time: '09:00',
      end_time: '10:00',
      room: 'A102'
    }),
    400
  );
  expect('reactivate A102', await call('PUT', '/rooms/2', room, { is_active: true }), 200);
  expect(
    'course in A102 now ok',
    await call('POST', '/courses', tk, {
      course_name: 'ฟิสิกส์',
      day_of_week: 'Friday',
      start_time: '09:00',
      end_time: '10:00',
      room: 'A102'
    }),
    200
  );

  console.log('--- ลบผู้ใช้ที่เคยจอง: การจองยังอยู่ ---');
  expect('admin deletes room_staff', await call('DELETE', '/admin/users/2', admin), 200);
  const after = (await call('GET', '/room-bookings', admin)).data;
  check(
    'bookings kept, booked_by NULL',
    after.some(b => b.id === bk1 && b.booked_by === null),
    JSON.stringify(after)
  );
  const s2 = (await call('GET', `/rooms/A101/schedule?date=${MON}`, admin)).data;
  check(
    'schedule still shows booking of deleted user',
    s2.schedule.filter(x => x.type === 'จองห้อง').length === 2,
    JSON.stringify(s2)
  );
  expect('old /staff/rooms gone -> 404', await call('GET', '/staff/rooms', admin), 404);

  done();
})();
