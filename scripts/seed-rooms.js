// เพิ่มห้องเรียนเริ่มต้น 7 ห้อง (รันซ้ำได้ ห้องที่มีอยู่แล้วจะถูกข้าม)
// รัน: npm run seed:rooms
const db = require('../src/db');

// ห้องเริ่มต้น (ชุดเดียวกับที่ไฟล์ทดสอบอ้างถึง) แก้/เพิ่มได้ตามห้องจริง
const rooms = [
  { code: 'A101', building: 'อาคาร A', capacity: 40 },
  { code: 'A102', building: 'อาคาร A', capacity: 30 },
  { code: 'B203', building: 'อาคาร B', capacity: 60 },
  { code: 'B205', building: 'อาคาร B', capacity: 45 },
  { code: 'C301', building: 'อาคาร C', capacity: 35 },
  { code: 'D101', building: 'อาคาร D', capacity: 50 },
  { code: 'Hall A', building: 'หอประชุม', capacity: 200 }
];

// รันซ้ำได้ ห้องที่มีอยู่แล้วจะถูกข้าม (ไม่แก้ข้อมูลเดิม) — ON CONFLICT ชนกับ unique index ของ LOWER(code)
(async () => {
  try {
    await db.ready;
    let added = 0;
    for (const r of rooms) {
      const result = await db.run(
        'INSERT INTO rooms (code, building, capacity) VALUES (?, ?, ?) ON CONFLICT DO NOTHING',
        r.code,
        r.building,
        r.capacity
      );
      if (result.changes) {
        added++;
        console.log(`เพิ่มห้อง ${r.code} (${r.building}, ${r.capacity} ที่นั่ง)`);
      } else {
        console.log(`ข้ามห้อง ${r.code} (มีอยู่แล้ว)`);
      }
    }
    console.log(`เสร็จแล้ว: เพิ่มใหม่ ${added} ห้อง`);
  } catch (err) {
    console.error('เพิ่มห้องไม่สำเร็จ:', err.message);
    process.exitCode = 1;
  } finally {
    await db.end();
  }
})();
