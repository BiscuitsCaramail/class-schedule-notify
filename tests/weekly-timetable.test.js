// ทดสอบ endpoint วันงดเรียน + ฟังก์ชันจัดตารางรายสัปดาห์ของหน้าเว็บ (public/js/components/timetable.js)
const { call, check, done } = require('./helpers').suite();
const { registerVerified } = require('./helpers');
const { importFrontend } = require('./frontend');
const login = async (e, p) => (await call('POST', '/login', null, { email: e, password: p })).data.token;

// วันที่ในสัปดาห์นี้ (ตามเวลาเครื่อง)
const iso = d => d.toLocaleDateString('sv-SE');
const now = new Date();
now.setHours(0, 0, 0, 0);
const thisMonday = new Date(now);
thisMonday.setDate(now.getDate() - ((now.getDay() + 6) % 7));
// ใช้สัปดาห์หน้า เพราะระบบไม่ให้งด/ย้ายวันที่ผ่านไปแล้ว
const monday = new Date(thisMonday);
monday.setDate(thisMonday.getDate() + 7);
const dayIn = n => {
  const d = new Date(monday);
  d.setDate(monday.getDate() + n);
  return iso(d);
};
const MON = dayIn(0),
  TUE = dayIn(1),
  WED = dayIn(2),
  THU = dayIn(3);

