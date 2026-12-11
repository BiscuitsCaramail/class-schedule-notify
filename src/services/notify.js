// ================= แจ้งเตือน: อีเมล (ส่งจริง) + SMS (จำลอง) + บันทึกในระบบ =================
const nodemailer = require('nodemailer');
const db = require('../db');
const config = require('../config');
const { createGmailSender } = require('./gmail-api');
const { maskEmail, maskEmailsIn, smsLogLine } = require('../utils/privacy');

const { gmailUser, gmailAppPassword, gmailClientId, gmailClientSecret, gmailRefreshToken } = config.email;

// ช่องทางส่งอีเมล (เลือกอัตโนมัติจากค่าใน .env):
// 1) Gmail API ผ่าน HTTPS — ตั้ง GMAIL_CLIENT_ID/SECRET/REFRESH_TOKEN (ใช้บน Render แผนฟรีที่ปิดพอร์ต SMTP)
// 2) SMTP + App Password — ตั้ง GMAIL_APP_PASSWORD (ใช้ในเครื่อง / hosting ที่เปิดพอร์ตอีเมล)
const gmailApi =
  gmailUser && gmailClientId && gmailClientSecret && gmailRefreshToken
    ? createGmailSender({
        user: gmailUser,
        clientId: gmailClientId,
        clientSecret: gmailClientSecret,
        refreshToken: gmailRefreshToken
      })
    : null;

// timeout สั้น: พอร์ตถูกปิด/เน็ตมีปัญหา = ล้มเหลวใน ~10 วิ (ค่าเดิมของ nodemailer รอได้ถึง 2 นาที ผู้สมัครค้างหน้าจอ)
const transporter =
  !gmailApi && gmailUser && gmailAppPassword
    ? nodemailer.createTransport({
        service: 'gmail',
        auth: { user: gmailUser, pass: gmailAppPassword },
        connectionTimeout: 10000,
        greetingTimeout: 10000,
        socketTimeout: 20000
      })
    : null;

// ส่งอีเมล คืน true/false — ไม่โยน error (ส่งไม่ได้ก็ทำงานส่วนอื่นต่อ)
async function sendEmail(toEmail, subject, message) {
  if (gmailApi) return gmailApi(toEmail, subject, message);
  // log ปิดบังอีเมลผู้รับเสมอ (maskEmail) — เห็นแค่ตัวแรกกับโดเมนพอให้ไล่ปัญหาได้
  if (!transporter) {
    console.log(`✉️  [ไม่ได้ตั้งค่า Gmail] ข้ามการส่งอีเมลไปที่ ${maskEmail(toEmail)}`);
    return false;
  }
  try {
    await transporter.sendMail({ from: gmailUser, to: toEmail, subject, text: message });
    console.log(`✅ ส่ง Email ไปที่ ${maskEmail(toEmail)} สำเร็จ`);
    return true;
  } catch (err) {
    console.error(`❌ ส่ง Email ไปที่ ${maskEmail(toEmail)} ไม่สำเร็จ:`, maskEmailsIn(err.message));
    return false;
  }
}

// จำลองส่ง SMS (ยังไม่เสียเงินจริง แค่ log ไว้) — สลับเป็น Twilio ได้ที่นี่ที่เดียว
// บน production ไม่พิมพ์เบอร์และข้อความลง log (smsLogLine)
function sendSMS(toPhone, message) {
  console.log(smsLogLine(toPhone, message, config.isProduction));
  return true;
}

// ---------- คิวส่งอีเมลเบื้องหลัง ----------
// ส่งทีละฉบับตามลำดับ ต่อคิวกันทุกคำขอ (ไม่ยิงพร้อมกันจน mail server ปฏิเสธ) และผู้ใช้ไม่ต้องรอ
// ข้อจำกัด: ถ้า server ปิดระหว่างส่ง อีเมลที่ค้างคิวจะไม่ถูกส่ง (การแจ้งเตือนในระบบบันทึกไว้แล้วครบ)
let emailQueue = Promise.resolve();
let queuedEmails = 0;

function queueEmails(users, subject, message) {
  const to = users.map(u => u.email).filter(Boolean);
  if (!to.length) return;
  queuedEmails += to.length;
  emailQueue = emailQueue.then(async () => {
    for (const email of to) {
      await sendEmail(email, subject, message); // ไม่โยน error (ส่งไม่ได้ = log แล้วไปฉบับต่อไป)
      queuedEmails--;
    }
  });
}

// รอให้อีเมลในคิวส่งหมด (ใช้ตอนปิด server)
const emailsIdle = () => emailQueue;
const pendingEmailCount = () => queuedEmails;

// แจ้งเตือนผู้ใช้ทุกคนที่ระบุ (นักศึกษา อาจารย์ หรือ admin ก็ได้) — courseId เป็น null ได้ (เช่น ประกาศทั่วไป)
// 1) บันทึกลงตาราง notifications ทุกคนในคำสั่งเดียว (เมนูการแจ้งเตือนเห็นทันที)
// 2) ส่งอีเมลเบื้องหลัง ไม่ทำให้คำขอช้า (ประกาศถึง 500 คนเคยต้องรอหลายนาทีจนหมดเวลา)
// kind = ประเภท (cancel / makeup / exam / exam_cancel / restore / room / course) ให้หน้าเว็บแสดงไอคอน-สีตามประเภท
// date = วันที่ที่การเปลี่ยนแปลงมีผล (YYYY-MM-DD) ให้หน้าเว็บพาไปสัปดาห์นั้นในตาราง — ไม่ระบุก็ได้
async function notifyStudents(users, courseId, message, { kind = null, date = null } = {}) {
  if (!users.length) return;
  await db.run(
    'INSERT INTO notifications (student_id, course_id, message, kind, ref_date) SELECT unnest(?::int[]), ?, ?, ?, ?',
    users.map(u => u.id),
    courseId,
    message,
    kind,
    date
  );
  for (const user of users) if (user.phone) sendSMS(user.phone, message);
  queueEmails(users, 'แจ้งเตือนการเปลี่ยนแปลงตารางเรียน', message);
}

module.exports = { notifyStudents, sendEmail, emailsIdle, pendingEmailCount };
