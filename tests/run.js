// รันชุดทดสอบทั้งหมด:      npm test
// เลือกบางชุด:             npm test -- rooms features
// แสดงทุกบรรทัด PASS:       npm test -- --verbose
//
// - เปิด PostgreSQL ชั่วคราวในเครื่อง (embedded-postgres เก็บข้อมูลที่ tests/.pgdata) — ไม่แตะฐานข้อมูลจริงใน .env
// - ไม่ส่งอีเมลจริง (ล้างค่า GMAIL_*) server จะพิมพ์รหัส OTP ลง log แทน
// - แต่ละชุด: ล้างฐานข้อมูล → สร้าง admin → เปิด server พอร์ต 3999 → รันชุดทดสอบ → ปิด server
const fs = require('fs');
const path = require('path');
const { spawn, execFileSync } = require('child_process');
const { Client } = require('pg');
const EmbeddedPostgres = require('embedded-postgres').default;

const ROOT = path.join(__dirname, '..');
const PG_DIR = path.join(__dirname, '.pgdata');
const LOG_DIR = path.join(__dirname, '.logs');
const SERVER_LOG = path.join(LOG_DIR, 'server.log');
const PG_PORT = 54330;
const DB_NAME = 'classschedule_test';
const DATABASE_URL = `postgres://test:test@localhost:${PG_PORT}/${DB_NAME}`;
const PORT = 3999;

const env = {
  ...process.env,
  NODE_ENV: 'test',
  PORT: String(PORT),
  DATABASE_URL,
  JWT_SECRET: 'test-secret',
  GMAIL_USER: '',
  GMAIL_APP_PASSWORD: '',
  GMAIL_CLIENT_ID: '',
  GMAIL_CLIENT_SECRET: '',
  GMAIL_REFRESH_TOKEN: '',
  // ค่าที่ทดสอบต้องคงที่ ไม่ขึ้นกับ .env ของเครื่อง (dotenv ไม่ทับค่าที่ตั้งไว้แล้ว แม้เป็นค่าว่าง)
  JWT_EXPIRES_IN: '1h', // ชุด remember-me นับอายุ token / session เป็นตัวเลขตายตัว (1 ชม. · 12 ชม. · 30 วัน)
  SESSION_MAX_HOURS: '12',
  REMEMBER_DAYS: '30',
  TRUST_PROXY: '1', // ชุด security-fixes ปลอม IP ด้วย X-Forwarded-For
  ALLOWED_EMAIL_DOMAINS: '', // ไม่จำกัดโดเมนอีเมลตอนสมัคร
  DATABASE_CA_CERT: '',
  TEST_SERVER_LOG: SERVER_LOG
};

const args = process.argv.slice(2);
const verbose = args.includes('--verbose');
const only = args.filter(a => !a.startsWith('--'));
const suites = fs
  .readdirSync(__dirname)
  .filter(f => f.endsWith('.test.js'))
  .filter(f => !only.length || only.some(name => f.startsWith(name)))
  .sort();

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function startPostgres() {
  const pg = new EmbeddedPostgres({
    databaseDir: PG_DIR,
    user: 'test',
    password: 'test',
    port: PG_PORT,
    persistent: true,
    initdbFlags: ['--encoding=UTF8', '--locale=C'], // ต้องเป็น UTF8 เพื่อเก็บภาษาไทย
    onLog: () => {}
  });
  if (!fs.existsSync(path.join(PG_DIR, 'PG_VERSION'))) await pg.initialise();
  await pg.start();
  const admin = new Client({ connectionString: `postgres://test:test@localhost:${PG_PORT}/postgres` });
  await admin.connect();
  const { rowCount } = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [DB_NAME]);
  if (!rowCount) await admin.query(`CREATE DATABASE ${DB_NAME} ENCODING 'UTF8' TEMPLATE template0`);
  await admin.end();
  return pg;
}

async function resetDb() {
  // กันพลาดล้างฐานข้อมูลจริง
  if (new URL(DATABASE_URL).hostname !== 'localhost') throw new Error('refusing to reset a non-local database');
  const c = new Client({ connectionString: DATABASE_URL });
  await c.connect();
  await c.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await c.end();
}

