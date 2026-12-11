// ขอ refresh token สำหรับส่งอีเมลผ่าน Gmail API (ทำครั้งเดียว ในเครื่องตัวเอง)
// รัน: npm run gmail-auth
// ก่อนรัน: ใส่ GMAIL_USER, GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET ใน .env (ขั้นตอนใน docs/DEPLOY-RENDER.md)
// สคริปต์จะ: เปิดหน้าอนุญาตของ Google -> รับรหัสกลับมาที่เครื่องนี้ -> บันทึก GMAIL_REFRESH_TOKEN ลง .env
//            -> ส่งอีเมลทดสอบหา GMAIL_USER · ไม่พิมพ์ค่าลับออกหน้าจอ
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const ENV_FILE = path.join(__dirname, '..', '.env');
require('dotenv').config({ path: ENV_FILE, quiet: true });
const { createGmailSender, SCOPE, TOKEN_URL } = require('../src/services/gmail-api');

const { GMAIL_USER, GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET } = process.env;
const missing = ['GMAIL_USER', 'GMAIL_CLIENT_ID', 'GMAIL_CLIENT_SECRET'].filter(k => !process.env[k]);
if (missing.length) {
  console.log(`ใส่ ${missing.join(', ')} ใน .env ก่อน (ดู docs/DEPLOY-RENDER.md หัวข้อส่งอีเมลผ่าน Gmail API)`);
  process.exit(1);
}

// แทนค่าเดิมใน .env (หรือเพิ่มต่อท้าย) โดยไม่แตะบรรทัดอื่น
function saveEnv(key, value) {
  const text = fs.existsSync(ENV_FILE) ? fs.readFileSync(ENV_FILE, 'utf8') : '';
  const line = `${key}=${value}`;
  const re = new RegExp(`^${key}=.*$`, 'm');
  // ส่งฟังก์ชันแทนข้อความ: ไม่งั้น $& $1 $$ ในค่า (เช่นใน token) ถูกตีความเป็นรูปแบบแทนที่ของ replace แล้วค่าใน .env เพี้ยน
  fs.writeFileSync(ENV_FILE, re.test(text) ? text.replace(re, () => line) : text.replace(/\n?$/, '\n') + line + '\n');
}

// ข้อความที่ใส่ลงหน้า HTML ต้อง escape — ค่า error จาก Google และ query string มาจากภายนอก
const escapeHtml = s =>
  String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function openBrowser(url) {
  const cmd =
    process.platform === 'win32'
      ? ['rundll32', ['url.dll,FileProtocolHandler', url]]
      : process.platform === 'darwin'
        ? ['open', [url]]
        : ['xdg-open', [url]];
  execFile(cmd[0], cmd[1], () => {}); // เปิดไม่ได้ก็ไม่เป็นไร ให้คัดลอกลิงก์เอง
}

// PKCE + state: กันคนอื่นสวมรอยส่งรหัสเข้ามาที่เครื่องเรา
const verifier = crypto.randomBytes(32).toString('base64url');
const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
const state = crypto.randomBytes(16).toString('hex');

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname !== '/') return res.writeHead(404).end();
  const reply = (msg, ok) => {
    res.writeHead(ok ? 200 : 400, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`<meta charset="utf-8"><p style="font:18px sans-serif;margin:40px">${escapeHtml(msg)}</p>`);
  };
  // ตรวจ state ก่อนทุกอย่าง: คำขอที่ไม่ได้มาจากหน้าอนุญาตของเรา (เช่น เว็บอื่นยิงมาที่พอร์ตนี้) ตอบ 400 แล้วรอคำขอจริงต่อ
  // ห้ามปิด server — ไม่งั้นใครก็ปิดสคริปต์เราได้ด้วยลิงก์เดียว
  if (url.searchParams.get('state') !== state) {
    return reply('คำขอนี้ไม่ได้มาจากหน้าอนุญาตของ Google ที่สคริปต์เปิดให้ — ใช้แท็บที่สคริปต์เปิดให้เท่านั้น', false);
  }
  try {
    if (url.searchParams.get('error')) throw new Error(`Google ปฏิเสธ: ${url.searchParams.get('error')}`);
    const r = await fetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code: url.searchParams.get('code'),
        client_id: GMAIL_CLIENT_ID,
        client_secret: GMAIL_CLIENT_SECRET,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
        code_verifier: verifier
      })
    });
    const data = await r.json();
    if (!data.refresh_token) {
      throw new Error(
        `ไม่ได้ refresh token (${data.error || 'ไม่ทราบสาเหตุ'}) — ลองใหม่ หรือถอนสิทธิ์แอปที่ myaccount.google.com/permissions แล้วรันอีกครั้ง`
      );
    }
    saveEnv('GMAIL_REFRESH_TOKEN', data.refresh_token);
    reply('✅ อนุญาตสำเร็จ — ปิดหน้านี้แล้วกลับไปดูหน้าต่าง Terminal', true);
    console.log('\n✅ บันทึก GMAIL_REFRESH_TOKEN ลง .env แล้ว — กำลังส่งอีเมลทดสอบ...');

    const send = createGmailSender({
      user: GMAIL_USER,
      clientId: GMAIL_CLIENT_ID,
      clientSecret: GMAIL_CLIENT_SECRET,
      refreshToken: data.refresh_token
    });
    const ok = await send(
      GMAIL_USER,
      'ทดสอบส่งอีเมล — ระบบตารางเรียน',
      'ถ้าได้รับอีเมลนี้ แปลว่าระบบส่งอีเมลผ่าน Gmail API ได้แล้ว'
    );
    console.log(
      ok
        ? `\nเสร็จแล้ว — เช็คกล่องจดหมาย ${GMAIL_USER}\n` +
            'ขั้นต่อไป: คัดลอก 3 ค่าจาก .env ไปใส่ Render > Environment แล้วกด Save and deploy\n' +
            '  GMAIL_CLIENT_ID · GMAIL_CLIENT_SECRET · GMAIL_REFRESH_TOKEN'
        : '\nได้ token แล้วแต่ส่งอีเมลทดสอบไม่สำเร็จ — ดูข้อความ error ด้านบน'
    );
    server.close();
    process.exitCode = ok ? 0 : 1;
  } catch (err) {
    reply(`❌ ${err.message}`, false);
    console.error('\n❌', err.message);
    server.close();
    process.exitCode = 1;
  }
});

let redirectUri;
server.listen(0, '127.0.0.1', () => {
  redirectUri = `http://127.0.0.1:${server.address().port}`;
  const auth = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  auth.search = new URLSearchParams({
    client_id: GMAIL_CLIENT_ID,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: SCOPE,
    access_type: 'offline', // ขอ refresh token
    prompt: 'consent', // ให้ได้ refresh token ใหม่ทุกครั้ง
    login_hint: GMAIL_USER,
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256'
  });
  console.log(`เปิดเบราว์เซอร์เพื่ออนุญาตให้ส่งอีเมลจาก ${GMAIL_USER}`);
  console.log('ถ้าเบราว์เซอร์ไม่เปิดเอง ให้คัดลอกลิงก์นี้ไปเปิด:\n\n' + auth + '\n');
  console.log('ถ้าขึ้น "Google hasn\'t verified this app" ให้กด Advanced > Go to ... (unsafe) — เป็นแอปของเราเอง');
  openBrowser(auth.toString());
});
