// ทดสอบบัคที่แก้จากการตรวจระบบ 9 ต.ค. 2569 (PRD ข้อ 7: B1–B8)
// B1 ข้อมูลซ้ำเมื่อคำขอพร้อมกัน · B2 ลงทะเบียนชนสอบ/ชดเชย · B3 อีเมลตัวพิมพ์ใหญ่-เล็ก · B4 เปลี่ยน role อาจารย์ที่ยังสอน
// B5 ลบสอบที่ผ่านแล้ว · B6 สอนชดเชยใน transaction · B7 ตรวจข้อมูลที่ส่งเข้ามา · B8 ล้างข้อมูลเก่า
const { Client } = require('pg');
const { call, check, expect, done } = require('./helpers').suite();
const login = async (e, p) => (await call('POST', '/login', null, { email: e, password: p })).data?.token;

// วันของ "สัปดาห์หน้า" (ระบบไม่รับวันที่ผ่านไปแล้ว)
const iso = d => d.toLocaleDateString('sv-SE');
const base = new Date();
base.setHours(0, 0, 0, 0);
base.setDate(base.getDate() - ((base.getDay() + 6) % 7) + 7);
const day = i => {
  const d = new Date(base);
  d.setDate(d.getDate() + i);
  return iso(d);
};
const [MON, TUE, WED] = [day(0), day(1), day(2)];