async function waitForServer(server) {
  for (let i = 0; i < 75; i++) {
    if (server.exitCode !== null) throw new Error(`server exited (code ${server.exitCode}) — see ${SERVER_LOG}`);
    try {
      await fetch(`http://localhost:${PORT}/`);
      return;
    } catch {
      await sleep(200);
    }
  }
  throw new Error(`server did not start — see ${SERVER_LOG}`);
}

function runSuite(file) {
  return new Promise(resolve => {
    const child = spawn(process.execPath, [path.join(__dirname, file)], { cwd: ROOT, env });
    let out = '';
    child.stdout.on('data', d => {
      out += d;
    });
    child.stderr.on('data', d => {
      out += d;
    });
    child.on('exit', code => resolve({ out, code }));
  });
}

// ปิดโปรแกรมพร้อมรหัสออกที่ถูกต้อง · ตั้ง process.exitCode เฉย ๆ ไม่พอ: async-exit-hook ของ embedded-postgres
// (ลงทะเบียนตั้งแต่ require ข้างบน) ทับรหัสออกเป็น 0 ตอน beforeExit ทำให้ npm test ตอบสำเร็จทั้งที่มีชุดทดสอบล้ม
// รอให้ข้อความที่ค้างเขียนออกจอเสร็จก่อน ไม่งั้นบรรทัดสรุปท้ายสุดอาจหายเมื่อต่อท่อ (pipe)
function finish(code) {
  process.stderr.write('', () => process.stdout.write('', () => process.exit(code)));
}

(async () => {
  if (!suites.length) {
    console.log('ไม่พบชุดทดสอบ:', only.join(', '));
    return 1;
  }
  // พอร์ตของ server ทดสอบต้องว่าง ไม่งั้นชุดทดสอบจะไปคุยกับ server ตัวอื่น
  const portBusy = await fetch(`http://localhost:${PORT}/`).then(
    () => true,
    () => false
  );
  if (portBusy) {
    console.error(`พอร์ต ${PORT} มีโปรแกรมอื่นใช้อยู่ (เช่น npm run dev ที่ตั้ง PORT=${PORT}) — ปิดก่อนแล้วรันใหม่`);
    return 1;
  }
  fs.mkdirSync(LOG_DIR, { recursive: true });
  const pg = await startPostgres();
  let totalPass = 0;
  let totalFail = 0;

  try {
    for (const file of suites) {
      await resetDb();
      execFileSync(process.execPath, ['scripts/create-admin.js', 'ผู้ดูแล ทดสอบ', 'admin@t.com', 'admin123'], {
        cwd: ROOT,
        env,
        stdio: 'ignore'
      });

      const log = fs.openSync(SERVER_LOG, 'w');
      const server = spawn(process.execPath, ['server.js'], { cwd: ROOT, env, stdio: ['ignore', log, log] });
      let result;
      try {
        await waitForServer(server);
        result = await runSuite(file);
      } finally {
        server.kill();
        if (server.exitCode === null) await new Promise(r => server.on('exit', r));
        fs.closeSync(log);
      }

      const summary = result.out.match(/(\d+) passed, (\d+) failed/);
      const failed = (result.out.match(/^FAIL/gm) || []).length;
      const passed = summary ? Number(summary[1]) : 0;
      const ok = summary && failed === 0 && result.code === 0;
      totalPass += passed;
      totalFail += failed + (summary ? 0 : 1);

      console.log(
        `${ok ? '✔' : '✘'} ${file.padEnd(32)} ${summary ? `${passed} passed, ${failed} failed` : 'did not finish'}`
      );
      const lines = result.out.split('\n').filter(l => (verbose ? l.trim() : /^FAIL|Error|crashed/.test(l)));
      if (lines.length) console.log(lines.map(l => '    ' + l).join('\n'));
    }
  } finally {
    await pg.stop();
  }

  console.log(`\n${totalPass} passed, ${totalFail} failed (${suites.length} suites)`);
  return totalFail ? 1 : 0;
})().then(finish, err => {
  console.error('ทดสอบไม่สำเร็จ:', err);
  finish(1);
});
