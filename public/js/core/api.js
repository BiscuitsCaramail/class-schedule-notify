// เรียก API ของ server (แนบ token ให้อัตโนมัติ)
// สำเร็จ = คืน JSON · ไม่สำเร็จ = โยน Error ที่มีข้อความภาษาไทยจาก server (err.data = response เต็ม)
// ต่อ server ไม่ได้ (เน็ตหลุด / server ล่ม) = Error ภาษาไทย code 'NETWORK' (ไม่ใช่ "Failed to fetch" ของเบราว์เซอร์)
import { session } from './session.js';

// token ใช้ไม่ได้แล้ว (401) -> ให้ main.js ตัดสินใจ (ออกจากระบบ) — แยกไว้แบบนี้เพื่อไม่ให้ import วนกัน
let onUnauthorized = () => {};
export function setUnauthorizedHandler(fn) {
  onUnauthorized = fn;
}

// คำขอที่รอนานเกิน SLOW_MS (เช่น server แผนฟรีกำลังตื่นจากหลับ ~50 วิ) -> แจ้งผู้ใช้ว่ากำลังรออะไร
// onSlow(true) ตอนเริ่มช้า · onSlow(false) เมื่อไม่มีคำขอที่ช้าค้างแล้ว — main.js ลงทะเบียนตัวแสดงข้อความ
export const SLOW_MS = 4000;
let onSlow = () => {};
let slowPending = 0;
export function setSlowHandler(fn) {
  onSlow = fn;
}

// ข้อความเมื่อ server ตอบมาแต่ไม่ใช่ JSON (proxy ของ hosting ตอบหน้า error เอง)
const statusMessage = status =>
  status >= 502 && status <= 504
    ? 'เซิร์ฟเวอร์ยังไม่พร้อม (อาจกำลังเริ่มทำงาน) กรุณาลองใหม่อีกครั้งในอีกสักครู่'
    : `เกิดข้อผิดพลาดที่เซิร์ฟเวอร์ (${status}) กรุณาลองใหม่อีกครั้ง`;

export async function api(method, path, body) {
  const headers = { 'Content-Type': 'application/json' };
  if (session) headers.Authorization = 'Bearer ' + session.token;

  let slow = false;
  const timer = setTimeout(() => {
    slow = true;
    if (slowPending++ === 0) onSlow(true);
  }, SLOW_MS);
  let res;
  try {
    res = await fetch(path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  } catch {
    const err = new Error('เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ — ตรวจสอบอินเทอร์เน็ตแล้วลองอีกครั้ง');
    err.code = 'NETWORK';
    throw err;
  } finally {
    clearTimeout(timer);
    if (slow && --slowPending === 0) onSlow(false);
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* response ไม่ใช่ JSON */
  }

  if (res.status === 401 && session) {
    const reason = data?.error || 'หมดเวลาการเข้าสู่ระบบ กรุณาเข้าสู่ระบบใหม่';
    onUnauthorized(reason);
    throw new Error(reason);
  }
  if (!res.ok) {
    const err = new Error(data?.error || statusMessage(res.status));
    err.data = data;
    throw err;
  }
  return data;
}
