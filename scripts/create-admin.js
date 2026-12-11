// สร้างบัญชี admin คนแรก (สมัครเป็น admin ผ่านหน้าเว็บไม่ได้)
// รัน: node scripts/create-admin.js "ชื่อ นามสกุล" อีเมล รหัสผ่าน
const bcrypt = require('bcrypt');
const db = require('../src/db');
const { passwordProblem } = require('../src/utils/password');
const { cleanName, isThaiName, THAI_NAME_ERROR } = require('../src/middleware/validate');

const [, , rawName, rawEmail, password] = process.argv;
const name = cleanName(rawName);
const email = String(rawEmail || '')
  .trim()
  .toLowerCase();

if (!name || !email || !password) {
  console.log('วิธีใช้: node scripts/create-admin.js "ชื่อ นามสกุล" อีเมล รหัสผ่าน');
  process.exit(1);
}
if (!isThaiName(name)) {
  console.log(THAI_NAME_ERROR);
  process.exit(1);
}
if (passwordProblem(password)) {
  console.log(passwordProblem(password));
  process.exit(1);
}

(async () => {
  try {
    await db.ready;
    const hashed = await bcrypt.hash(password, 10);
    await db.run(
      `
      INSERT INTO users (name, email, password, role, status)
      VALUES (?, ?, ?, 'admin', 'active')
    `,
      name,
      email,
      hashed
    );
    console.log(`สร้าง admin ${email} สำเร็จ`);
  } catch (err) {
    console.error('สร้างไม่สำเร็จ:', err.message);
    process.exitCode = 1;
  } finally {
    await db.end();
  }
})();
