// ================= เลือกวิธีเชื่อมต่อฐานข้อมูลแบบเข้ารหัส (SSL) =================
// แยกจาก db/index.js เพื่อทดสอบได้โดยไม่ต้องต่อฐานข้อมูลจริง
const LOCAL_HOSTS = ['localhost', '127.0.0.1', '::1'];

// เนื้อ PEM ที่ใส่ในตัวแปรสภาพแวดล้อมมักเป็นบรรทัดเดียวที่ใช้ตัวอักษร \n แทนการขึ้นบรรทัดใหม่ -> แปลงกลับ
const normalizeCaCert = value => (value ? String(value).replace(/\\n/g, '\n').trim() : '');

// คืน { connectionString, ssl } สำหรับ new Pool(...)
// - ฐานข้อมูลในเครื่อง (localhost) ไม่ใช้ SSL, ฐานข้อมูลบน cloud (เช่น Supabase) ใช้เสมอ · บังคับเองได้ด้วย sslSetting 'true'/'false'
// - เอา ?sslmode=... ออกจาก URL เพราะ pg จะใช้ค่านั้นทับการตั้งค่านี้ แล้วตรวจใบรับรองแบบเข้มจนต่อ Supabase ไม่ได้
// - ไม่มี caCert: rejectUnauthorized false = เข้ารหัสการเชื่อมต่อ แต่ไม่ตรวจว่าใบรับรองออกโดยผู้ออกที่เครื่องรู้จัก
// - มี caCert (DATABASE_CA_CERT): ตรวจใบรับรองกับ CA นั้นจริง กันคนกลางปลอมตัวเป็นฐานข้อมูล
function resolveDatabaseSsl({ url, sslSetting, caCert }) {
  const dbUrl = new URL(url);
  const sslMode = dbUrl.searchParams.get('sslmode');
  dbUrl.searchParams.delete('sslmode');
  const isLocal = LOCAL_HOSTS.includes(dbUrl.hostname);
  const useSsl = sslSetting ? sslSetting === 'true' : sslMode ? sslMode !== 'disable' : !isLocal;

  const ca = normalizeCaCert(caCert);
  let ssl = false;
  if (useSsl) ssl = ca ? { ca, rejectUnauthorized: true } : { rejectUnauthorized: false };
  return { connectionString: dbUrl.toString(), ssl };
}

module.exports = { resolveDatabaseSsl, normalizeCaCert };
