// ทดสอบการปรับ UX จากการรีวิวงานออกแบบ (15 ต.ค. 2569)
// 1) ข้อความ error/แจ้งเตือนเป็นวันที่และชื่อวันภาษาไทย (เดิมหลุด 2026-10-22 / Thursday)
// 2) งดเรียน/ชดเชย/สอบ ตอบจำนวนผู้รับแจ้ง + cancelId (หน้าเว็บมีปุ่ม "เลิกงด")
// 3) งดไว้แล้วอยากสอนชดเชย: move-once + convert_cancel (เดิมต้องเลิกงดก่อน = แจ้งนักศึกษา 2 รอบ)
// 4) การแจ้งเตือน: ประเภท + วันที่ที่มีผล + ยังไม่อ่าน/อ่านแล้ว (ไม่ลง audit log)
// 5) ผู้สอนไม่ว่างหลายคน = รายงานครบทุกคน · นักศึกษาที่ชนมีรหัสวิชาให้จัดกลุ่ม
// 6) ฟังก์ชันหน้าเว็บ: จัดกลุ่มรายการที่ชน, จำนวนผู้รับ, วันนี้ตามเวลาไทย, สีวิชาไม่ซ้ำ, คาบถัดไป
// รอบ 2 (16 ต.ค.): ข้อความขึ้นต้นด้วยสิ่งที่เกิด · คาบวันนี้ที่สอนจบแล้วงดไม่ได้ · slot มีรหัสวิชา · แถบช่วงว่าง
const { call, check, expect, done } = require('./helpers').suite();
const { registerVerified } = require('./helpers');
const { importFrontend } = require('./frontend');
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
  TUE1 = day(2),
  WED1 = day(3),
  THU1 = day(4),
  SAT1 = day(6);
const ISO_DATE = /\d{4}-\d{2}-\d{2}/;
const EN_DAY = /Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday/;

