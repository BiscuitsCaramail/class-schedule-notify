// ทดสอบ 2 บัค (10 ต.ค. 2569)
// 1) งด/ชดเชย/สอบ/ยกเลิก/เปลี่ยนห้อง แจ้งเฉพาะนักศึกษา — ผู้สอนอีกคนของวิชา (เจ้าของ/ผู้สอนร่วม) ไม่รู้
//    แก้: แจ้งผู้สอนทุกคนของวิชาด้วย ยกเว้นคนที่กดเอง
// 2) เจ้าหน้าที่วิชาการสร้างวิชาให้อาจารย์ที่ยังรออนุมัติ (pending) ได้ — ต้องเป็นอาจารย์ที่ใช้งานได้เท่านั้น
const { call, check, expect, done } = require('./helpers').suite();
const { registerVerified } = require('./helpers');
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
  SAT1 = day(6);

(async () => {
  const admin = await login('admin@t.com', 'admin123');
  const mk = (name, email, role) => call('POST', '/admin/users', admin, { name, email, password: 'pass1234', role });
  await mk('อาจารย์เจ้าของ ทดสอบ', 'owner@t.com', 'teacher');
  await mk('อาจารย์ร่วม ทดสอบ', 'co@t.com', 'teacher');
  await mk('ฝ่ายวิชาการ ทดสอบ', 'aca@t.com', 'academic_staff');
  await mk('ห้องเรียน ทดสอบ', 'room@t.com', 'room_staff');
  await registerVerified(call, { name: 'นักศึกษา ทดสอบ', email: 's@t.com', password: 'pass1234', role: 'student' });
  const owner = await login('owner@t.com', 'pass1234');
  const co = await login('co@t.com', 'pass1234');
  const aca = await login('aca@t.com', 'pass1234');
  const roomStaff = await login('room@t.com', 'pass1234');
  const stu = await login('s@t.com', 'pass1234');
  const coId = (await call('GET', '/teachers', aca)).data.find(t => t.name === 'อาจารย์ร่วม ทดสอบ').id;
  await call('POST', '/rooms', roomStaff, { code: 'R1', capacity: 30 });
  await call('POST', '/rooms', roomStaff, { code: 'R2', capacity: 30 });

  // วิชาของเจ้าของ (จันทร์ 09-11 ห้อง R1) + ผู้สอนร่วม + นักศึกษา 1 คน
  const courseId = (
    await call('POST', '/courses', owner, {
      course_name: 'Networks',
      day_of_week: 'Monday',
      start_time: '09:00',
      end_time: '11:00',
      room: 'R1'
    })
  ).data.courseId;
  expect('add co-teacher', await call('POST', `/courses/${courseId}/teachers`, owner, { teacher_id: coId }), 200);
  expect('student enrolls', await call('POST', '/enroll', stu, { course_id: courseId }), 200);

  // นับการแจ้งเตือนใหม่ของแต่ละคนหลังแต่ละการกระทำ
  const count = async tk => (await call('GET', '/notifications/me', tk)).data.length;
  const snapshot = async () => ({ owner: await count(owner), co: await count(co), stu: await count(stu) });
  const diff = async (label, before, expected) => {
    const after = await snapshot();
    const got = { owner: after.owner - before.owner, co: after.co - before.co, stu: after.stu - before.stu };
    check(label, JSON.stringify(got) === JSON.stringify(expected), `ได้ ${JSON.stringify(got)}`);
  };

  // ---- 1) เจ้าของงดเรียน -> ผู้สอนร่วม + นักศึกษาได้แจ้ง เจ้าของ (คนกด) ไม่ได้ ----
  let b = await snapshot();
  const cancel = await call('POST', `/courses/${courseId}/cancel-once`, owner, { cancel_date: MON1, reason: 'ประชุม' });
  expect('owner cancels once', cancel, 200);
  await diff('cancel-once: co-teacher + student notified, actor not', b, { owner: 0, co: 1, stu: 1 });

  // ---- ผู้สอนร่วมยกเลิกการงด -> เจ้าของ + นักศึกษาได้แจ้ง ----
  const cancels = (await call('GET', '/teacher/schedule-changes', co)).data.cancels;
  b = await snapshot();
  expect(
    'co-teacher undoes cancel',
    await call('DELETE', `/courses/${courseId}/cancel-once/${cancels[0].id}`, co),
    200
  );
  await diff('undo cancel: owner + student notified, actor not', b, { owner: 1, co: 0, stu: 1 });

  // ---- ผู้สอนร่วมสอนชดเชย -> เจ้าของ + นักศึกษา ----
  b = await snapshot();
  expect(
    'co-teacher moves class',
    await call('POST', `/courses/${courseId}/move-once`, co, {
      original_date: MON2,
      new_date: SAT1,
      start_time: '09:00',
      end_time: '11:00'
    }),
    200
  );
  await diff('move-once: owner + student notified, actor not', b, { owner: 1, co: 0, stu: 1 });

  // ---- เจ้าของยกเลิกคาบชดเชย -> ผู้สอนร่วม + นักศึกษา ----
  const makeups = (await call('GET', '/teacher/schedule-changes', owner)).data.makeups;
  b = await snapshot();
  expect('owner undoes makeup', await call('DELETE', `/courses/${courseId}/makeup/${makeups[0].id}`, owner), 200);
  await diff('undo makeup: co-teacher + student notified, actor not', b, { owner: 0, co: 1, stu: 1 });

  // ---- เจ้าของจัดสอบ / ยกเลิกสอบ -> ผู้สอนร่วม + นักศึกษา ----
  b = await snapshot();
  const exam = await call('POST', `/courses/${courseId}/exams`, owner, {
    exam_date: MON3,
    start_time: '13:00',
    end_time: '15:00'
  });
  expect('owner adds exam', exam, 200);
  await diff('add exam: co-teacher + student notified, actor not', b, { owner: 0, co: 1, stu: 1 });
  b = await snapshot();
  expect('owner cancels exam', await call('DELETE', `/courses/${courseId}/exams/${exam.data.examId}`, owner), 200);
  await diff('cancel exam: co-teacher + student notified, actor not', b, { owner: 0, co: 1, stu: 1 });

  // ---- ผู้สอนร่วมเปลี่ยนห้อง -> เจ้าของ + นักศึกษา ----
  b = await snapshot();
  expect('co-teacher changes room', await call('PATCH', `/courses/${courseId}/room`, co, { room: 'R2' }), 200);
  await diff('change room: owner + student notified, actor not', b, { owner: 1, co: 0, stu: 1 });

  // ---- เจ้าหน้าที่เปลี่ยนห้อง -> ผู้สอนทั้งสองคน + นักศึกษา ----
  b = await snapshot();
  expect('staff changes room', await call('PATCH', `/courses/${courseId}/room`, aca, { room: 'R1' }), 200);
  await diff('staff change room: both teachers + student notified', b, { owner: 1, co: 1, stu: 1 });

  // ---- 2) สร้างวิชาให้อาจารย์ที่ยังรออนุมัติ -> ไม่ได้ ----
  // สมัครเองเป็นอาจารย์ = pending (รอแอดมินอนุมัติ)
  const pendingId = (
    await call('POST', '/register', null, {
      name: 'อาจารย์รอ อนุมัติ',
      email: 'pending@t.com',
      password: 'pass1234',
      role: 'teacher'
    })
  ).data.userId;
  const forPending = await call('POST', '/courses', aca, {
    course_name: 'ForPending',
    teacher_id: pendingId,
    day_of_week: 'Tuesday',
    start_time: '09:00',
    end_time: '10:00'
  });
  check(
    'staff cannot create course for PENDING teacher -> 400 Thai message',
    forPending.status === 400 && /อนุมัติ/.test(forPending.data?.error || ''),
    JSON.stringify(forPending.data)
  );
  const forActive = await call('POST', '/courses', aca, {
    course_name: 'ForActive',
    teacher_id: coId,
    day_of_week: 'Tuesday',
    start_time: '09:00',
    end_time: '10:00'
  });
  expect('staff creates course for ACTIVE teacher -> 200', forActive, 200);

  done();
})();