(async () => {
  const admin = await login('admin@t.com', 'admin123');
  await call('POST', '/admin/users', admin, {
    name: 'อาจารย์หนึ่ง ทดสอบ',
    email: 't1@t.com',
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
  const tk = await login('t1@t.com', 'pass1234'),
    sk1 = await login('s1@t.com', 'pass1234'),
    sk2 = await login('s2@t.com', 'pass1234');

  const math = (
    await call('POST', '/courses', tk, {
      course_name: 'Math',
      day_of_week: 'Monday',
      start_time: '09:00',
      end_time: '11:00'
    })
  ).data.courseId;
  const phys = (
    await call('POST', '/courses', tk, {
      course_name: 'Phys',
      day_of_week: 'Wednesday',
      start_time: '13:00',
      end_time: '15:00'
    })
  ).data.courseId;
  const chem = (
    await call('POST', '/courses', tk, {
      course_name: 'Chem',
      day_of_week: 'Friday',
      start_time: '09:00',
      end_time: '10:00'
    })
  ).data.courseId;
  for (const c of [math, phys, chem]) await call('POST', '/enroll', sk1, { course_id: c });

  // สัปดาห์นี้: งด Math วันจันทร์, ย้าย Phys พุธ -> พฤหัส, สอบ Chem วันอังคาร
  await call('POST', `/courses/${math}/cancel-once`, tk, { cancel_date: MON, reason: 'ติดประชุม' });
  await call('POST', `/courses/${phys}/move-once`, tk, {
    original_date: WED,
    new_date: THU,
    start_time: '10:00',
    end_time: '12:00',
    reason: 'ไปสัมมนา'
  });
  await call('POST', `/courses/${chem}/exams`, tk, {
    exam_date: TUE,
    start_time: '13:00',
    end_time: '14:00',
    note: 'กลางภาค'
  });

  const r = await call('GET', `/cancelled-classes/student/${s1}`, sk1);
  check('S1 GET own cancelled-classes', r.status === 200 && r.data.length === 2, JSON.stringify(r.data));
  check(
    'S2 cannot view S1 cancelled-classes',
    (await call('GET', `/cancelled-classes/student/${s1}`, sk2)).status === 403
  );
  check(
    'teacher can view own student cancelled-classes',
    (await call('GET', `/cancelled-classes/student/${s1}`, tk)).status === 200
  );
  check('no token -> 401', (await call('GET', `/cancelled-classes/student/${s1}`)).status === 401);

  // ---- ป้อนข้อมูลจริงให้ฟังก์ชันของหน้าเว็บ ----
  const app = await importFrontend('components/timetable.js');
  const get = p => call('GET', p, sk1).then(x => x.data);
  const data = {
    courses: await get(`/schedule/student/${s1}`),
    exams: await get(`/exams/student/${s1}`),
    makeups: await get(`/makeup-classes/student/${s1}`),
    cancels: await get(`/cancelled-classes/student/${s1}`)
  };
  const items = app.weekItems(data, MON);
  const find = (title, state) => items.find(i => i.title === title && (i.state || null) === state);

  const m = find('Math', 'cancelled');
  check(
    'Math Monday marked cancelled with badge งดเรียน',
    m && m.badge === 'งดเรียน' && m.note === 'ติดประชุม',
    JSON.stringify(items)
  );
  const p = find('Phys', 'cancelled');
  check('Phys Wednesday marked "ย้ายไป ..."', p && p.badge.startsWith('ย้ายไป'), JSON.stringify(p));
  const pm = find('Phys', 'makeup');
  check('Phys makeup shown on Thursday 10-12', pm && pm.day === 'Thursday' && pm.start === '10:00', JSON.stringify(pm));
  const ce = find('Chem', 'exam');
  check('Chem exam shown on Tuesday 13-14', ce && ce.day === 'Tuesday', JSON.stringify(ce));
  check('Chem regular Friday not cancelled', !!find('Chem', null));

  const next = app.weekItems(data, dayIn(7));
  check('next week: no cancels/makeups/exams', next.length === 3 && next.every(i => !i.state), JSON.stringify(next));

  const changes = app.weekChanges(data, MON);
  check(
    'changes list mentions all 3 changes',
    ['งดเรียน', 'ชดเชย', 'สอบ'].every(w => changes.includes(w)) &&
      changes.includes('Math') &&
      changes.includes('Phys') &&
      changes.includes('Chem'),
    changes
  );
  check('changes list next week says no changes', app.weekChanges(data, dayIn(7)).includes('ไม่มีการเปลี่ยนแปลง'));

  // ---- ตารางสอนของอาจารย์ ----
  const tc = await call('GET', '/teacher/schedule-changes', tk);
  check(
    'teacher GET /teacher/schedule-changes',
    tc.status === 200 && tc.data.cancels.length === 2 && tc.data.makeups.length === 1 && tc.data.exams.length === 1,
    JSON.stringify(tc.data)
  );
  check(
    'student cannot GET /teacher/schedule-changes',
    (await call('GET', '/teacher/schedule-changes', sk1)).status === 403
  );
  const tdata = { courses: (await call('GET', '/courses/teacher/2', tk)).data, ...tc.data };
  const titems = app.weekItems(tdata, MON);
  check(
    'teacher week: Math cancelled, Phys moved + makeup, Chem exam',
    titems.some(i => i.title === 'Math' && i.state === 'cancelled') &&
      titems.some(i => i.title === 'Phys' && i.state === 'makeup' && i.day === 'Thursday') &&
      titems.some(i => i.title === 'Chem' && i.state === 'exam'),
    JSON.stringify(titems)
  );

  // ---- ★ วิชานี้ (หน้าตารางนักศึกษาในวิชา) ----
  const starred = app.weekItems(data, MON, { mark: c => c.id === math });
  check(
    'mark option stars only the selected course',
    starred.filter(i => i.title.startsWith('★')).every(i => i.title === '★ Math') &&
      starred.some(i => i.title === '★ Math'),
    JSON.stringify(starred.map(i => i.title))
  );

  const html = app.timetable(items, { weekStart: MON });
  check(
    'timetable renders cancelled/makeup/exam classes',
    ['tt-item', 'cancelled', 'makeup', 'exam'].every(c => html.includes(c))
  );
  const thisWeekHtml = app.timetable(items, { weekStart: iso(thisMonday) });
  check(
    'timetable header shows "วันนี้" on current week',
    thisWeekHtml.includes('วันนี้') || [5, 6].includes((now.getDay() + 6) % 7),
    'today is weekday but no marker'
  );

  // ---- ลากคาบไปสอนชดเชย (ตารางสอนอาจารย์) ----
  const ditems = app.weekItems(tdata, MON, { dragCourses: true });
  const drag = t => ditems.filter(i => i.title === t && !i.state).map(i => i.drag);
  check('Chem (normal, upcoming) draggable', drag('Chem').every(Boolean) && drag('Chem').length === 1);
  check(
    'cancelled/moved/makeup/exam items not draggable',
    ditems.filter(i => i.state).every(i => !i.drag),
    JSON.stringify(ditems.map(i => [i.title, i.state, i.drag]))
  );
  check(
    'course item carries course + date',
    ditems.some(i => i.course?.id && i.date === dayIn(4) && i.drag)
  );
  check(
    'past week: nothing draggable',
    app.weekItems(tdata, dayIn(-14), { dragCourses: true }).every(i => !i.drag)
  );
  check(
    'student timetable (no dragCourses): nothing draggable',
    items.every(i => !i.drag)
  );

  const dhtml = app.timetable(ditems, { weekStart: MON, allDays: true });
  check('draggable item rendered with tt-drag + data-i', /class="tt-item[^"]*tt-drag"\s+data-i="\d+"/.test(dhtml));
  check('tracks carry data-date for drop target', dhtml.includes(`data-date="${dayIn(5)}"`));
  check('allDays shows Saturday + Sunday rows', (dhtml.match(/class="tt-day/g) || []).length === 7);
  check('grid carries data-lo / data-span', /class="tt" data-lo="\d+" data-span="\d+"/.test(dhtml));
  check('without allDays: weekdays only', (html.match(/class="tt-day/g) || []).length === 5);

  // ---- มุมมองรายการบนมือถือ (ทุกคาบในตารางต้องอยู่ในรายการด้วย เรียงตามเวลา) ----
  const agendaHtml = html.slice(html.indexOf('class="tt-agenda"'));
  check('agenda view rendered after grid', html.includes('class="tt-agenda"'));
  check(
    'agenda lists every item',
    (agendaHtml.match(/class="tta-item/g) || []).length === items.length,
    `${(agendaHtml.match(/class="tta-item/g) || []).length} vs ${items.length}`
  );
  check(
    'agenda keeps state classes',
    ['cancelled', 'makeup', 'exam'].every(c => new RegExp(`class="tta-item c\\d ${c}"`).test(agendaHtml))
  );
  check('agenda has no drag handles', !agendaHtml.includes('tt-drag') && !agendaHtml.includes('data-i='));
  const xssHtml = app.timetable([{ day: 'Monday', start: '09:00', end: '10:00', title: '<img src=x>', sub: '' }], {
    weekStart: MON
  });
  check('agenda escapes titles', !xssHtml.includes('<img src=x>'));

  // ตำแหน่งที่ปล่อย -> เวลา (ตาราง 08:00–18:00 กว้าง 600px: 1px = 1 นาที)
  const rect = { left: 100, width: 600 };
  const t = (x, grab = 0, dur = 120) => app.dropTime(x, grab, rect, 480, 600, dur);
  check('drop at 09:07 snaps to 09:00 (15 min)', JSON.stringify(t(100 + 67)) === '{"start":"09:00","end":"11:00"}');
  check('drop at 09:08 snaps to 09:15', t(100 + 68).start === '09:15');
  check('grab offset respected (grabbed 30px in)', t(100 + 90, 30).start === '09:00');
  check('keeps duration', t(400, 0, 180).end === '16:00');
  check('clamped so class ends by 22:00', JSON.stringify(t(5000)) === '{"start":"20:00","end":"22:00"}');
  check('clamped to start no earlier than 06:00', t(-5000).start === '06:00');

  done();
})();
