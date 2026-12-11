// สร้าง/อัปเดตตารางทั้งหมดตาม src/db/schema.sql แล้วจบ (server ทำให้เองตอนเปิดอยู่แล้ว ใช้ตอนอยากเตรียมฐานข้อมูลก่อน)
// รัน: npm run db:init
const db = require('../src/db');

db.ready
  .then(() => console.log('สร้างตารางทั้งหมดเรียบร้อย!'))
  .catch(err => {
    console.error('สร้างตารางไม่สำเร็จ:', err.message);
    process.exitCode = 1;
  })
  .finally(() => db.end());
