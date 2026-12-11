// ================= ไม่ให้ข้อมูลส่วนบุคคลหลุดลง log ของเซิร์ฟเวอร์ =================
// log บน hosting (เช่น Render) เห็นได้โดยคนที่ดูแลระบบ/ผู้ให้บริการ และมักถูกเก็บนาน — พิมพ์เท่าที่จำเป็นต่อการหาสาเหตุเท่านั้น

// somchai@mail.xxx.ac.th -> s***@mail.xxx.ac.th (เห็นโดเมนไว้ไล่ปัญหา เช่น อีเมลของคณะส่งไม่ถึง)
function maskEmail(email) {
  const text = String(email ?? '');
  const at = text.lastIndexOf('@');
  return at < 1 ? '***' : `${text[0]}***${text.slice(at)}`;
}

// ปิดบังอีเมลทุกอันที่โผล่ในข้อความ — error ของ SMTP / Gmail API มักย้ำที่อยู่ผู้รับกลับมา (เช่น "<a@b.com>: Recipient address rejected")
// ใช้กับ err.message ก่อนพิมพ์ลง log เสมอถ้าข้อความนั้นมาจากระบบอีเมล
function maskEmailsIn(text) {
  // ส่วนหน้า @ ห้ามมี / หรือ \ เพื่อไม่ไปแตะ path ของแพ็กเกจแบบ node_modules/@scope/pkg ใน stack trace
  return String(text ?? '').replace(/[^\s<>"',;()/\\]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g, maskEmail);
}

// บรรทัด log ของ SMS จำลอง — บน production ไม่พิมพ์เบอร์และข้อความ (นอก production พิมพ์เต็มไว้ดูตอนพัฒนา)
function smsLogLine(phone, message, production) {
  return production ? '📱 [จำลอง SMS] 1 ฉบับ' : `📱 [จำลอง SMS] ส่งไปเบอร์ ${phone}: "${message}"`;
}

// บรรทัด log ของ error 500 — พิมพ์เฉพาะที่ใช้หาสาเหตุ: วิธีเรียก + path (ไม่มี query string) + code / constraint ของ pg + message + stack
// ห้ามพิมพ์ err ทั้งก้อน: error ของ pg มี detail (เช่น "Key (phone)=(08...) already exists") และ parameters/where/query ที่มีข้อมูลส่วนตัว
// message ของ pg บอกแค่ชนิดปัญหา (เช่น duplicate key value violates unique constraint "users_phone_key") ไม่มีค่าที่ชน
function errorLogLine(method, path, err) {
  const e = err && typeof err === 'object' ? err : { message: String(err) };
  const tags = [e.code && `code=${e.code}`, e.constraint && `constraint=${e.constraint}`].filter(Boolean);
  const head = `[${method} ${path}]${tags.length ? ' ' + tags.join(' ') : ''}`;
  return `${head} ${maskEmailsIn(e.stack || e.message)}`;
}

module.exports = { maskEmail, maskEmailsIn, smsLogLine, errorLogLine };
