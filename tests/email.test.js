// ทดสอบส่งอีเมลผ่าน Gmail API (src/services/gmail-api.js) — ใช้ fetch ปลอม ไม่ส่งอีเมลจริง
// บัค: Render แผนฟรีปิดพอร์ต SMTP -> สมัครแล้วค้างหน้าจอ ~2 นาที และไม่ได้อีเมล -> เปลี่ยนเป็น Gmail API ทาง HTTPS
const { check, done } = require('./helpers').suite();
const { createGmailSender, buildRaw } = require('../src/services/gmail-api');

const quiet = { log() {}, error() {} };
const json = (status, body) => ({ status, ok: status < 400, json: async () => body });

// fetch ปลอม: จำคำขอทั้งหมด แล้วตอบตามคิวที่กำหนด
function fakeFetch(responses) {
  const calls = [];
  const fn = async (url, opts) => {
    calls.push({ url, opts });
    const next = responses.shift();
    if (next instanceof Error) throw next;
    return next;
  };
  fn.calls = calls;
  return fn;
}
const sender = (fetchImpl, log = quiet) =>
  createGmailSender({ user: 'me@gmail.com', clientId: 'cid', clientSecret: 'sec', refreshToken: 'rt', fetchImpl, log });

(async () => {
  // ---- เนื้ออีเมล: หัวเรื่องภาษาไทยถูกเข้ารหัส + base64url (ไม่มี + / =) ----
  const raw = await buildRaw({ from: 'me@gmail.com', to: 'a@b.com', subject: 'รหัสยืนยัน', text: 'สวัสดี' });
  check('raw is base64url (no + / =)', !/[+/=]/.test(raw));
  const mime = Buffer.from(raw, 'base64url').toString();
  check('Thai subject MIME-encoded', /Subject: =\?UTF-8\?B\?/.test(mime), mime.slice(0, 200));
  check('from/to headers present', mime.includes('From: me@gmail.com') && mime.includes('To: a@b.com'));

  // ---- ส่งสำเร็จ: ขอ token 1 ครั้ง แล้วส่ง ----
  const f = fakeFetch([json(200, { access_token: 'AT1', expires_in: 3600 }), json(200, { id: 'm1' })]);
  let send = sender(f);
  check('send ok -> true', (await send('a@b.com', 'หัวเรื่อง', 'ข้อความ')) === true);
  check('token request uses refresh_token grant', String(f.calls[0].opts.body).includes('grant_type=refresh_token'));
  check('send uses Bearer token', f.calls[1].opts.headers.Authorization === 'Bearer AT1');
  check('send posts raw JSON', typeof JSON.parse(f.calls[1].opts.body).raw === 'string');
  check(
    'requests have timeout signal',
    f.calls.every(c => c.opts.signal)
  );

  // ---- ส่งฉบับที่ 2 ใช้ token เดิม (ไม่ขอใหม่ทุกฉบับ) ----
  const f2 = fakeFetch([json(200, { access_token: 'AT1', expires_in: 3600 }), json(200, {}), json(200, {})]);
  send = sender(f2);
  await send('a@b.com', 's', 't');
  await send('c@d.com', 's', 't');
  check(
    'token cached across sends (3 requests for 2 emails)',
    f2.calls.length === 3,
    f2.calls.map(c => c.url)
  );

  // ---- 401 ตอนส่ง -> ขอ token ใหม่แล้วลองอีกครั้งเดียว ----
  const f3 = fakeFetch([
    json(200, { access_token: 'OLD', expires_in: 3600 }),
    json(401, { error: { message: 'Invalid Credentials' } }),
    json(200, { access_token: 'NEW', expires_in: 3600 }),
    json(200, {})
  ]);
  check('401 -> refresh + retry -> true', (await sender(f3)('a@b.com', 's', 't')) === true);
  check('retry used new token', f3.calls[3].opts.headers.Authorization === 'Bearer NEW');

  // ---- refresh token ใช้ไม่ได้ -> false + บอกวิธีแก้ ----
  const errors = [];
  const log = { log() {}, error: m => errors.push(m) };
  const f4 = fakeFetch([json(400, { error: 'invalid_grant' })]);
  check('invalid_grant -> false', (await sender(f4, log)('a@b.com', 's', 't')) === false);
  check('invalid_grant message tells how to fix', /npm run gmail-auth/.test(errors.join(' ')), errors.join(' '));

  // ---- Google ไม่ตอบ (timeout) -> false ไม่ค้าง ----
  const timeout = Object.assign(new Error('timeout'), { name: 'TimeoutError' });
  errors.length = 0;
  const f5 = fakeFetch([timeout]);
  check('timeout -> false', (await sender(f5, log)('a@b.com', 's', 't')) === false);
  check('timeout message in Thai', /ไม่ตอบภายในเวลา/.test(errors.join(' ')), errors.join(' '));

  // ---- Gmail ปฏิเสธ (เช่น เกินโควตา) -> false ----
  const f6 = fakeFetch([
    json(200, { access_token: 'AT', expires_in: 3600 }),
    json(429, { error: { message: 'quota' } })
  ]);
  check('send rejected (429) -> false', (await sender(f6, quiet)('a@b.com', 's', 't')) === false);

  done();
})();
