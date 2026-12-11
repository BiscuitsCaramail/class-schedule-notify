// ข้อมูลตัวอย่างสำหรับทดลองระบบ: ผู้ใช้ role ละ 3 คน (6 role = 18 บัญชี) + วิชา 5 วิชา + นักศึกษาลงทะเบียนวิชา
// รัน: npm run seed:demo                       (รหัสผ่านทุกบัญชี demo1234)
//      npm run seed:demo -- --password รหัสอื่น  (อย่างน้อย 8 ตัว)
// - รันซ้ำได้: อีเมล/ชื่อวิชาที่มีอยู่แล้วจะถูกข้าม ไม่แก้ข้อมูลเดิม
// - บัญชีพร้อมใช้ทันที (ยืนยันอีเมลแล้ว, active) · อีเมลเป็น @example.com (โดเมนสำหรับตัวอย่าง ไม่มีใครได้รับจริง)
// - ห้องประจำวิชาใช้ห้องจาก npm run seed:rooms ถ้ายังไม่มีห้องนั้น วิชาจะไม่มีห้อง
// - ⚠️ ทุกบัญชีใช้รหัสผ่านเดียวกันที่รู้กันทั่วไป ห้ามรันบนระบบที่ใช้งานจริง (production ต้องใส่ --force)
const bcrypt = require('bcrypt');
const db = require('../src/db');
const config = require('../src/config');
const { passwordProblem } = require('../src/utils/password');

const args = process.argv.slice(2);
const argValue = name => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const password = argValue('--password') || 'demo1234';

const USERS = {
  student: ['นายสมชาย ใจดี', 'นางสาวสุดารัตน์ แสงทอง', 'นายวีรภัทร มั่นคง'],
  teacher: ['อ.ดร.วิภาวดี สอนดี', 'อ.ประเสริฐ วิชาการ', 'อ.กมลวรรณ รักเรียน'],
  academic_staff: ['นางสาวพิมพ์ชนก จัดตาราง', 'นายธนพล ทะเบียนดี', 'นางสาวอรอุมา ศึกษากิจ'],
  room_staff: ['นายสุรชัย ดูแลห้อง', 'นางสาวจันทร์เพ็ญ อาคารสถาน', 'นายอนุชา จองห้อง'],
  system_admin: ['นายกิตติพงษ์ ระบบดี', 'นางสาวณัฐธิดา ไอทีดี', 'นายภาณุวัฒน์ เซิร์ฟเวอร์'],
  admin: ['นายวรวุฒิ บริหาร', 'นางสาวปิยะดา อนุมัติ', 'นายชยพล ผู้ดูแล']
};
// ส่วนหน้าของอีเมล เช่น student1@example.com, roomstaff2@example.com
const EMAIL_PREFIX = {
  student: 'student',
  teacher: 'teacher',
  academic_staff: 'academic',
  room_staff: 'roomstaff',
  system_admin: 'sysadmin',
  admin: 'admin'
};

// teacher = ลำดับอาจารย์ (1-3) · วัน/เวลา/ห้องไม่ชนกันทั้งฝั่งอาจารย์และห้อง
const COURSES = [
  { name: 'การเขียนโปรแกรมเบื้องต้น', teacher: 1, day: 'Monday', start: '09:00', end: '12:00', room: 'A101' },
  { name: 'ระบบฐานข้อมูล', teacher: 1, day: 'Wednesday', start: '13:00', end: '16:00', room: 'B203' },
  { name: 'คณิตศาสตร์ดิสครีต', teacher: 2, day: 'Tuesday', start: '09:00', end: '12:00', room: 'A102' },
  { name: 'การพัฒนาเว็บแอปพลิเคชัน', teacher: 2, day: 'Thursday', start: '13:00', end: '16:00', room: 'C301' },
  { name: 'เครือข่ายคอมพิวเตอร์', teacher: 3, day: 'Friday', start: '09:00', end: '12:00', room: 'B205' }
];

// การลงทะเบียน: นักศึกษาคนที่ 1-3 ลงวิชาไหนบ้าง (ลำดับใน COURSES เริ่มที่ 0) — ทุกวิชาอยู่คนละวัน จึงไม่ชนกัน
// แต่ละวิชามีนักศึกษาอย่างน้อย 1 คน และแต่ละคนลงคนละชุด จะได้เห็นตารางที่ต่างกัน
const ENROLLMENTS = {
  1: [0, 1, 2],
  2: [0, 3, 4],
  3: [1, 2, 3, 4]
};

