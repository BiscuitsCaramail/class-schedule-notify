// ================= จุดเริ่มต้นของระบบ: เตรียมฐานข้อมูลแล้วเปิด server =================
// รัน: npm start (ใช้งานจริง) หรือ npm run dev (พัฒนา — แก้โค้ดแล้วรีสตาร์ทให้เอง)
const config = require('./src/config');

config.assertRequiredConfig();

const db = require('./src/db');
const { createApp } = require('./src/app');
const { emailsIdle, pendingEmailCount } = require('./src/services/notify');
const { startCleanup } = require('./src/services/cleanup');

// ปิด server (เช่น hosting deploy เวอร์ชันใหม่ ส่ง SIGTERM): หยุดรับคำขอใหม่ แล้วรออีเมลในคิวส่งให้หมดไม่เกิน 10 วินาที
function shutdown(server) {
  const left = pendingEmailCount();
  if (left) console.log(`กำลังปิด server — รอส่งอีเมลที่ค้างอยู่ ${left} ฉบับ`);
  server.close();
  const timeout = new Promise(resolve => setTimeout(resolve, 10000).unref());
  Promise.race([emailsIdle(), timeout]).finally(() => process.exit(0));
}

// รอสร้าง/อัปเดตตารางให้เสร็จก่อน แล้วค่อยเปิดรับคำขอ (hosting กำหนดพอร์ตผ่าน PORT)
db.ready
  .then(() => {
    const server = createApp().listen(config.port, () => {
      console.log(`Server กำลังทำงานที่ http://localhost:${config.port}`);
    });
    startCleanup(); // ล้าง session หมดอายุ / บัญชีไม่ยืนยัน / แจ้งเตือนเก่า ทุก 24 ชม.
    process.once('SIGTERM', () => shutdown(server));
    process.once('SIGINT', () => shutdown(server));
  })
  .catch(err => {
    console.error('เชื่อมต่อฐานข้อมูลไม่สำเร็จ:', err.message);
    process.exit(1);
  });
