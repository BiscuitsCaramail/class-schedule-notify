// บัค: ย้ายคาบไปช่องที่ว่างเพราะคาบเดิมถูกงด/ย้ายออกไปแล้ว -> ระบบยังบอกว่าชน
const { call, expect, done } = require('./helpers').suite();
const { registerVerified } = require('./helpers');
// + กลับด้าน: ย้าย/จัดสอบทับคาบชดเชยหรือสอบอื่นได้ (ควรถูกบล็อก)
const login = async (e, p) => (await call('POST', '/login', null, { email: e, password: p })).data?.token;

// วันในอนาคต: dow 1=จันทร์ ... (สัปดาห์ถัดไป + w)
const iso = d => d.toLocaleDateString('sv-SE');
const base = new Date();
base.setHours(0, 0, 0, 0);
const day = (dow, w = 0) => {
  const d = new Date(base);
  d.setDate(d.getDate() + 1 + ((dow - d.getDay() + 6) % 7) + 7 * w);
  return iso(d);
};
const MON1 = day(1),
  MON2 = day(1, 1),
  MON3 = day(1, 2),
  WED1 = day(3),
  THU1 = day(4),
  FRI1 = day(5);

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
  await registerVerified(call, {
    name: 'นักศึกษาหนึ่ง ทดสอบ',
    email: 's1@t.com',
    password: 'pass1234',
    role: 'student'
  });
  const t1 = await login('t1@t.com', 'pass1234'),
    t2 = await login('t2@t.com', 'pass1234'),
    s1 = await login('s1@t.com', 'pass1234');

  const mk = async (tk, body) => (await call('POST', '/courses', tk, body)).data.courseId;
  const math = await mk(t1, { course_name: 'Math', day_of_week: 'Monday', start_time: '09:00', end_time: '11:00' });
  const phys = await mk(t1, { course_name: 'Phys', day_of_week: 'Wednesday', start_time: '13:00', end_time: '15:00' });
  const chem = await mk(t2, { course_name: 'Chem', day_of_week: 'Tuesday', start_time: '09:00', end_time: '11:00' });
  for (const c of [math, phys, chem]) await call('POST', '/enroll', s1, { course_id: c });

  // Phys พุธหน้า ย้ายไปพฤหัส 09-11  -> ช่องพุธ 13-15 ว่าง
  expect(
    `Phys ${WED1} -> ${THU1} 09-11`,
    await call('POST', `/courses/${phys}/move-once`, t1, {
      original_date: WED1,
      new_date: THU1,
      start_time: '09:00',
      end_time: '11:00'
    }),
    200
  );

  console.log('--- บัคที่ผู้ใช้เจอ: ย้ายไปช่องที่ว่างแล้ว ---');
  expect(
    `Math ${MON1} -> ${WED1} 13-15 (Phys moved away) -> allowed`,
    await call('POST', `/courses/${math}/move-once`, t1, {
      original_date: MON1,
      new_date: WED1,
      start_time: '13:00',
      end_time: '15:00'
    }),
    200
  );

  console.log('--- ต้องบล็อก: ทับคาบชดเชย / สอบ ที่มีอยู่ ---');
  const r1 = expect(
    `Math ${MON2} -> ${THU1} 10-12 (overlaps teacher's Phys makeup) -> 409`,
    await call('POST', `/courses/${math}/move-once`, t1, {
      original_date: MON2,
      new_date: THU1,
      start_time: '10:00',
      end_time: '12:00'
    }),
    409
  );
  console.log('   message:', r1?.error);

  // Chem (T2) สอบศุกร์หน้า 13-15 -> S1 ไม่ว่าง
  expect(
    'Chem exam Fri 13-15',
    await call('POST', `/courses/${chem}/exams`, t2, { exam_date: FRI1, start_time: '13:00', end_time: '15:00' }),
    200
  );
  const r2 = expect(
    `Math ${MON2} -> ${FRI1} 14-16 (S1 has Chem exam) -> 409`,
    await call('POST', `/courses/${math}/move-once`, t1, {
      original_date: MON2,
      new_date: FRI1,
      start_time: '14:00',
      end_time: '16:00'
    }),
    409
  );
  console.log('   conflicts:', JSON.stringify(r2?.conflicts));

  console.log('--- สอบ: ช่องที่ว่างเพราะงดเรียน -> จัดสอบได้, ทับคาบชดเชย -> ไม่ได้ ---');
  // Chem อังคารหน้า งดเรียน -> จัดสอบ Phys ทับช่อง Chem ได้
  const TUE1 = day(2);
  expect('Chem cancel Tue', await call('POST', `/courses/${chem}/cancel-once`, t2, { cancel_date: TUE1 }), 200);
  expect(
    `Phys exam ${TUE1} 09-10 (Chem cancelled that day) -> allowed`,
    await call('POST', `/courses/${phys}/exams`, t1, { exam_date: TUE1, start_time: '09:00', end_time: '10:00' }),
    200
  );
  expect(
    `Chem exam ${THU1} 09:30-10:30 (S1 has Phys makeup) -> 409`,
    await call('POST', `/courses/${chem}/exams`, t2, { exam_date: THU1, start_time: '09:30', end_time: '10:30' }),
    409
  );
  expect(
    `Phys exam ${THU1} 10-11 (teacher T1 has own Phys makeup) -> 409`,
    await call('POST', `/courses/${phys}/exams`, t1, { exam_date: THU1, start_time: '10:00', end_time: '11:00' }),
    409
  );

  console.log('--- ยกเลิกงด: กลับมาเรียนไม่ได้ถ้าช่วงนั้นถูกใช้ไปแล้ว ---');
  // Math จันทร์ที่ 3 งด -> T1 ย้าย Phys(พุธ 3 สัปดาห์หน้า) มาลงจันทร์นั้น 09-11 -> ยกเลิกการงด Math ต้องไม่ได้
  const WED3 = day(3, 2);
  expect(`Math cancel ${MON3}`, await call('POST', `/courses/${math}/cancel-once`, t1, { cancel_date: MON3 }), 200);
  expect(
    `Phys ${WED3} -> ${MON3} 09-11 (Math cancelled) -> allowed`,
    await call('POST', `/courses/${phys}/move-once`, t1, {
      original_date: WED3,
      new_date: MON3,
      start_time: '09:00',
      end_time: '11:00'
    }),
    200
  );
  const cancels = (await call('GET', '/teacher/schedule-changes', t1)).data.cancels;
  const mathCancel = cancels.find(c => c.course_id === math && c.cancel_date === MON3);
  expect(
    'undo Math cancel now -> 409 (slot used by Phys makeup)',
    await call('DELETE', `/courses/${math}/cancel-once/${mathCancel.id}`, t1),
    409
  );

  done();
})();
