// ทดสอบสมัครซ้ำหลังสมัครไว้แต่ยังไม่ยืนยันอีเมล
// บัค (9 ต.ค. 2569): สมัครแล้วไม่ยืนยัน (เช่น พิมพ์อีเมลผิด) แล้วมาสมัครใหม่ด้วยเบอร์เดิม -> "เบอร์โทรนี้ถูกใช้ไปแล้ว"
// ต้องรอระบบลบบัญชีค้าง 7 วัน · แก้: เบอร์ที่ค้างในบัญชีไม่ยืนยันปล่อยให้คนที่สมัครใหม่
// ปรับ 13 ต.ค. 2569 (security-agent L2): เบอร์ย้ายตอน "ยืนยันอีเมลสำเร็จ" ไม่ใช่ตอนสมัคร (ตอนสมัครเก็บใน pending_phone)
// หมายเหตุ: สมัครได้ 5 ครั้ง/ชม. ต่อ IP ต่อชุด — ชุดนี้ใช้ /register ครบ 5 ครั้งพอดี
const { Client } = require('pg');
const { call, check, expect, done } = require('./helpers').suite();
const { readOtp, otpCount } = require('./helpers');

const reg = body => call('POST', '/register', null, { password: 'pass1234', role: 'student', ...body });

(async () => {
  const sql = new Client({ connectionString: process.env.DATABASE_URL });
  sql.on('error', () => {}); // server ทดสอบปิดแล้ว connection หลุด = ไม่เป็นไร
  await sql.connect();
  const phonesOf = async email =>
    (await sql.query('SELECT phone, pending_phone FROM users WHERE email = $1', [email])).rows[0];

  try {
    // [1] สมัครครั้งแรก ไม่ยืนยัน: อีเมล a (สมมติว่าพิมพ์ผิด) + เบอร์ P1
    expect('first signup (unverified)', await reg({ name: 'สมชาย ใจดี', email: 'a@t.com', phone: '0811111111' }), 200);

    // [2] สมัครใหม่ด้วยอีเมลที่ถูก (b) แต่เบอร์เดิม -> ต้องได้ และยืนยัน/ล็อกอินได้จริง
    const beforeB = otpCount('b@t.com');
    const r2 = await reg({ name: 'สมชาย ใจดี', email: 'b@t.com', phone: '0811111111' });
    check('new email + phone held by UNVERIFIED account -> 200', r2.status === 200, JSON.stringify(r2.data));
    if (r2.status === 200) {
      // ตอนสมัครยังไม่แย่งเบอร์: a ยังถือเบอร์อยู่ · b รอไว้ใน pending_phone
      const a = await phonesOf('a@t.com');
      const b = await phonesOf('b@t.com');
      check('signup does NOT take the phone yet: a still holds it', a.phone === '0811111111', JSON.stringify(a));
      check(
        'b waits with phone NULL + pending_phone',
        b.phone === null && b.pending_phone === '0811111111',
        JSON.stringify(b)
      );

      const code = await readOtp('b@t.com', { after: beforeB });
      expect(
        'verify new account',
        await call('POST', '/register/verify', null, { email: 'b@t.com', code, password: 'pass1234' }),
        200
      );
      // ยืนยันสำเร็จแล้วเบอร์ย้ายมา b · a (ที่ยังไม่ยืนยัน) ถูกปล่อยเบอร์
      const a2 = await phonesOf('a@t.com');
      const b2 = await phonesOf('b@t.com');
      check(
        'after verify: b has the phone, pending cleared',
        b2.phone === '0811111111' && b2.pending_phone === null,
        JSON.stringify(b2)
      );
      check('after verify: unverified a released the phone', a2.phone === null, JSON.stringify(a2));
      expect('login new account', await call('POST', '/login', null, { email: 'b@t.com', password: 'pass1234' }), 200);
    }

    // [3] สมัครทับอีเมลเดิมที่ยังไม่ยืนยัน (a) ด้วยรหัสผ่านใหม่ + เบอร์ใหม่ -> ยืนยันด้วยรหัสผ่านใหม่ได้
    const r3 = await reg({ name: 'สมชาย ใจดี', email: 'a@t.com', phone: '0822222222', password: 'newpass99' });
    check('same unverified email again (new password + phone) -> 200', r3.status === 200, JSON.stringify(r3.data));
    const codeA = await readOtp('a@t.com'); // รหัสล่าสุด (สมัครทับภายใน 60 วิ = รหัสเดิมยังใช้ได้)
    expect(
      'verify with NEW password works',
      await call('POST', '/register/verify', null, { email: 'a@t.com', code: codeA, password: 'newpass99' }),
      200
    );

    // [4] เบอร์ของบัญชีที่ยืนยันแล้ว ยังห้ามใช้ซ้ำ
    const r4 = await reg({ name: 'คนอื่น ทดสอบ', email: 'd@t.com', phone: '0822222222' });
    check(
      'phone of VERIFIED account still blocked -> 400',
      r4.status === 400 && /เบอร์โทร/.test(r4.data?.error || ''),
      JSON.stringify(r4.data)
    );

    // [5] แอดมินสร้างบัญชีด้วยเบอร์ที่ค้างในบัญชีไม่ยืนยัน -> ได้ (เบอร์ย้ายมาบัญชีใหม่ทันที เพราะเจ้าหน้าที่ล็อกอินแล้ว)
    expect(
      'unverified signup e holds phone',
      await reg({ name: 'ค้าง ไม่ยืนยัน', email: 'e@t.com', phone: '0833333333' }),
      200
    );
    const admin = (await call('POST', '/login', null, { email: 'admin@t.com', password: 'admin123' })).data.token;
    const newUser = (email, phone) =>
      call('POST', '/admin/users', admin, {
        name: 'สร้างโดย แอดมิน',
        email,
        phone,
        password: 'pass1234',
        role: 'student'
      });
    expect(
      'admin creates user with phone held by unverified account -> 200',
      await newUser('f@t.com', '0833333333'),
      200
    );
    const users = (await call('GET', '/admin/users', admin)).data;
    check(
      'phone moved to admin-created account, stale one cleared',
      users.find(u => u.email === 'f@t.com')?.phone === '0833333333' &&
        users.find(u => u.email === 'e@t.com')?.phone === null,
      JSON.stringify(users.filter(u => ['e@t.com', 'f@t.com'].includes(u.email)))
    );
    const dup = await newUser('g@t.com', '0833333333'); // f สร้างโดยแอดมิน = ยืนยันแล้ว
    check('admin: phone of verified account -> 400', dup.status === 400, JSON.stringify(dup.data));
  } finally {
    await sql.end();
  }

  done();
})();