if (config.isProduction && !args.includes('--force')) {
  console.error('ห้ามใส่ข้อมูลตัวอย่างในระบบที่ใช้งานจริง (NODE_ENV=production) — ถ้าแน่ใจให้ใส่ --force');
  process.exit(1);
}
if (passwordProblem(password)) {
  console.error(passwordProblem(password));
  process.exit(1);
}

(async () => {
  try {
    await db.ready;
    const hashed = await bcrypt.hash(password, 10);
    const teacherIds = [];
    let addedUsers = 0;
    let addedCourses = 0;

    console.log('== ผู้ใช้ ==');
    for (const [role, names] of Object.entries(USERS)) {
      for (const [i, name] of names.entries()) {
        const email = `${EMAIL_PREFIX[role]}${i + 1}@example.com`;
        const existing = await db.get('SELECT id FROM users WHERE email = ?', email);
        let id = existing?.id;
        if (existing) {
          console.log(`ข้าม  ${email.padEnd(24)} (มีอยู่แล้ว)`);
        } else {
          id = (
            await db.run(
              "INSERT INTO users (name, email, password, role, status, email_verified) VALUES (?, ?, ?, ?, 'active', 1)",
              name,
              email,
              hashed,
              role
            )
          ).lastInsertRowid;
          addedUsers++;
          console.log(`เพิ่ม ${email.padEnd(24)} ${name}`);
        }
        if (role === 'teacher') teacherIds.push(id);
      }
    }

    console.log('\n== วิชา ==');
    for (const c of COURSES) {
      if (await db.get('SELECT id FROM courses WHERE course_name = ?', c.name)) {
        console.log(`ข้าม  ${c.name} (มีอยู่แล้ว)`);
        continue;
      }
      const room = await db.get('SELECT code FROM rooms WHERE LOWER(code) = LOWER(?) AND is_active = 1', c.room);
      await db.run(
        'INSERT INTO courses (course_name, teacher_id, day_of_week, start_time, end_time, room) VALUES (?, ?, ?, ?, ?, ?)',
        c.name,
        teacherIds[c.teacher - 1],
        c.day,
        c.start,
        c.end,
        room?.code ?? null
      );
      addedCourses++;
      console.log(
        `เพิ่ม ${c.name} · teacher${c.teacher} · ${c.day} ${c.start}-${c.end} · ${room ? `ห้อง ${room.code}` : `ไม่มีห้อง (ยังไม่มี ${c.room} — รัน npm run seed:rooms ก่อน)`}`
      );
    }

    // ใช้ id ปัจจุบันจากอีเมล/ชื่อวิชา (ใช้ได้แม้ผู้ใช้หรือวิชาถูกสร้างไว้จากการรันครั้งก่อน)
    console.log('\n== การลงทะเบียน ==');
    let addedEnrollments = 0;
    for (const [n, courseIdx] of Object.entries(ENROLLMENTS)) {
      const student = await db.get('SELECT id FROM users WHERE email = ?', `student${n}@example.com`);
      for (const idx of courseIdx) {
        const course = await db.get('SELECT id FROM courses WHERE course_name = ?', COURSES[idx].name);
        if (!student || !course) continue;
        const exists = await db.get(
          'SELECT 1 FROM enrollments WHERE student_id = ? AND course_id = ?',
          student.id,
          course.id
        );
        if (exists) continue;
        await db.run('INSERT INTO enrollments (student_id, course_id) VALUES (?, ?)', student.id, course.id);
        addedEnrollments++;
      }
      console.log(`student${n}: ${courseIdx.map(i => COURSES[i].name).join(', ')}`);
    }

    console.log(
      `\nเสร็จแล้ว: เพิ่มผู้ใช้ ${addedUsers} คน, วิชา ${addedCourses} วิชา, การลงทะเบียน ${addedEnrollments} รายการ`
    );
    if (addedUsers) {
      console.log(
        `เข้าสู่ระบบด้วย เช่น student1@example.com / teacher1@example.com / admin1@example.com · รหัสผ่าน ${argValue('--password') ? '(ตามที่ระบุ)' : 'demo1234'}`
      );
    }
  } catch (err) {
    console.error('ใส่ข้อมูลตัวอย่างไม่สำเร็จ:', err.message);
    process.exitCode = 1;
  } finally {
    await db.end();
  }
})();
