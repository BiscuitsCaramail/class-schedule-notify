// ทดสอบ 6 ฟีเจอร์ใหม่: Audit Log, สอนร่วม, Break-glass, OTP, Dashboard อาจารย์, Dashboard admin
const { call, check, expect, done } = require('./helpers').suite();
const { readOtp, otpCount, sleep } = require('./helpers');
const login = (e, p) => call('POST', '/login', null, { email: e, password: p });
const tokenOf = async (e, p) => (await login(e, p)).data?.token;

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
  WED2 = day(3, 1),
  THU1 = day(4);

(async () => {
  const admin = await tokenOf('admin@t.com', 'admin123');
  await call('POST', '/admin/users', admin, {
    name: 'ผู้ดูแลระบบ ทดสอบ',
    email: 'sys@t.com',
    password: 'pass1234',
    role: 'system_admin'
  });
  await call('POST', '/admin/users', admin, {
    name: 'ฝ่ายวิชาการ ทดสอบ',
    email: 'aca@t.com',
    password: 'pass1234',
    role: 'academic_staff'
  });
  const t1id = (
    await call('POST', '/admin/users', admin, {
      name: 'อาจารย์หนึ่ง ทดสอบ',
      email: 't1@t.com',
      password: 'pass1234',
      role: 'teacher'
    })
  ).data.userId;
  const t2id = (
    await call('POST', '/admin/users', admin, {
      name: 'อาจารย์สอง ทดสอบ',
      email: 't2@t.com',
      password: 'pass1234',
      role: 'teacher'
    })
  ).data.userId;
  const t3id = (
    await call('POST', '/admin/users', admin, {
      name: 'อาจารย์สาม ทดสอบ',
      email: 't3@t.com',
      password: 'pass1234',
      role: 'teacher'
    })
  ).data.userId;
  const sys = await tokenOf('sys@t.com', 'pass1234'),
    aca = await tokenOf('aca@t.com', 'pass1234');
  const t1 = await tokenOf('t1@t.com', 'pass1234'),
    t2 = await tokenOf('t2@t.com', 'pass1234'),
    t3 = await tokenOf('t3@t.com', 'pass1234');

  console.log('--- OTP ยืนยันอีเมล ---');
  const reg = expect(
    'student registers',
    await call('POST', '/register', null, {
      name: 'นักศึกษาหนึ่ง ทดสอบ',
      email: 's1@t.com',
      password: 'pass1234',
      role: 'student'
    }),
    200
  );
  check('register says verification needed', reg?.needsVerification === true);
  const blocked = await login('s1@t.com', 'pass1234');
  check(
    'login before verify -> 403 EMAIL_NOT_VERIFIED',
    blocked.status === 403 && blocked.data?.code === 'EMAIL_NOT_VERIFIED',
    JSON.stringify(blocked.data)
  );
  // คนอื่นสมัครทับอีเมลที่ยังไม่ยืนยัน: สมัครทับได้ แต่ยืนยันไม่ได้ถ้าไม่มีรหัสจากอีเมล
  // และเจ้าของอีเมลจะยืนยันบัญชีที่มีรหัสผ่านของคนอื่นไม่ได้ (ต้องใช้รหัสผ่านของตัวเอง) -> สมัครทับคืนได้
  const otpsBefore = otpCount('s1@t.com');
  expect(
    'someone else re-registers unverified email -> 200 (replaces pending account)',
    await call('POST', '/register', null, {
      name: 'มัลลอรี ทดสอบ',
      email: 's1@t.com',
      password: 'attacker1',
      role: 'student'
    }),
    200
  );
  check('re-register within 60s does not send another email', otpCount('s1@t.com') === otpsBefore);
  const code1 = await readOtp('s1@t.com');
  const ownerWhileSquatted = await call('POST', '/register/verify', null, {
    email: 's1@t.com',
    code: code1,
    password: 'pass1234'
  });
  check(
    "owner's code + owner's password while squatter's password stored -> 400",
    ownerWhileSquatted.status === 400 && /เหลืออีก 4 ครั้ง/.test(ownerWhileSquatted.data?.error),
    JSON.stringify(ownerWhileSquatted.data)
  );
  expect(
    'verify without password -> 400',
    await call('POST', '/register/verify', null, { email: 's1@t.com', code: code1 }),
    400
  );
  expect(
    'owner re-registers -> 200 (takes the pending account back)',
    await call('POST', '/register', null, {
      name: 'นักศึกษาหนึ่ง ทดสอบ',
      email: 's1@t.com',
      password: 'pass1234',
      role: 'student'
    }),
    200
  );
  const wrong = await call('POST', '/register/verify', null, {
    email: 's1@t.com',
    code: code1 === '000000' ? '111111' : '000000',
    password: 'pass1234'
  });
  check(
    'wrong code -> 400 with attempts left',
    wrong.status === 400 && /เหลืออีก 3 ครั้ง/.test(wrong.data?.error),
    JSON.stringify(wrong.data)
  );
  expect('resend within 60s -> 429 cooldown', await call('POST', '/register/resend', null, { email: 's1@t.com' }), 429);
  expect(
    'correct code + password -> 200',
    await call('POST', '/register/verify', null, { email: 's1@t.com', code: code1, password: 'pass1234' }),
    200
  );
  expect(
    'verify again -> 400 (already verified)',
    await call('POST', '/register/verify', null, { email: 's1@t.com', code: code1, password: 'pass1234' }),
    400
  );
  expect("squatter's password no longer works", await login('s1@t.com', 'attacker1'), 401);
  const s1 = await tokenOf('s1@t.com', 'pass1234');
  check('login after verify works', !!s1);

  // รหัสผิด 5 ครั้ง -> ล็อก ต้องขอรหัสใหม่
  await call('POST', '/register', null, {
    name: 'นักศึกษาสอง ทดสอบ',
    email: 's2@t.com',
    password: 'pass1234',
    role: 'student'
  });
  const code2 = await readOtp('s2@t.com');
  const bad = code2 === '000000' ? '111111' : '000000';
  for (let i = 0; i < 5; i++) {
    await call('POST', '/register/verify', null, { email: 's2@t.com', code: bad, password: 'pass1234' });
  }
  const locked = await call('POST', '/register/verify', null, { email: 's2@t.com', code: code2, password: 'pass1234' });
  check(
    'after 5 wrong codes even correct code -> OTP_LOCKED',
    locked.status === 400 && locked.data?.code === 'OTP_LOCKED',
    JSON.stringify(locked.data)
  );

  // อาจารย์สมัครเอง: ยืนยันอีเมล -> ยังรออนุมัติ, admin อนุมัติก่อนยืนยันไม่ได้
  const treg = expect(
    'teacher registers',
    await call('POST', '/register', null, {
      name: 'อาจารย์เก้า ทดสอบ',
      email: 't9@t.com',
      password: 'pass1234',
      role: 'teacher'
    }),
    200
  );
  expect(
    'admin approves unverified teacher -> 400',
    await call('PATCH', `/admin/users/${treg.userId}/approve`, admin),
    400
  );
  const tv = expect(
    'teacher verifies email',
    await call('POST', '/register/verify', null, {
      email: 't9@t.com',
      code: await readOtp('t9@t.com'),
      password: 'pass1234'
    }),
    200
  );
  check('teacher verify message says wait for admin', tv?.status === 'pending', JSON.stringify(tv));
  const tl = await login('t9@t.com', 'pass1234');
  check(
    'verified but pending teacher still cannot login',
    tl.status === 403 && !tl.data?.code,
    JSON.stringify(tl.data)
  );
  expect('admin approves verified teacher', await call('PATCH', `/admin/users/${treg.userId}/approve`, admin), 200);
  check('staff-created accounts need no OTP', !!t1);

  console.log('--- สอนร่วม ---');
  const s2 = await tokenOf('s1@t.com', 'pass1234');
  const math = (
    await call('POST', '/courses', t1, {
      course_name: 'Math',
      day_of_week: 'Monday',
      start_time: '09:00',
      end_time: '11:00'
    })
  ).data.courseId;
  await call('POST', '/courses', t2, {
    course_name: 'Chem',
    day_of_week: 'Monday',
    start_time: '10:00',
    end_time: '12:00'
  });
  await call('POST', '/enroll', s2, { course_id: math });
  expect(
    'non-owner teacher cannot add co-teacher -> 403',
    await call('POST', `/courses/${math}/teachers`, t3, { teacher_id: t3id }),
    403
  );
  const clash = expect(
    'owner adds T2 who teaches Mon 10-12 -> 409 clash',
    await call('POST', `/courses/${math}/teachers`, t1, { teacher_id: t2id }),
    409
  );
  check('clash message names T2', (clash?.error || '').includes('อาจารย์สอง ทดสอบ'), clash?.error);
  expect('owner adds T3 as co-teacher', await call('POST', `/courses/${math}/teachers`, t1, { teacher_id: t3id }), 200);
  expect('adding T3 again -> 400', await call('POST', `/courses/${math}/teachers`, aca, { teacher_id: t3id }), 400);
  const list = expect('GET course teachers', await call('GET', `/courses/${math}/teachers`, t3), 200);
  check(
    'owner first + co-teacher listed',
    list?.[0]?.is_owner === true && list?.[1]?.name === 'อาจารย์สาม ทดสอบ',
    JSON.stringify(list)
  );
  const t3courses = (await call('GET', `/courses/teacher/${t3id}`, t3)).data;
  check(
    'co-teacher sees Math in own course list (is_owner false)',
    t3courses.some(c => c.id === math && !c.is_owner),
    JSON.stringify(t3courses)
  );
  const all = (await call('GET', '/courses', s2)).data;
  check(
    'course list shows co_teacher_names',
    all.find(c => c.id === math)?.co_teacher_names === 'อาจารย์สาม ทดสอบ',
    JSON.stringify(all)
  );
  expect(
    'co-teacher cancels class',
    await call('POST', `/courses/${math}/cancel-once`, t3, { cancel_date: MON1 }),
    200
  );
  expect('co-teacher sees students schedule', await call('GET', `/courses/${math}/students-schedule`, t3), 200);
  expect('co-teacher views student schedule', await call('GET', `/schedule/student/${reg.userId}`, t3), 200);
  expect(
    'co-teacher creating a course at Math time -> 409 (busy via co-teaching)',
    await call('POST', '/courses', t3, {
      course_name: 'X',
      day_of_week: 'Monday',
      start_time: '10:00',
      end_time: '11:00'
    }),
    409
  );
  expect('co-teacher cannot remove owner -> 400', await call('DELETE', `/courses/${math}/teachers/${t1id}`, aca), 400);
  expect(
    'co-teacher (not owner) cannot remove others -> 403',
    await call('DELETE', `/courses/${math}/teachers/${t3id}`, t3),
    403
  );
  expect('staff removes co-teacher', await call('DELETE', `/courses/${math}/teachers/${t3id}`, aca), 200);
  expect(
    'removed co-teacher can no longer cancel -> 403',
    await call('POST', `/courses/${math}/cancel-once`, t3, { cancel_date: MON2 }),
    403
  );

  console.log('--- Break-glass ---');
  expect(
    'teacher cannot emergency-cancel -> 403',
    await call('POST', `/staff/courses/${math}/emergency-cancel`, t1, {
      cancel_date: MON2,
      reason: 'ทดสอบเหตุผลยาวพอ'
    }),
    403
  );
  expect(
    'short reason -> 400',
    await call('POST', `/staff/courses/${math}/emergency-cancel`, sys, { cancel_date: MON2, reason: 'สั้น' }),
    400
  );
  expect(
    'wrong weekday -> 400',
    await call('POST', `/staff/courses/${math}/emergency-cancel`, sys, {
      cancel_date: TUE1,
      reason: 'อาจารย์ป่วยกะทันหัน ติดต่อไม่ได้'
    }),
    400
  );
  expect(
    'system_admin emergency-cancels Math',
    await call('POST', `/staff/courses/${math}/emergency-cancel`, sys, {
      cancel_date: MON2,
      reason: 'อาจารย์ป่วยกะทันหัน ติดต่อไม่ได้'
    }),
    200
  );
  const ch = (await call('GET', '/teacher/schedule-changes', t1)).data.cancels.find(c => c.cancel_date === MON2);
  check('cancel marked emergency', ch?.emergency === 1 && /\[ฉุกเฉิน\]/.test(ch.reason), JSON.stringify(ch));
  expect(
    'teacher cannot undo emergency cancel -> 403',
    await call('DELETE', `/courses/${math}/cancel-once/${ch.id}`, t1),
    403
  );
  const tn = (await call('GET', '/notifications/me', t1)).data;
  check(
    'owner teacher notified (ด่วน — งดเรียน)',
    tn.some(n => /^ด่วน — งดเรียน/.test(n.message)),
    JSON.stringify(tn.map(n => n.message))
  );

  console.log('--- Audit Log ---');
  await sleep(300); // log ถูกเขียนหลังส่ง response
  expect('teacher cannot read audit log -> 403', await call('GET', '/audit-logs', t1), 403);
  const logs = expect('system_admin reads audit log', await call('GET', '/audit-logs', sys), 200)?.logs || [];
  const actions = logs.map(l => l.action);
  for (const a of [
    'สร้างวิชา',
    'เพิ่มผู้สอนร่วม',
    'ลบผู้สอนร่วม',
    'งดเรียน 1 ครั้ง',
    'ยกเลิกคาบกรณีฉุกเฉิน',
    'ยืนยันอีเมล (OTP)',
    'สมัครสมาชิก',
    'อนุมัติอาจารย์',
    'เข้าสู่ระบบ'
  ]) {
    check(`log has "${a}"`, actions.includes(a), JSON.stringify([...new Set(actions)]));
  }
  check('failed login is logged', actions.includes('เข้าสู่ระบบ (ไม่สำเร็จ)'));
  const em = logs.find(l => l.action === 'ยกเลิกคาบกรณีฉุกเฉิน');
  check(
    'emergency log flagged + actor Sys',
    em?.emergency === 1 && em?.user_name === 'ผู้ดูแลระบบ ทดสอบ',
    JSON.stringify(em)
  );
  check(
    'no password / code stored in logs',
    !JSON.stringify(logs).includes('pass1234') && !logs.some(l => /"code":"\d{6}"/.test(JSON.stringify(l.details))),
    'secret found'
  );
  const reglog = logs.find(l => l.action === 'สมัครสมาชิก');
  check('register log masks password', reglog?.details?.body?.password === '***', JSON.stringify(reglog?.details));
  const verlog = logs.find(l => l.action === 'ยืนยันอีเมล (OTP)');
  check('OTP verify log masks code', verlog?.details?.body?.code === '***', JSON.stringify(verlog?.details));
  // รหัสห้อง (code / room_code) ไม่ใช่ความลับ ต้องเห็นใน log
  await call('POST', '/rooms', admin, { code: 'R-AUD1', building: 'X', capacity: 10 });
  await call('POST', '/room-bookings', admin, {
    room_code: 'R-AUD1',
    booking_date: TUE1,
    start_time: '07:00',
    end_time: '08:00',
    purpose: 'audit test'
  });
  await sleep(300);
  const roomLogs = (await call('GET', '/audit-logs?q=R-AUD1', admin)).data.logs;
  check(
    'room code visible in log (not masked)',
    roomLogs.some(l => l.details?.body?.code === 'R-AUD1') &&
      roomLogs.some(l => l.details?.body?.room_code === 'R-AUD1'),
    JSON.stringify(roomLogs.map(l => l.details))
  );
  const emOnly = (await call('GET', '/audit-logs?emergency=1', admin)).data.logs;
  check('filter emergency=1', emOnly.length >= 1 && emOnly.every(l => l.emergency === 1));
  const search = (await call('GET', '/audit-logs?q=' + encodeURIComponent('ผู้สอนร่วม'), admin)).data.logs;
  check('search by action text', search.length === 2, JSON.stringify(search.map(l => l.action)));
  check('GET requests not logged', !logs.some(l => l.method === 'GET'));

  console.log('--- Dashboard อาจารย์ ---');
  // Math: งด MON1 (โดย T3 ตอนเป็นผู้สอนร่วม), ฉุกเฉิน MON2, ชดเชย WED... ใช้ Phys
  const phys = (
    await call('POST', '/courses', t1, {
      course_name: 'Phys',
      day_of_week: 'Wednesday',
      start_time: '13:00',
      end_time: '15:00'
    })
  ).data.courseId;
  expect(
    'Phys makeup',
    await call('POST', `/courses/${phys}/move-once`, t1, {
      original_date: WED1,
      new_date: THU1,
      start_time: '09:00',
      end_time: '11:00'
    }),
    200
  );
  expect(
    'Phys exam',
    await call('POST', `/courses/${phys}/exams`, t1, { exam_date: TUE1, start_time: '13:00', end_time: '14:00' }),
    200
  );
  expect(
    'Phys cancel then undo (กดพลาด)',
    await call('POST', `/courses/${phys}/cancel-once`, t1, { cancel_date: WED2 }),
    200
  );
  const pc = (await call('GET', '/teacher/schedule-changes', t1)).data.cancels.find(
    c => c.course_id === phys && c.cancel_date === WED2
  );
  await call('DELETE', `/courses/${phys}/cancel-once/${pc.id}`, t1);
  const d = expect(
    'teacher dashboard',
    await call('GET', `/teacher/dashboard?from=${iso(base)}&to=${day(5, 2)}`, t1),
    200
  );
  const dm = d?.courses?.find(c => c.id === math),
    dp = d?.courses?.find(c => c.id === phys);
  check(
    'Math: 1 cancel (by co-teacher counted), 1 emergency',
    dm?.cancels === 1 && dm?.emergency_cancels === 1,
    JSON.stringify(dm)
  );
  check(
    'Phys: 1 makeup (not counted as cancel), 1 exam, undone cancel not counted',
    dp?.makeups === 1 && dp?.cancels === 0 && dp?.exams === 1,
    JSON.stringify(dp)
  );
  check(
    'totals add up',
    d?.totals?.cancels === 1 &&
      d?.totals?.makeups === 1 &&
      d?.totals?.emergency_cancels === 1 &&
      d?.totals?.exams === 1,
    JSON.stringify(d?.totals)
  );
  check('sessions counted from date range', dm?.sessions >= 2, JSON.stringify(dm));
  check(
    'monthly breakdown present',
    Array.isArray(d?.monthly) && d.monthly.reduce((s, m) => s + Number(m.cancels) + Number(m.makeups), 0) === 2,
    JSON.stringify(d?.monthly)
  );
  expect('bad range -> 400', await call('GET', '/teacher/dashboard?from=2026-12-01&to=2026-01-01', t1), 400);
  expect('student cannot open teacher dashboard', await call('GET', '/teacher/dashboard', s2), 403);

  console.log('--- Dashboard admin ---');
  const ad = expect(
    'admin dashboard',
    await call('GET', `/admin/dashboard?from=${iso(base)}&to=${day(5, 2)}`, admin),
    200
  );
  check(
    'overview counts',
    ad?.overview?.courses === 3 && ad?.overview?.enrollments === 1 && ad?.overview?.unverified === 1,
    JSON.stringify(ad?.overview)
  );
  check(
    'period counts',
    ad?.period?.cancels === 1 &&
      ad?.period?.emergencyCancels === 1 &&
      ad?.period?.makeups === 1 &&
      ad?.period?.exams === 1,
    JSON.stringify(ad?.period)
  );
  check('top teachers has T1', ad?.topTeachers?.[0]?.name === 'อาจารย์หนึ่ง ทดสอบ', JSON.stringify(ad?.topTeachers));
  check('recent activity listed', (ad?.recentActivity || []).length > 0);
  expect('system_admin can open admin dashboard', await call('GET', '/admin/dashboard', sys), 200);
  expect('academic_staff cannot -> 403', await call('GET', '/admin/dashboard', aca), 403);

  done();
})().catch(e => {
  console.log('FAIL crashed', e.message);
});
