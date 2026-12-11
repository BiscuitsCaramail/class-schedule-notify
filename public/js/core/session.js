// session การเข้าสู่ระบบ (token + ข้อมูลผู้ใช้) และเวลาที่ใช้งานล่าสุด
// เก็บใน localStorage เพื่อให้ทุกแท็บใช้ร่วมกัน (ออกจากระบบแท็บหนึ่ง แท็บอื่นออกตาม)

// ไม่มีการใช้งาน 30 นาที -> ออกจากระบบ (เตือนก่อน 2 นาที) · token ใกล้หมดอายุ 10 นาที -> ต่ออายุ
export const IDLE_LIMIT_MS = 30 * 60 * 1000;
export const IDLE_WARN_MS = 2 * 60 * 1000;
export const REFRESH_BEFORE_MS = 10 * 60 * 1000;

export let session = null;
try {
  session = JSON.parse(localStorage.getItem('session'));
} catch {
  session = null;
}

export const me = () => session.user;

// นักศึกษาที่ติ๊ก "จดจำเครื่องนี้" — ไม่ออกจากระบบเองเมื่อไม่ใช้งาน (server ให้ token อายุยาว และถอนได้ทันทีเหมือนเดิม)
export const remembered = () => !!session?.user?.remember;

// อีเมลที่ใช้เข้าสู่ระบบสำเร็จล่าสุด — กรอกให้ในหน้าเข้าสู่ระบบครั้งถัดไป (พิมพ์แค่รหัสผ่าน)
export function lastEmail() {
  try {
    return localStorage.getItem('lastEmail') || '';
  } catch {
    return '';
  }
}
export function saveLastEmail(email) {
  try {
    localStorage.setItem('lastEmail', email);
  } catch {
    /* ไม่เป็นไร */
  }
}
export function clearLastEmail() {
  try {
    localStorage.removeItem('lastEmail');
  } catch {
    /* ไม่เป็นไร */
  }
}

// หลังเข้าสู่ระบบสำเร็จ: จำอีเมลไว้เฉพาะเมื่อ server ยืนยันว่าเป็น session "จดจำเครื่องนี้" (user.remember)
// ไม่งั้นลบทิ้ง — เครื่องสาธารณะคนถัดไปจะได้ไม่เห็นอีเมลของคนก่อน (รวมค่าที่เหลือจากเวอร์ชันเก่าที่จำทุกคน)
export function rememberLastEmail(user, email) {
  if (user?.remember) saveLastEmail(email);
  else clearLastEmail();
}

// หลังออกจากระบบ: กดออกเอง = ลบเสมอ · ออกอัตโนมัติ (ไม่ได้ใช้งาน / หมดอายุ / ถูกเพิกถอน) = ลบ เว้นแต่เป็นเครื่องที่ติ๊ก
// "จดจำเครื่องนี้" ไว้ เจ้าของสั่งให้เครื่องนี้จำเขาเอง กลับมาแล้วไม่ต้องพิมพ์อีเมลใหม่
export function forgetLastEmailOnLogout({ manual, wasRemembered }) {
  if (manual || !wasRemembered) clearLastEmail();
}

export function saveSession(s) {
  session = s;
  try {
    s ? localStorage.setItem('session', JSON.stringify(s)) : localStorage.removeItem('session');
  } catch {
    /* ไม่เป็นไร */
  }
}

// อีกแท็บต่ออายุ token -> ใช้ค่าล่าสุดตาม (ไม่ต้องเขียนกลับ)
export function adoptSession(json) {
  try {
    session = JSON.parse(json);
  } catch {
    /* ไม่เป็นไร */
  }
}

// อ่านเวลาหมดอายุ (exp) จาก payload ของ JWT เป็นมิลลิวินาที (อ่านไม่ได้ = 0)
export function tokenExpiresAt(token) {
  try {
    const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    return payload.exp * 1000;
  } catch {
    return 0;
  }
}

// ---------- เวลาใช้งานล่าสุด (นับร่วมกันทุกแท็บ) ----------
let lastActivityMem = Date.now();

export function markActivity() {
  const now = Date.now();
  if (now - lastActivityMem < 15000) return; // ไม่ต้องเขียนถี่
  lastActivityMem = now;
  try {
    localStorage.setItem('lastActivity', String(now));
  } catch {
    /* ไม่เป็นไร */
  }
}

export function lastActivity() {
  try {
    return Math.max(Number(localStorage.getItem('lastActivity')) || 0, lastActivityMem);
  } catch {
    return lastActivityMem;
  }
}

// เริ่มนับใหม่ทันที (หลังล็อกอิน / เปิดหน้าเว็บ)
export function resetActivity() {
  lastActivityMem = 0;
  markActivity();
}

// เวลาใช้งานล่าสุดที่บันทึกไว้ก่อนเปิดหน้านี้ (0 = ไม่มี)
export function storedLastActivity() {
  try {
    return Number(localStorage.getItem('lastActivity')) || 0;
  } catch {
    return 0;
  }
}
