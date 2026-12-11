// ================= เชื่อมต่อ PostgreSQL =================
// ใช้งาน:  const db = require('../db');
//   db.get(sql, ...params)   แถวแรก (หรือ undefined)
//   db.all(sql, ...params)   ทุกแถว
//   db.run(sql, ...params)   INSERT / UPDATE / DELETE -> { changes, lastInsertRowid }
//   db.transaction(async () => { ... })   ทำหลายคำสั่งแบบ "ทั้งหมดหรือไม่เลย"
//   db.lock(key)   ใน transaction: ต่อคิวตามชื่อ key จนจบ transaction (กันคำขอพร้อมกันเช็ค-เขียนชนกัน)
// เขียน SQL ด้วย ? ได้เลย ตัวนี้แปลงเป็น $1, $2, ... ของ Postgres ให้
const fs = require('fs');
const path = require('path');
const { Pool, types } = require('pg');
const { AsyncLocalStorage } = require('async_hooks');
const config = require('../config');
const { resolveDatabaseSsl } = require('./ssl');

if (!config.database.url) {
  console.error('ไม่พบ DATABASE_URL ใน .env — ดูตัวอย่างใน .env.example');
  process.exit(1);
}

// COUNT(*) ของ Postgres เป็น bigint ซึ่ง pg ส่งกลับมาเป็นข้อความ -> แปลงเป็นตัวเลข
types.setTypeParser(20, v => parseInt(v, 10));

// SSL: ใช้หรือไม่ใช้ / ตรวจใบรับรองหรือไม่ (DATABASE_SSL, DATABASE_CA_CERT) — ดู db/ssl.js
const pool = new Pool(
  resolveDatabaseSsl({
    url: config.database.url,
    sslSetting: config.database.ssl,
    caCert: config.database.caCert
  })
);

// คำสั่งที่รันอยู่ใน db.transaction() จะใช้ connection เดียวกันโดยอัตโนมัติ
const txStore = new AsyncLocalStorage();

// เขียน SQL ด้วย ? เหมือนเดิม แล้วแปลงเป็น $1, $2, ... ของ Postgres
function toPg(sql) {
  let i = 0;
  return sql.replace(/\?/g, () => '$' + ++i);
}

function query(sql, params = []) {
  const client = txStore.getStore() || pool;
  return client.query(toPg(sql), params);
}

const db = {
  // แถวแรก (หรือ undefined ถ้าไม่เจอ)
  async get(sql, ...params) {
    return (await query(sql, params)).rows[0];
  },

  // ทุกแถว
  async all(sql, ...params) {
    return (await query(sql, params)).rows;
  },

  // INSERT / UPDATE / DELETE -> { changes, lastInsertRowid }
  // INSERT ที่ไม่มี RETURNING จะได้ RETURNING id ให้อัตโนมัติ (ตารางที่ไม่มีคอลัมน์ id ต้องเขียน RETURNING เอง)
  async run(sql, ...params) {
    const isInsert = /^\s*insert/i.test(sql) && !/returning/i.test(sql);
    const result = await query(isInsert ? `${sql} RETURNING id` : sql, params);
    return { changes: result.rowCount, lastInsertRowid: result.rows[0]?.id };
  },

  // ล็อกตามชื่อ (advisory lock) จนจบ transaction — คำขอที่ล็อกชื่อเดียวกันต้องต่อคิว
  // ใช้กับ "เช็คแล้วค่อยเขียน" ของค่าที่ห้ามซ้ำหรือต้องนับรวม เช่น เบอร์โทร ('phone:' + เบอร์) · ล็อกหลุดเองตอน COMMIT/ROLLBACK
  // ถ้าล็อกหลายชื่อในคำขอเดียว ต้องล็อกก่อนแตะแถวผู้ใช้เสมอและเรียงลำดับเดียวกันทุกที่ ไม่งั้นล็อกชนกันเอง (deadlock)
  async lock(key) {
    if (!txStore.getStore()) throw new Error('db.lock ต้องเรียกใน db.transaction() เท่านั้น');
    await query('SELECT pg_advisory_xact_lock(hashtext(?))', [String(key)]);
  },

  // ทำหลายคำสั่งแบบ "ทั้งหมดหรือไม่เลย" — fn โยน error เมื่อไหร่ ทุกอย่างย้อนกลับ
  async transaction(fn) {
    if (txStore.getStore()) return fn(); // อยู่ใน transaction อยู่แล้ว
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const result = await txStore.run(client, fn);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  },

  end: () => pool.end(),
  pool
};

// สร้าง/อัปเดตตารางตาม schema.sql (รันซ้ำได้) — ไฟล์อื่นรอให้เสร็จก่อนด้วย: await db.ready
const SCHEMA = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
db.ready = pool.query(SCHEMA);

module.exports = db;
