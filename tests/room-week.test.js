// ทดสอบตารางการใช้ห้องรายสัปดาห์ GET /rooms/weekly: ช่วงสัปดาห์ / คาบปกติ งด ย้าย / ชดเชย สอบ จอง / สิทธิ์
const { call, check, expect, done } = require('./helpers').suite();
const login = async (e, p) => (await call('POST', '/login', null, { email: e, password: p })).data?.token;

// วันของ "สัปดาห์หน้า" (จันทร์–อาทิตย์) ทั้งหมดเป็นวันในอนาคต งด/ชดเชย/สอบ/จองได้
const iso = d => d.toLocaleDateString('sv-SE');
const base = new Date();
base.setHours(0, 0, 0, 0);
base.setDate(base.getDate() - ((base.getDay() + 6) % 7) + 7); // จันทร์สัปดาห์หน้า
const dayOf = i => {
  const d = new Date(base);
  d.setDate(d.getDate() + i);
  return iso(d);
};
const [MON, TUE, WED, THU, FRI, , SUN] = [0, 1, 2, 3, 4, 5, 6].map(dayOf);
const NEXT_MON = dayOf(7);

(async () => {
  const admin = await login('admin@t.com', 'admin123');
  const mk = async (name, email, role) =>
    (await call('POST', '/admin/users', admin, { name, email, password: 'pass1234', role })).data.userId;
  await mk('ฝ่ายห้องเรียน ทดสอบ', 'room@t.com', 'room_staff');
  const t1id = await mk('อาจารย์หนึ่ง ทดสอบ', 't1@t.com', 'teacher');
  const t2id = await mk('อาจารย์สอง ทดสอบ', 't2@t.com', 'teacher');
  await mk('นักศึกษาหนึ่ง ทดสอบ', 's1@t.com', 'student');
  await mk('ฝ่ายวิชาการ ทดสอบ', 'aca@t.com', 'academic_staff');
  const room = await login('room@t.com', 'pass1234');
  const t1 = await login('t1@t.com', 'pass1234');
  const t2 = await login('t2@t.com', 'pass1234');
  const stu = await login('s1@t.com', 'pass1234');
  const aca = await login('aca@t.com', 'pass1234');

  await call('POST', '/rooms', room, { code: 'A101', building: 'อาคาร A', capacity: 40 });
  await call('POST', '/rooms', room, { code: 'B203', building: 'อาคาร B', capacity: 60 });
  await call('POST', '/rooms', room, { code: 'C301' }); // ห้องที่ไม่มีใครใช้

  const math = (
    await call('POST', '/courses', t1, {
      course_name: 'Math',
      day_of_week: 'Monday',
      start_time: '09:00',
      end_time: '11:00',
      room: 'A101'
    })
  ).data.courseId;
  const chem = (
    await call('POST', '/courses', t2, {
      course_name: 'Chem',
      day_of_week: 'Tuesday',
      start_time: '13:00',
      end_time: '15:00',
      room: 'b203' // พิมพ์ตัวเล็ก ระบบเก็บเป็นรหัสห้องจริง
    })
  ).data.courseId;

  console.log('--- เตรียมการเปลี่ยนแปลงในสัปดาห์หน้า ---');
  expect('T1 cancels Math on MON', await call('POST', `/courses/${math}/cancel-once`, t1, { cancel_date: MON }), 200);
  expect(
    'T2 moves Chem TUE -> WED 09-11 A101',
    await call('POST', `/courses/${chem}/move-once`, t2, {
      original_date: TUE,
      new_date: WED,
      start_time: '09:00',
      end_time: '11:00',
      room: 'A101'
    }),
    200
  );
  expect(
    'T1 exam Math THU 13-14 B203',
    await call('POST', `/courses/${math}/exams`, t1, {
      exam_date: THU,
      start_time: '13:00',
      end_time: '14:00',
      room: 'B203'
    }),
    200
  );
  expect(
    'room staff books A101 FRI 10-11',
    await call('POST', '/room-bookings', room, {
      room_code: 'A101',
      booking_date: FRI,
      start_time: '10:00',
      end_time: '11:00',
      purpose: 'ประชุมภาควิชา'
    }),
    200
  );

  console.log('--- สิทธิ์ ---');
  expect('no token -> 401', await call('GET', `/rooms/weekly?date=${WED}`, null), 401);
  expect('student -> 403', await call('GET', `/rooms/weekly?date=${WED}`, stu), 403);
  expect('bad date -> 400', await call('GET', '/rooms/weekly?date=2026-02-30', t1), 400);
  expect('academic staff -> 200', await call('GET', `/rooms/weekly?date=${WED}`, aca), 200);
  expect('room staff -> 200', await call('GET', `/rooms/weekly?date=${WED}`, room), 200);

  console.log('--- ช่วงสัปดาห์ ---');
  const w = expect('teacher views next week (by a Wednesday)', await call('GET', `/rooms/weekly?date=${WED}`, t1), 200);
  check('week starts Monday', w?.from === MON && w?.to === SUN, `${w?.from} – ${w?.to}`);
  check(
    '7 days Monday..Sunday',
    w?.days.length === 7 && w.days[0].day_of_week === 'Monday' && w.days[6].day_of_week === 'Sunday'
  );
  check(
    'all rooms listed (incl. unused C301)',
    ['A101', 'B203', 'C301'].every(c => w?.rooms.some(r => r.code === c)),
    JSON.stringify(w?.rooms)
  );
  const byDate = await call('GET', `/rooms/weekly?date=${SUN}`, t1);
  check('any day of the week gives the same week', byDate.data?.from === MON);
  const now = (await call('GET', '/rooms/weekly', t1)).data;
  check('no date = this week', now && now.from < MON && now.to < MON, JSON.stringify([now?.from, now?.to]));

  console.log('--- รายการในสัปดาห์ ---');
  const find = (date, type, title) => w?.items.find(x => x.date === date && x.type === type && x.title === title);
  const mathMon = find(MON, 'เรียนปกติ', 'Math');
  check(
    'Math MON in A101 shown as cancelled (room free)',
    mathMon?.room === 'A101' && mathMon.cancelled && !mathMon.moved,
    JSON.stringify(mathMon)
  );
  check('owner_id = course teacher', mathMon?.owner_id === t1id, JSON.stringify(mathMon));
  const chemTue = find(TUE, 'เรียนปกติ', 'Chem');
  check(
    'Chem TUE in B203 cancelled + moved',
    chemTue?.room === 'B203' && chemTue.cancelled && chemTue.moved,
    JSON.stringify(chemTue)
  );
  const makeup = find(WED, 'สอนชดเชย', 'Chem');
  check(
    'makeup Chem WED 09-11 in A101',
    makeup?.room === 'A101' && makeup.start_time === '09:00' && makeup.owner_id === t2id,
    JSON.stringify(makeup)
  );
  check('exam Math THU in B203', find(THU, 'สอบ', 'Math')?.room === 'B203');
  const booking = find(FRI, 'จองห้อง', 'ประชุมภาควิชา');
  check(
    'booking FRI in A101 by room staff',
    booking?.room === 'A101' && booking.by === 'ฝ่ายห้องเรียน ทดสอบ',
    JSON.stringify(booking)
  );
  check('Math only on Mondays', w?.items.filter(x => x.title === 'Math' && x.type === 'เรียนปกติ').length === 1);
  check(
    'items sorted by room then date',
    w?.items.every(
      (x, i, a) => i === 0 || a[i - 1].room < x.room || (a[i - 1].room === x.room && a[i - 1].date <= x.date)
    )
  );

  const next = (await call('GET', `/rooms/weekly?date=${NEXT_MON}`, t1)).data;
  const mathNext = next?.items.find(x => x.title === 'Math' && x.type === 'เรียนปกติ');
  check(
    'week after: Math back to normal',
    mathNext?.date === NEXT_MON && !mathNext.cancelled,
    JSON.stringify(mathNext)
  );
  check(
    'week after: no makeup/exam/booking',
    next?.items.every(x => x.type === 'เรียนปกติ')
  );

  console.log('--- ยกเลิกการจองแล้วหายจากตาราง ---');
  const bk = (await call('GET', `/room-bookings?date=${FRI}`, room)).data?.[0];
  await call('PATCH', `/room-bookings/${bk?.id}/cancel`, room);
  const w2 = (await call('GET', `/rooms/weekly?date=${WED}`, t1)).data;
  check('cancelled booking not shown', !w2?.items.some(x => x.type === 'จองห้อง'));

  done();
})();