(async () => {
  const admin = await login('admin@t.com', 'admin123');
  const mk = (name, email, role) => call('POST', '/admin/users', admin, { name, email, password: 'pass1234', role });
  await mk('อาจารย์เจ้าของ ทดสอบ', 'own@t.com', 'teacher');
  await mk('อาจารย์ร่วม ทดสอบ', 'co@t.com', 'teacher');
  await mk('อาจารย์อื่น ทดสอบ', 'other@t.com', 'teacher');
  await mk('ฝ่ายวิชาการ ทดสอบ', 'aca@t.com', 'academic_staff');
  await mk('ผู้ดูแล ทดสอบ', 'sys@t.com', 'system_admin');
  await registerVerified(call, {
    name: 'นักศึกษาหนึ่ง ทดสอบ',
    email: 's1@t.com',
    password: 'pass1234',
    role: 'student'
  });
  await registerVerified(call, { name: 'นักศึกษาสอง ทดสอบ', email: 's2@t.com', password: 'pass1234', role: 'student' });
  const own = await login('own@t.com', 'pass1234');
  const co = await login('co@t.com', 'pass1234');
  const other = await login('other@t.com', 'pass1234');
  const aca = await login('aca@t.com', 'pass1234');
  const sys = await login('sys@t.com', 'pass1234');
  const s1 = await login('s1@t.com', 'pass1234');
  const s2 = await login('s2@t.com', 'pass1234');
  const teacherId = async name => (await call('GET', '/teachers', aca)).data.find(t => t.name === name).id;
  const coId = await teacherId('อาจารย์ร่วม ทดสอบ');
  const ownId = await teacherId('อาจารย์เจ้าของ ทดสอบ');

  const course = async (tk, name, dow, start, end) =>
    (
      await call('POST', '/courses', tk, {
        course_name: name,
        day_of_week: dow,
        start_time: start,
        end_time: end
      })
    ).data.courseId;

  // Net: จันทร์ 09-11 (เจ้าของ + ผู้สอนร่วม) · นักศึกษา 2 คน
  const net = await course(own, 'Net', 'Monday', '09:00', '11:00');
  expect('add co-teacher', await call('POST', `/courses/${net}/teachers`, own, { teacher_id: coId }), 200);
  expect('s1 enrolls Net', await call('POST', '/enroll', s1, { course_id: net }), 200);
  expect('s2 enrolls Net', await call('POST', '/enroll', s2, { course_id: net }), 200);
  // Bio (อาจารย์อื่น) พุธ 13-15 — นักศึกษาทั้งสองคนลง ใช้ทดสอบนักศึกษาชน
  const bio = await course(other, 'Bio', 'Wednesday', '13:00', '15:00');
  expect('s1 enrolls Bio', await call('POST', '/enroll', s1, { course_id: bio }), 200);
  expect('s2 enrolls Bio', await call('POST', '/enroll', s2, { course_id: bio }), 200);
  // เจ้าของสอน Algo อังคาร 09-11 · ผู้สอนร่วมสอน Chem อังคาร 09-11 — ใช้ทดสอบผู้สอนไม่ว่างทั้งสองคน
  await course(own, 'Algo', 'Tuesday', '09:00', '11:00');
  await course(co, 'Chem', 'Tuesday', '09:00', '11:00');

  // ---- จำนวนนักศึกษา/ผู้สอนในรายการวิชา (หน้าเว็บบอกก่อนกดว่าจะแจ้งกี่คน) ----
  const mine = (await call('GET', `/courses/teacher/${ownId}`, own)).data;
  const netRow = mine.find(c => c.id === net);
  check(
    'teacher course list has student_count + teacher_count',
    netRow?.student_count === 2 && netRow?.teacher_count === 2,
    JSON.stringify(netRow)
  );
  const allRow = (await call('GET', '/courses', aca)).data.find(c => c.id === net);
  check('GET /courses has student_count too', allRow?.student_count === 2, JSON.stringify(allRow));

  // ---- 1) ข้อความเป็นภาษาไทย ----
  const wrongDay = await call('POST', `/courses/${net}/cancel-once`, own, { cancel_date: TUE1 });
  check(
    'wrong weekday error is Thai (no ISO date / English day)',
    wrongDay.status === 400 &&
      wrongDay.data.error.includes('วันจันทร์') &&
      !ISO_DATE.test(wrongDay.data.error) &&
      !EN_DAY.test(wrongDay.data.error),
    wrongDay.data?.error
  );

  // ---- 2) งดเรียน: จำนวนผู้รับ + cancelId ----
  const cancel = await call('POST', `/courses/${net}/cancel-once`, own, { cancel_date: MON1, reason: 'ประชุม' });
  expect('cancel-once', cancel, 200);
  check(
    'cancel-once returns notified counts (2 students, 1 other teacher) + cancelId',
    cancel.data.notified?.students === 2 && cancel.data.notified?.teachers === 1 && cancel.data.cancelId > 0,
    JSON.stringify(cancel.data)
  );
  check('cancel-once message has no ISO date', !ISO_DATE.test(cancel.data.message), cancel.data.message);
  const again = await call('POST', `/courses/${net}/cancel-once`, own, { cancel_date: MON1 });
  check(
    'cancel twice -> Thai message about that date (not "วันนี้")',
    again.status === 400 && !again.data.error.startsWith('วันนี้') && !ISO_DATE.test(again.data.error),
    again.data?.error
  );

  // ---- 4) การแจ้งเตือน: ประเภท + วันที่ + ยังไม่อ่าน ----
  const unread1 = await call('GET', '/notifications/unread-count', s1);
  check(
    'student has 1 unread after cancel',
    unread1.status === 200 && unread1.data.count === 1,
    JSON.stringify(unread1.data)
  );
  const notes1 = (await call('GET', '/notifications/me', s1)).data;
  check(
    'cancel notification has kind=cancel, ref_date, Thai date in text',
    notes1[0].kind === 'cancel' &&
      notes1[0].ref_date === MON1 &&
      notes1[0].read_at === null &&
      !ISO_DATE.test(notes1[0].message),
    JSON.stringify(notes1[0])
  );
  check(
    'notification starts with what happened (no "แจ้งเตือน:" prefix) + no "สัปดาห์หน้า"',
    notes1[0].message.startsWith('งดเรียน: วิชา "Net"') &&
      notes1[0].message.includes('คาบถัดไปเรียนตามปกติ') &&
      !notes1[0].message.includes('สัปดาห์หน้า'),
    notes1[0].message
  );
  expect('mark notifications read', await call('POST', '/notifications/read', s1), 200);
  check('unread count -> 0 after read', (await call('GET', '/notifications/unread-count', s1)).data.count === 0);
  check(
    'read only affects own notifications (s2 still unread)',
    (await call('GET', '/notifications/unread-count', s2)).data.count === 1
  );
  check('notifications/read needs login', (await call('POST', '/notifications/read')).status === 401);
  const logs = (await call('GET', '/audit-logs?limit=500', admin)).data.logs;
  check(
    'marking read is not written to audit log',
    !logs.some(l => l.path === '/notifications/read'),
    JSON.stringify(logs.filter(l => l.path === '/notifications/read'))
  );

  // ---- 3) งดไว้แล้ว -> เปลี่ยนเป็นสอนชดเชย ----
  const plain = await call('POST', `/courses/${net}/move-once`, own, {
    original_date: MON1,
    new_date: SAT1,
    start_time: '09:00',
    end_time: '11:00'
  });
  check(
    'move-once on cancelled date without convert -> 400 with hint',
    plain.status === 400 && plain.data.error.includes('สอนชดเชยคาบนี้'),
    plain.data?.error
  );
  const notConvertible = await call('POST', `/courses/${net}/move-once`, own, {
    original_date: MON2,
    new_date: SAT1,
    start_time: '09:00',
    end_time: '11:00',
    convert_cancel: true
  });
  check('convert on a date that was not cancelled -> 400', notConvertible.status === 400, notConvertible.data?.error);

  const s2Before = (await call('GET', '/notifications/me', s2)).data.length;
  const converted = await call('POST', `/courses/${net}/move-once`, co, {
    original_date: MON1,
    new_date: SAT1,
    start_time: '09:00',
    end_time: '11:00',
    convert_cancel: true
  });
  expect('co-teacher converts cancelled class into a makeup', converted, 200);
  check(
    'convert returns notified counts',
    converted.data.notified?.students === 2 && converted.data.notified?.teachers === 1,
    JSON.stringify(converted.data)
  );
  const changes = (await call('GET', '/teacher/schedule-changes', own)).data;
  check(
    'one cancel row (kept) + one makeup for that date',
    changes.cancels.filter(c => c.course_id === net && c.cancel_date === MON1).length === 1 &&
      changes.makeups.some(m => m.course_id === net && m.original_date === MON1 && m.new_date === SAT1),
    JSON.stringify(changes)
  );
  check(
    'makeup keeps the original cancel reason',
    changes.makeups.find(m => m.original_date === MON1)?.reason === 'ประชุม',
    JSON.stringify(changes.makeups)
  );
  const s2Notes = (await call('GET', '/notifications/me', s2)).data;
  check(
    'students get exactly one makeup notification (kind=makeup, ref_date=new date)',
    s2Notes.length === s2Before + 1 && s2Notes[0].kind === 'makeup' && s2Notes[0].ref_date === SAT1,
    JSON.stringify(s2Notes[0])
  );
  const twice = await call('POST', `/courses/${net}/move-once`, own, {
    original_date: MON1,
    new_date: SAT1,
    start_time: '13:00',
    end_time: '15:00',
    convert_cancel: true
  });
  check('convert again (already has makeup) -> 400', twice.status === 400, twice.data?.error);

  // ยกเลิกฉุกเฉินแล้วอาจารย์เปลี่ยนเป็นชดเชยเองไม่ได้ (เหมือนเลิกงดเองไม่ได้)
  expect(
    'system_admin emergency-cancels MON2',
    await call('POST', `/staff/courses/${net}/emergency-cancel`, sys, {
      cancel_date: MON2,
      reason: 'อาจารย์ป่วยกะทันหัน ติดต่อไม่ได้'
    }),
    200
  );
  const emergencyConvert = await call('POST', `/courses/${net}/move-once`, own, {
    original_date: MON2,
    new_date: SAT1,
    start_time: '13:00',
    end_time: '15:00',
    convert_cancel: true
  });
  check('convert emergency cancel -> 403', emergencyConvert.status === 403, emergencyConvert.data?.error);

  // ---- 5) ผู้สอนไม่ว่างทั้งสองคน -> รายงานครบ ----
  const exNet = await call('POST', `/courses/${net}/exams`, own, {
    exam_date: TUE1,
    start_time: '09:00',
    end_time: '10:00'
  });
  check(
    'both teachers busy -> 409 lists 2 teacherConflicts',
    exNet.status === 409 && exNet.data.teacherConflicts?.length === 2,
    JSON.stringify(exNet.data)
  );
  check(
    'teacher clash text is Thai (no ISO date / English day)',
    !ISO_DATE.test(exNet.data.error) && !EN_DAY.test(exNet.data.error),
    exNet.data?.error
  );

  // นักศึกษาชนกับ Bio (พุธ 13-15) -> conflicts มีรหัสวิชา + เวลาเป็นภาษาไทย
  const exBio = await call('POST', `/courses/${net}/exams`, own, {
    exam_date: WED1,
    start_time: '13:00',
    end_time: '14:00'
  });
  check(
    'student clash: 2 conflicts with course id + Thai "when"',
    exBio.status === 409 &&
      exBio.data.conflicts?.length === 2 &&
      exBio.data.conflicts.every(c => c.conflictCourseId === bio && c.conflictTime.startsWith('ทุกวันพุธ')),
    JSON.stringify(exBio.data)
  );
  check('student clash error says how many students', exBio.data.error.includes('2 คน'), exBio.data?.error);
  check(
    'clash response carries slot + studentId (หน้าเว็บเปิดตารางนักศึกษาที่ชนได้)',
    exBio.data.slot?.date === WED1 &&
      exBio.data.slot?.start_time === '13:00' &&
      exBio.data.slot?.course_id === net &&
      exBio.data.conflicts.every(c => Number.isInteger(c.studentId)),
    JSON.stringify(exBio.data)
  );
  const s1Id = exBio.data.conflicts[0].studentId;
  check(
    'teacher can open a clashing student timetable',
    (await call('GET', `/schedule/student/${s1Id}`, own)).status === 200
  );

  // ---- ช่วงที่ไม่ว่าง (ระบายช่องตอนลากคาบ) ----
  // ช่วง 7 วันเริ่มจากวันที่ส่งมา — ขอแยกช่วงของอังคารและพุธ (ลำดับของสองวันนี้ขึ้นกับวันที่รันทดสอบ)
  const busy = await call('GET', `/courses/${net}/busy?week=${TUE1}`, own);
  expect('GET busy slots (7 days from week)', busy, 200);
  const busyWed = (await call('GET', `/courses/${net}/busy?week=${WED1}`, own)).data;
  const at = (rows, date, who) => rows.filter(b => b.date === date && b.who === who);
  check(
    'busy: both teachers busy on Tuesday (Algo + Chem)',
    at(busy.data, TUE1, 'teacher').length === 2 &&
      at(busy.data, TUE1, 'teacher').every(b => b.count === 1 && b.start === '09:00'),
    JSON.stringify(busy.data)
  );
  check(
    'busy: 2 students busy Wednesday 13-15 (Bio)',
    at(busyWed, WED1, 'student').some(b => b.course_name === 'Bio' && b.count === 2 && b.end === '15:00'),
    JSON.stringify(busyWed)
  );
  // คาบปกติของ Net (จันทร์ 09-11) ต้องไม่ถูกนับ: ดูช่วงที่เริ่มที่ MON2 (จันทร์ที่ไม่ได้งด ช่วงนี้มีคาบปกติของ Net แน่นอน)
  // ห้ามเช็คทั้งช่วงอังคาร/พุธ แบบ "ไม่มี Net 09-11 เลย" — Net มีคาบชดเชยของตัวเองวันเสาร์ (SAT1) ซึ่งนับเป็นไม่ว่างตามปกติ
  // และ SAT1 ตกอยู่ในช่วง 7 วันนั้นเฉพาะวันที่รันทดสอบเป็นเสาร์/อาทิตย์/จันทร์ (เดิมเช็คแบบนั้นแล้วล้มตามวันที่รัน)
  const busyMon = (await call('GET', `/courses/${net}/busy?week=${MON2}`, own)).data;
  check(
    "busy: course's own regular class is not counted",
    busyMon.some(b => b.course_name === 'Algo') && !busyMon.some(b => b.course_name === 'Net' && b.date === MON2),
    JSON.stringify(busyMon)
  );
  check(
    "busy: course's own makeup counts as busy (dated items are not skipped)",
    (await call('GET', `/courses/${net}/busy?week=${SAT1}`, own)).data.some(
      b => b.course_name === 'Net' && b.date === SAT1 && b.start === '09:00' && b.end === '11:00' && b.who === 'student'
    )
  );
  check(
    'busy: no student names leak',
    busy.data.every(b => !('names' in b) && !('studentName' in b))
  );
  check('busy: bad week -> 400', (await call('GET', `/courses/${net}/busy?week=abc`, own)).status === 400);
  check('busy: student -> 403', (await call('GET', `/courses/${net}/busy?week=${TUE1}`, s1)).status === 403);
  check(
    'busy: teacher of another course -> 403',
    (await call('GET', `/courses/${net}/busy?week=${TUE1}`, other)).status === 403
  );

  // ---- ห้องว่าง: ไม่นับคาบปกติของวิชาตัวเอง (exclude_course_id) ----
  expect('admin adds room R1', await call('POST', '/rooms', admin, { code: 'R1', capacity: 40 }), 200);
  const lab = (
    await call('POST', '/courses', other, {
      course_name: 'Lab',
      day_of_week: 'Thursday',
      start_time: '13:00',
      end_time: '15:00',
      room: 'R1'
    })
  ).data.courseId;
  const freeQ = extra => `/rooms/available?date=${THU1}&start=13:00&end=14:00${extra}`;
  const codes = r => (r.data || []).map(x => x.code);
  check('R1 busy during Lab', !codes(await call('GET', freeQ(''), other)).includes('R1'));
  check(
    'R1 free when excluding Lab itself',
    codes(await call('GET', freeQ(`&exclude_course_id=${lab}`), other)).includes('R1')
  );
  check('exclude_course_id must be an id', (await call('GET', freeQ('&exclude_course_id=x'), other)).status === 400);

  // สอบที่ไม่ชน -> จำนวนผู้รับ
  const exOk = await call('POST', `/courses/${net}/exams`, own, {
    exam_date: SAT1,
    start_time: '13:00',
    end_time: '14:00'
  });
  expect('exam on free slot', exOk, 200);
  check('exam returns notified counts', exOk.data.notified?.students === 2, JSON.stringify(exOk.data));

  // ---- 6) ฟังก์ชันหน้าเว็บ ----
  const ui = await importFrontend('core/ui.js');
  const groups = ui.conflictGroups([
    { studentName: 'ก', type: 'สอบ', conflictCourseId: 7, conflictCourseName: 'Bio', conflictTime: 'x' },
    { studentName: 'ข', type: 'สอบ', conflictCourseId: 7, conflictCourseName: 'Bio', conflictTime: 'x' },
    { studentName: 'ค', type: 'คาบเรียนปกติ', conflictCourseId: 9, conflictCourseName: 'Math', conflictTime: 'y' }
  ]);
  check(
    'conflictGroups: 3 students -> 2 groups, biggest first',
    groups.length === 2 && groups[0].names.join() === 'ก,ข' && groups[1].names.join() === 'ค',
    JSON.stringify(groups)
  );
  const html = ui.errorHtml(
    Object.assign(new Error('ชน'), {
      data: {
        conflicts: [{ studentName: '<img src=x>', type: 'สอบ', conflictCourseName: 'A', conflictTime: 't' }]
      }
    })
  );
  check('errorHtml escapes student names', !html.includes('<img src=x>') && html.includes('&lt;img'), html);
  check(
    'recipientsText',
    ui.recipientsText({ students: 38, teachers: 1 }) === 'นักศึกษา 38 คน และผู้สอนอีก 1 คน' &&
      ui.recipientsText({ students: 0, teachers: 0 }).startsWith('ไม่มีผู้รับ') &&
      ui.recipientsText({}).includes('ทุกคน'),
    ui.recipientsText({ students: 38, teachers: 1 })
  );

  const fmt = await importFrontend('core/format.js');
  check(
    'today() follows Thai time',
    fmt.today() === new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Bangkok' })
  );
  const colors = fmt.courseColors([{ id: 30 }, { id: 4 }, { id: 12 }, { id: 4 }]);
  check(
    'courseColors: distinct colours ordered by course id',
    colors.get(4) === 0 && colors.get(12) === 1 && colors.get(30) === 2,
    JSON.stringify([...colors])
  );

  const tt = await importFrontend('components/timetable.js');
  // ข้อมูลสังเคราะห์: วิชาเดียว เรียนวันจันทร์ ถูกงดวันจันทร์หน้า
  const fake = {
    courses: [{ id: 1, course_name: 'X', day_of_week: 'Monday', start_time: '09:00', end_time: '10:00' }],
    exams: [],
    makeups: [],
    cancels: [{ course_id: 1, cancel_date: MON1, reason: 'ประชุม' }]
  };
  const next = tt.nextItem(fake);
  check('nextItem skips cancelled class', !next || next.date !== MON1, JSON.stringify(next));
  check(
    'weekStatusText: normal week vs week with a cancel',
    tt.weekStatusText({ ...fake, cancels: [] }) === 'สัปดาห์นี้เรียนตามตารางปกติ' &&
      tt.weekCounts(fake, fmt.mondayOf(MON1)).cancels === 1,
    tt.weekStatusText(fake)
  );
  const items = tt.weekItems(fake, fmt.mondayOf(MON1));
  const tHtml = tt.timetable(items, { weekStart: fmt.mondayOf(MON1) });
  check(
    'every grid item is focusable (tabindex + role=button)',
    (tHtml.match(/class="tt-item[^"]*" data-i="\d+" tabindex="0" role="button"/g) || []).length === items.length,
    tHtml
  );
  check('detail dialog shows reason label for cancelled class', tt.itemDetailHtml({ ...items[0] }).includes('เหตุผล'));

  check(
    'busyClash: teacher busy wins, otherwise biggest student group',
    tt.busyClash(
      [
        { date: MON1, start: '09:00', end: '10:00', who: 'student', course_name: 'A', count: 3 },
        { date: MON1, start: '09:30', end: '11:00', who: 'student', course_name: 'B', count: 7 }
      ],
      { date: MON1, start: '09:00', end: '10:00' }
    ) === 'ชนกับนักศึกษา 7 คน (B และอีก 1 วิชา)' &&
      tt
        .busyClash([{ date: MON1, start: '09:00', end: '10:00', who: 'teacher', course_name: 'X', count: 1 }], {
          date: MON1,
          start: '09:30',
          end: '10:30'
        })
        .startsWith('ผู้สอนไม่ว่าง') &&
      tt.busyClash([{ date: MON1, start: '09:00', end: '10:00', who: 'student', course_name: 'A', count: 3 }], {
        date: MON1,
        start: '10:00',
        end: '11:00'
      }) === '',
    'busyClash'
  );
  const eight = fmt.courseColors(Array.from({ length: 9 }, (_, i) => ({ id: i + 1 })));
  check(
    '8 distinct course colours, 9th repeats the first',
    new Set([...eight.values()].slice(0, 8)).size === 8 && eight.get(9) === eight.get(1),
    JSON.stringify([...eight])
  );
  const peekErr = Object.assign(new Error('ชน'), {
    data: { conflicts: [{ studentId: 5, studentName: 'ก', type: 'สอบ', conflictCourseName: 'A', conflictTime: 't' }] }
  });
  check('no peek button until a viewer is registered', !ui.errorHtml(peekErr).includes('data-peek-conflicts'));
  ui.setConflictPeek(() => {});
  check('peek button shown for student conflicts', ui.errorHtml(peekErr).includes('data-peek-conflicts'));

  // ---- คาบของวันนี้ที่สอนจบไปแล้ว งด/ย้ายไม่ได้ (เวลาไทย) ----
  const thaiNow = new Date().toLocaleTimeString('sv-SE', {
    timeZone: 'Asia/Bangkok',
    hour: '2-digit',
    minute: '2-digit'
  });
  const thaiToday = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Bangkok' });
  const todayDow = new Date(thaiToday + 'T00:00:00').toLocaleDateString('en-US', { weekday: 'long' });
  if (thaiNow >= '00:20') {
    const early = (
      await call('POST', '/courses', other, {
        course_name: 'Dawn',
        day_of_week: todayDow,
        start_time: '00:00',
        end_time: '00:15'
      })
    ).data.courseId;
    const ended = await call('POST', `/courses/${early}/cancel-once`, other, { cancel_date: thaiToday });
    check(
      "cancel today's class that already ended -> 400",
      ended.status === 400 && ended.data.error.includes('สอนจบไปแล้ว'),
      JSON.stringify(ended.data)
    );
    const endedMove = await call('POST', `/courses/${early}/move-once`, other, {
      original_date: thaiToday,
      new_date: SAT1,
      start_time: '20:00',
      end_time: '20:15'
    });
    check("move today's ended class -> 400", endedMove.status === 400, JSON.stringify(endedMove.data));
    const pages = await importFrontend('pages/courses.js');
    check(
      'cancel form does not offer today once the class has ended',
      pages.nextClassDate({ day_of_week: todayDow, start_time: '00:00', end_time: '00:15' }) !== thaiToday
    );
  }

  // ---- แถบช่วงว่าง + ช่วงที่ทุกคนว่าง ----
  const av = await importFrontend('components/day-availability.js');
  const dayBusy = [
    { date: MON1, start: '09:00', end: '11:00', who: 'teacher', course_name: 'A', count: 1 },
    { date: MON1, start: '13:00', end: '15:00', who: 'student', course_name: '<b>B</b>', count: 4 }
  ];
  const slots = av.freeSlots(dayBusy, 120, 9 * 60);
  check(
    'freeSlots: nearest free windows, none overlapping busy or each other',
    slots.length === 3 &&
      slots.every(s => !dayBusy.some(b => s.start < b.end && s.end > b.start)) &&
      slots.every((s, i) => i === 0 || s.start >= slots[i - 1].end),
    JSON.stringify(slots)
  );
  check('freeSlots: nothing fits -> []', av.freeSlots([{ start: '07:00', end: '21:00' }], 60, 600).length === 0);
  const strip = av.dayStripHtml(dayBusy, { start: '10:00', end: '12:00' });
  check(
    'dayStripHtml: busy blocks + clashing pick + escaped text summary',
    strip.includes('ds-busy teacher') &&
      strip.includes('ds-pick bad') &&
      !strip.includes('<b>B</b>') &&
      strip.includes('aria-label="ช่วงที่ไม่ว่าง'),
    strip
  );

  // ---- หน้าเว็บอื่น ๆ ----
  const st = await importFrontend('pages/student.js');
  check(
    'nextStatus: countdown before / remaining during / empty for other days',
    st.nextStatus({ date: '2026-01-05', start: '13:00', end: '15:00' }, '12:35', '2026-01-05') === 'อีก 25 นาที' &&
      st.nextStatus({ date: '2026-01-05', start: '13:00', end: '15:00' }, '13:20', '2026-01-05') ===
        'กำลังเรียน · เหลือ 1 ชม. 40 นาที' &&
      st.nextStatus({ date: '2026-01-06', start: '13:00', end: '15:00' }, '12:00', '2026-01-05') === ''
  );
  const router = await importFrontend('app/router.js');
  check(
    'avatar initial skips leading Thai vowel',
    router.initial('เกศินี ทดสอบ') === 'ก' && router.initial('สมชาย ใจดี') === 'ส' && router.initial('') === '?'
  );
  const ui2 = await importFrontend('core/ui.js');
  check(
    'time select grouped into morning/afternoon/evening',
    (ui2.timeInput('start_time').match(/<optgroup/g) || []).length === 3
  );
  check('table empty message is specific', ui2.table(['a'], [], 'ยังไม่มีสอบ').includes('ยังไม่มีสอบ'));
  const ghostHtml = tt.timetable([], {
    weekStart: fmt.mondayOf(MON1),
    ghost: { date: MON1, start: '10:00', end: '12:00' }
  });
  check('ghost slot drawn even without classes', ghostHtml.includes('tt-ghost') && ghostHtml.includes('10:00–12:00'));
  const flashItems = tt.weekItems(fake, fmt.mondayOf(MON1));
  check(
    'highlight marks items on that date (grid + agenda) and badge has an icon',
    (tt.timetable(flashItems, { weekStart: fmt.mondayOf(MON1), highlight: MON1 }).match(/data-flash/g) || []).length ===
      2 && tt.timetable(flashItems, { weekStart: fmt.mondayOf(MON1) }).includes('bi-x-circle')
  );
  check(
    'weekChanges: heading names other weeks; hidden when no courses and no changes',
    tt.weekChanges(fake, fmt.addDays(fmt.mondayOf(MON1), 14)).includes('การเปลี่ยนแปลงในสัปดาห์ ') &&
      tt.weekChanges({ courses: [], cancels: [], makeups: [], exams: [] }, fmt.mondayOf(MON1)) === ''
  );

  done();
})();