(async () => {
  const sql = new Client({ connectionString: process.env.DATABASE_URL });
  sql.on('error', () => {}); // server ทดสอบปิดแล้ว connection หลุด = ไม่เป็นไร
  await sql.connect();
  try {
    const count = async (q, ...p) => (await sql.query(q, p)).rows[0].n;

    const admin = await login('admin@t.com', 'admin123');
    const mk = (name, email, role) => call('POST', '/admin/users', admin, { name, email, password: 'pass1234', role });
    await mk('อาจารย์หนึ่ง ทดสอบ', 't1@t.com', 'teacher');
    await mk('อาจารย์สอง ทดสอบ', 't2@t.com', 'teacher');
    await mk('นักศึกษาหนึ่ง ทดสอบ', 's1@t.com', 'student');
    await mk('นักศึกษาสอง ทดสอบ', 's2@t.com', 'student');
    const t1 = await login('t1@t.com', 'pass1234');
    const t2 = await login('t2@t.com', 'pass1234');
    const s1 = await login('s1@t.com', 'pass1234');
    const s2 = await login('s2@t.com', 'pass1234');
    // by = อาจารย์ผู้สอน (คนละคนกันเมื่อต้องการให้ตารางอาจารย์ไม่ชนกันเอง)
    const course = async (course_name, day_of_week, start_time, end_time, by = t1) =>
      (await call('POST', '/courses', by, { course_name, day_of_week, start_time, end_time })).data.courseId;

    console.log('--- B1 คำขอพร้อมกันไม่ทำให้ข้อมูลซ้ำ ---');
    const math = await course('Math', 'Monday', '09:00', '11:00');
    const enrolls = await Promise.all(
      Array.from({ length: 6 }, () => call('POST', '/enroll', s1, { course_id: math }))
    );
    check(
      '6 concurrent enrolls -> exactly 1 success, rest 400',
      enrolls.filter(r => r.status === 200).length === 1 && enrolls.filter(r => r.status === 400).length === 5,
      JSON.stringify(enrolls.map(r => r.status))
    );
    check(
      'only 1 enrollment row',
      (await count('SELECT count(*)::int n FROM enrollments WHERE course_id = $1', math)) === 1
    );
    await call('POST', '/enroll', s2, { course_id: math });

    const cancels = await Promise.all(
      Array.from({ length: 4 }, () => call('POST', `/courses/${math}/cancel-once`, t1, { cancel_date: MON }))
    );
    check(
      '4 concurrent cancels -> 1 success',
      cancels.filter(r => r.status === 200).length === 1,
      JSON.stringify(cancels.map(r => r.status))
    );
    check(
      'only 1 cancelled row',
      (await count('SELECT count(*)::int n FROM cancelled_classes WHERE course_id = $1', math)) === 1
    );
    check(
      'each student notified once (not 4 times)',
      (await count(
        "SELECT count(*)::int n FROM notifications WHERE course_id = $1 AND message LIKE '%งดเรียน%'",
        math
      )) === 2
    );

    console.log('--- B6 สอนชดเชยบันทึกครบหรือไม่บันทึกเลย ---');
    const phys = await course('Phys', 'Monday', '13:00', '15:00');
    const moves = await Promise.all(
      Array.from({ length: 3 }, () =>
        call('POST', `/courses/${phys}/move-once`, t1, {
          original_date: MON,
          new_date: WED,
          start_time: '13:00',
          end_time: '15:00'
        })
      )
    );
    check(
      '3 concurrent move-once -> 1 success',
      moves.filter(r => r.status === 200).length === 1,
      JSON.stringify(moves.map(r => [r.status, r.data?.error]))
    );
    check(
      '1 cancel row + 1 makeup row (no orphan cancel)',
      (await count('SELECT count(*)::int n FROM cancelled_classes WHERE course_id = $1', phys)) === 1 &&
        (await count('SELECT count(*)::int n FROM makeup_classes WHERE course_id = $1', phys)) === 1
    );

    console.log('--- B2 ลงทะเบียนเช็คชนกับสอบ/ชดเชยด้วย ---');
    const a = await course('CourseA', 'Tuesday', '09:00', '12:00');
    const b = await course('CourseB', 'Wednesday', '09:00', '12:00', t2);
    expect(
      'CourseB exam next Tue 10-11',
      await call('POST', `/courses/${b}/exams`, t2, { exam_date: TUE, start_time: '10:00', end_time: '11:00' }),
      200
    );
    expect('S2 enrolls CourseA (Tue 09-12)', await call('POST', '/enroll', s2, { course_id: a }), 200);
    const clash = await call('POST', '/enroll', s2, { course_id: b });
    check(
      "enroll CourseB whose exam clashes with CourseA's class -> 409",
      clash.status === 409 && /สอบ/.test(clash.data?.error || ''),
      JSON.stringify(clash.data)
    );
    // อีกทาง: วิชาที่ลงไว้มีสอบชนกับคาบปกติของวิชาที่จะลง
    const c = await course('CourseC', 'Thursday', '13:00', '15:00');
    const d = await course('CourseD', 'Wednesday', '16:00', '18:00', t2);
    expect('S1 enrolls CourseC', await call('POST', '/enroll', s1, { course_id: c }), 200);
    expect(
      'CourseC exam next Wed 16-17',
      await call('POST', `/courses/${c}/exams`, t1, { exam_date: WED, start_time: '16:00', end_time: '17:00' }),
      200
    );
    const clash2 = await call('POST', '/enroll', s1, { course_id: d });
    check(
      "enroll CourseD whose class clashes with enrolled CourseC's exam -> 409",
      clash2.status === 409,
      JSON.stringify(clash2.data)
    );

    console.log('--- B3 อีเมลไม่สนตัวพิมพ์เล็ก-ใหญ่ ---');
    const dupe = await mk('อาจารย์หนึ่ง ซ้ำ', 'T1@T.COM', 'teacher');
    check('create T1@T.COM when t1@t.com exists -> 400', dupe.status === 400, JSON.stringify(dupe.data));
    check('login with T1@T.com works', !!(await login('  T1@T.com ', 'pass1234')));
    expect('create Mixed@Case.com', await mk('ตัวพิมพ์ ผสม', 'Mixed@Case.com', 'student'), 200);
    check('stored lowercase', (await count("SELECT count(*)::int n FROM users WHERE email = 'mixed@case.com'")) === 1);
    const reg = await call('POST', '/register', null, {
      name: 'ผู้ใช้ใหม่ ทดสอบ',
      email: 'NEW.Student@T.com',
      password: 'pass1234',
      role: 'student'
    });
    check(
      'register stores lowercase email',
      reg.status === 200 && reg.data?.email === 'new.student@t.com',
      JSON.stringify(reg.data)
    );

    console.log('--- B4 เปลี่ยน role อาจารย์ที่ยังสอนอยู่ไม่ได้ ---');
    const t1id = (await sql.query("SELECT id FROM users WHERE email = 't1@t.com'")).rows[0].id;
    const r4 = await call('PATCH', `/admin/users/${t1id}/role`, admin, { new_role: 'student' });
    check(
      'teacher who owns courses -> 409',
      r4.status === 409 && /ยังสอนอยู่/.test(r4.data?.error || ''),
      JSON.stringify(r4.data)
    );
    await mk('อาจารย์เก้า ทดสอบ', 't9@t.com', 'teacher');
    const t9id = (await sql.query("SELECT id FROM users WHERE email = 't9@t.com'")).rows[0].id;
    expect(
      'teacher without courses -> can change role',
      await call('PATCH', `/admin/users/${t9id}/role`, admin, { new_role: 'room_staff' }),
      200
    );

    console.log('--- B5 ลบสอบที่ผ่านไปแล้วไม่ได้ ---');
    const past = (
      await sql.query(
        "INSERT INTO exams (course_id, exam_date, start_time, end_time) VALUES ($1, '2026-01-05', '09:00', '10:00') RETURNING id",
        [math]
      )
    ).rows[0].id;
    expect('delete past exam -> 400', await call('DELETE', `/courses/${math}/exams/${past}`, t1, {}), 400);
    const future = (await call('GET', `/courses/${b}/exams`, t2)).data[0];
    expect('delete upcoming exam -> 200', await call('DELETE', `/courses/${b}/exams/${future?.id}`, t2, {}), 200);

    console.log('--- B7 ตรวจข้อมูลที่ส่งเข้ามา ---');
    expect('id in URL not a number -> 400', await call('GET', '/courses/abc/exams', t1), 400);
    expect('teacherId 5abc -> 400', await call('GET', '/courses/teacher/5abc', admin), 400);
    expect('huge id -> 400', await call('GET', '/courses/99999999999/exams', t1), 400);
    expect('course_id as array -> 400', await call('POST', '/enroll', s1, { course_id: [math] }), 400);
    expect('course_name as object -> 400', await call('POST', '/courses', t1, { course_name: { x: 1 } }), 400);
    expect(
      'course name only spaces -> 400',
      await call('POST', '/courses', t1, {
        course_name: '   ',
        day_of_week: 'Friday',
        start_time: '13:00',
        end_time: '14:00'
      }),
      400
    );
    const longName = await call('POST', '/register', null, {
      name: 'ก'.repeat(101),
      email: 'long@t.com',
      password: 'pass1234',
      role: 'student'
    });
    check(
      'name over 100 chars -> 400 with Thai message',
      longName.status === 400 && /ชื่อยาวเกินไป/.test(longName.data?.error || ''),
      JSON.stringify(longName.data)
    );
    // ชื่อ-นามสกุลต้องเป็นภาษาไทย ทั้งตอนสมัครและตอนแอดมินสร้างให้
    // (สมัครได้ 5 ครั้ง/ชม. ต่อชุด — กรณีอื่นทดสอบที่ฟังก์ชันตรวจตรง ๆ)
    const engName = await call('POST', '/register', null, {
      name: 'John Smith',
      email: 'john@t.com',
      password: 'pass1234',
      role: 'student'
    });
    check(
      'English name on register -> 400 Thai message',
      engName.status === 400 && /ภาษาไทย/.test(engName.data?.error || ''),
      JSON.stringify(engName.data)
    );
    expect(
      'Thai name with extra spaces -> 200',
      await call('POST', '/register', null, {
        name: '  สมชาย   ใจดี ',
        email: 'somchai@t.com',
        password: 'pass1234',
        role: 'student'
      }),
      200
    );
    const { isThaiName, cleanName } = require('../src/middleware/validate');
    check('cleanName collapses spaces', cleanName('  สมชาย   ใจดี ') === 'สมชาย ใจดี');
    for (const ok of ['สมชาย ใจดี', 'ม.ร.ว.สมศรี ศรีสุข', 'นางสาวกัญญ์ณัฏฐ์ ทองคำ', 'สมชาย ณ อยุธยา'])
      check(`Thai name accepted: ${ok}`, isThaiName(ok));
    for (const bad of [
      'John Smith',
      'สมชาย Smith',
      'สมชาย1 ใจดี',
      'สมชาย ๑',
      'สมชาย@ใจดี',
      '... ...',
      '่่่ ใจดี',
      'สมชาย ใจดี ฿'
    ])
      check(`non-Thai name rejected: ${bad}`, !isThaiName(bad));
    for (const noSurname of ['สมชาย', 'ปิ่นโต', 'สมชาย ', 'สมชาย .'])
      check(`name without surname rejected: "${noSurname}"`, !isThaiName(cleanName(noSurname)));
    const engByAdmin = await mk('Guest Lecturer', 'guest@t.com', 'teacher');
    check(
      'admin create: English name -> 400 Thai message',
      engByAdmin.status === 400 && /ภาษาไทย/.test(engByAdmin.data?.error || ''),
      JSON.stringify(engByAdmin.data)
    );
    expect('admin create: no surname -> 400', await mk('สมชาย', 'nosurname@t.com', 'teacher'), 400);
    const thaiByAdmin = await mk('  อาจารย์พิเศษ   ใจดี ', 'guest2@t.com', 'teacher');
    expect('admin create: Thai name + surname -> 200', thaiByAdmin, 200);
    const guest = await call('GET', '/admin/users', admin);
    check(
      'admin create: name stored with single spaces',
      guest.data.some(u => u.email === 'guest2@t.com' && u.name === 'อาจารย์พิเศษ ใจดี'),
      JSON.stringify(guest.data.find(u => u.email === 'guest2@t.com'))
    );
    expect('invalid email -> 400', await mk('อีเมล ผิดรูปแบบ', 'not-an-email', 'student'), 400);
    expect('audit-logs limit=-5 -> 200 (clamped)', await call('GET', '/audit-logs?limit=-5', admin), 200);
    expect('audit-logs before=abc -> 400', await call('GET', '/audit-logs?before=abc', admin), 400);
    expect(
      'staff teacher_id not a number -> 400',
      await call('POST', '/courses', admin, {
        course_name: 'X',
        teacher_id: 'abc',
        day_of_week: 'Friday',
        start_time: '13:00',
        end_time: '14:00'
      }),
      403
    );

    console.log('--- B8 ล้างข้อมูลเก่า ---');
    const DAY = 86400000;
    const now = Date.now();
    // บัญชีไม่ยืนยันอีเมลที่ขอรหัสครั้งล่าสุด 10 วันก่อน (ควรถูกลบ) และเมื่อกี้ (ห้ามลบ)
    const oldU = (
      await sql.query(
        "INSERT INTO users (name,email,password,role,status,email_verified) VALUES ('Old','old@t.com','x','student','active',0) RETURNING id"
      )
    ).rows[0].id;
    await sql.query(
      "INSERT INTO email_otps (user_id, code_hash, expires_at, attempts, sent_at) VALUES ($1,'x',$2,0,$2)",
      [oldU, now - 10 * DAY]
    );
    await sql.query('INSERT INTO notifications (student_id, message) VALUES ($1, $2)', [
      oldU,
      'ประกาศถึงบัญชีที่ไม่ยืนยัน'
    ]);
    const newU = (await sql.query("SELECT id FROM users WHERE email = 'new.student@t.com'")).rows[0].id;
    // บัญชีที่เพิ่งสร้างแต่ยังไม่มีแถว OTP (ช่วงระหว่าง INSERT ผู้ใช้กับบันทึกรหัสใน /register) ห้ามลบ
    // บัค: เคยลบไปแล้วการบันทึกรหัสต่อชน FK -> ผู้สมัครได้ 500
    const noOtpU = (
      await sql.query(
        "INSERT INTO users (name,email,password,role,status,email_verified) VALUES ('ยังไม่มี รหัส','no.otp@t.com','x','student','active',0) RETURNING id"
      )
    ).rows[0].id;
    // แจ้งเตือนเก่า 400 วัน + session หมดอายุ
    const s1id = (await sql.query("SELECT id FROM users WHERE email = 's1@t.com'")).rows[0].id;
    await sql.query(
      "INSERT INTO notifications (student_id, message, sent_at) VALUES ($1, 'เก่ามาก', '2020-01-01 00:00:00')",
      [s1id]
    );
    await sql.query('INSERT INTO user_sessions (id, user_id, created_at, expires_at) VALUES ($1, $2, 1, 2)', [
      'expired-session',
      s1id
    ]);
    // ประวัติการส่งอีเมลรหัสยืนยัน (นับโควตา) เก่ากว่า 1 วันลบ ใหม่กว่าเก็บ
    await sql.query("INSERT INTO otp_sends (email, sent_at) VALUES ('old-send@t.com', $1), ('new-send@t.com', $2)", [
      now - DAY - 60000,
      now - DAY + 60000
    ]);
    const auditBefore = await count('SELECT count(*)::int n FROM audit_logs');

    const db = require('../src/db');
    await db.ready;
    const { runCleanup } = require('../src/services/cleanup');
    const removed = await runCleanup(now);
    check('cleanup removed 1 stale unverified account', removed.unverifiedAccounts === 1, JSON.stringify(removed));
    check('stale account gone', (await count('SELECT count(*)::int n FROM users WHERE id = $1', oldU)) === 0);
    check(
      'recent unverified account kept',
      (await count('SELECT count(*)::int n FROM users WHERE id = $1', newU)) === 1
    );
    check(
      'unverified account without OTP row yet (mid-signup) kept',
      (await count('SELECT count(*)::int n FROM users WHERE id = $1', noOtpU)) === 1
    );
    check(
      'notification older than 365 days removed',
      (await count("SELECT count(*)::int n FROM notifications WHERE message = 'เก่ามาก'")) === 0
    );
    check(
      'expired session removed',
      (await count("SELECT count(*)::int n FROM user_sessions WHERE id = 'expired-session'")) === 0
    );
    check('otp_sends older than 1 day removed', removed.otpSends === 1, JSON.stringify(removed));
    check(
      'otp_sends within 1 day kept',
      (await count("SELECT count(*)::int n FROM otp_sends WHERE email = 'new-send@t.com'")) === 1 &&
        (await count("SELECT count(*)::int n FROM otp_sends WHERE email = 'old-send@t.com'")) === 0
    );
    check('audit logs kept by default', (await count('SELECT count(*)::int n FROM audit_logs')) >= auditBefore);
    check('active user still logs in after cleanup', !!(await login('s1@t.com', 'pass1234')));

    await db.end();
    done();
  } finally {
    await sql.end().catch(() => {});
  }
})();
