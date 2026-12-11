// ตัวช่วยที่ทุกชุดทดสอบใช้ร่วมกัน
// แต่ละชุดเรียก suite() ได้ { call, check, expect, done } — นับผ่าน/ไม่ผ่านแยกกันต่อชุด
const fs = require('fs');
const path = require('path');

const BASE_URL = `http://localhost:${process.env.PORT || 3999}`;
const SERVER_LOG = process.env.TEST_SERVER_LOG || path.join(__dirname, '.logs', 'server.log');
const sleep = ms => new Promise(r => setTimeout(r, ms));

// เรียก API แล้วคืน { status, data, headers } (data = null ถ้า response ไม่ใช่ JSON)
async function call(method, urlPath, token, body) {
  const r = await fetch(BASE_URL + urlPath, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
  let data;
  try {
    data = await r.json();
  } catch {
    data = null;
  }
  return { status: r.status, data, headers: r.headers };
}

function suite() {
  let pass = 0;
  let fail = 0;
  const record = (ok, line) => {
    ok ? pass++ : fail++;
    console.log(line);
  };

  // ตรวจเงื่อนไข: check('ข้อความ', เงื่อนไข, รายละเอียดเมื่อไม่ผ่าน)
  const check = (label, ok, extra = '') => record(ok, `${ok ? 'PASS' : 'FAIL'} ${label}${ok ? '' : ' -> ' + extra}`);

  // ตรวจ status code แล้วคืน data: expect('ข้อความ', await call(...), 200)
  const expect = (label, res, status) => {
    const ok = res.status === status;
    record(ok, `${ok ? 'PASS' : 'FAIL'} [${res.status}] ${label}${ok ? '' : ' -> ' + JSON.stringify(res.data)}`);
    return res.data;
  };

  // บรรทัดสรุปที่ tests/run.js อ่าน
  const done = () => console.log(`\n${pass} passed, ${fail} failed`);

  // ชุดทดสอบพังกลางทาง = นับเป็นไม่ผ่าน · ต้องออกเอง: ชุดที่เปิดการเชื่อมต่อค้างไว้ (เช่น pg Client) จะไม่มีวันจบ
  // ทำให้ npm test ค้างทั้งชุดแทนที่จะรายงานว่าล้ม (รอข้อความเขียนออกก่อนจึงออก ไม่งั้นบรรทัด FAIL หายเมื่อต่อท่อ)
  process.on('unhandledRejection', err => {
    console.log('FAIL crashed:', err?.stack || err);
    process.exitCode = 1;
    process.stdout.write('', () => process.exit(1));
  });

  return { call, check, expect, done };
}

// อ่านรหัส OTP ล่าสุดของอีเมลนี้จาก log ของ server ทดสอบ (ตอนทดสอบไม่ส่งอีเมลจริง server จึงพิมพ์ [OTP-DEV] แทน)
const escapeRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function otpCount(email) {
  const text = fs.existsSync(SERVER_LOG) ? fs.readFileSync(SERVER_LOG, 'utf8') : '';
  return (text.match(new RegExp(`\\[OTP-DEV\\][^\\n]*${escapeRe(email)}: `, 'g')) || []).length;
}
async function readOtp(email, { after = 0 } = {}) {
  const re = new RegExp(`\\[OTP-DEV\\][^\\n]*${escapeRe(email)}: (\\d{6})`, 'g');
  for (let i = 0; i < 40; i++) {
    const text = fs.existsSync(SERVER_LOG) ? fs.readFileSync(SERVER_LOG, 'utf8') : '';
    const codes = [...text.matchAll(re)].map(m => m[1]);
    if (codes.length > after) return codes[codes.length - 1];
    await sleep(100);
  }
  throw new Error('OTP not found in server log for ' + email);
}

// สมัคร + ยืนยัน OTP ให้เลย (คืนผล /register เหมือนเดิม)
async function registerVerified(callFn, body) {
  const before = otpCount(body.email);
  const reg = await callFn('POST', '/register', null, body);
  if (reg.status !== 200) return reg;
  const code = await readOtp(body.email, { after: before });
  const v = await callFn('POST', '/register/verify', null, { email: body.email, code, password: body.password });
  if (v.status !== 200) throw new Error('verify failed: ' + JSON.stringify(v.data));
  return reg;
}

module.exports = { suite, call, registerVerified, readOtp, otpCount, sleep, BASE_URL, JWT_SECRET: 'test-secret' };
