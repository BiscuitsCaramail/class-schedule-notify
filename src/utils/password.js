// ================= กติการหัสผ่าน (ใช้ที่เดียวกันทุกจุดที่ตั้งรหัสผ่าน) =================
const PASSWORD_MIN_LENGTH = 8;
// bcrypt ใช้แค่ 72 ไบต์แรก ส่วนที่เกินจะถูกตัดทิ้งเงียบ ๆ — ห้ามยาวเกิน (ภาษาไทย 1 ตัว = 3 ไบต์)
const PASSWORD_MAX_BYTES = 72;

// คืนข้อความบอกปัญหา หรือ null ถ้าใช้ได้
function passwordProblem(password) {
  if (typeof password !== 'string' || !password) return 'กรุณากรอกรหัสผ่าน';
  if (password.length < PASSWORD_MIN_LENGTH) return `รหัสผ่านต้องยาวอย่างน้อย ${PASSWORD_MIN_LENGTH} ตัวอักษร`;
  if (Buffer.byteLength(password) > PASSWORD_MAX_BYTES) {
    return 'รหัสผ่านยาวเกินไป (ไม่เกิน 72 ตัวอักษรภาษาอังกฤษ หรือประมาณ 24 ตัวอักษรภาษาไทย)';
  }
  return null;
}

module.exports = { PASSWORD_MIN_LENGTH, passwordProblem };
