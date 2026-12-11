// ดูแลการหมดอายุการล็อกอินระหว่างใช้งาน
// - ไม่มีการใช้งาน 30 นาที -> ออกจากระบบ (เตือนก่อน 2 นาที)
// - token อายุสั้น (server กำหนด) ต่ออายุให้อัตโนมัติระหว่างที่ยังใช้งานอยู่
// - server ไม่ให้ต่ออายุเกินเวลาสูงสุดนับจากล็อกอิน -> ต้องล็อกอินใหม่
// - แท็บอื่นออกจากระบบ / ต่ออายุ token -> แท็บนี้ตามด้วย
import { api } from '../core/api.js';
import { toast } from '../core/ui.js';
import {
  session,
  saveSession,
  adoptSession,
  tokenExpiresAt,
  markActivity,
  lastActivity,
  IDLE_LIMIT_MS,
  IDLE_WARN_MS,
  remembered,
  REFRESH_BEFORE_MS
} from '../core/session.js';
import { logout } from './auth.js';
import { showApp } from './router.js';

// คำเตือนก่อนออกจากระบบอัตโนมัติ — อยู่บนจอจนกว่าผู้ใช้จะกลับมาใช้งาน (ไม่หายเองแล้วออกจากระบบเงียบ ๆ)
let idleToast = null;
let refreshing = false;

const clearIdleWarning = () => {
  idleToast?.remove();
  idleToast = null;
};

async function sessionTick() {
  if (!session) return clearIdleWarning();
  const now = Date.now();
  const idle = now - lastActivity();

  // จดจำเครื่องนี้ (นักศึกษา) = ไม่ออกเองเมื่อไม่ใช้งาน · ที่เหลือ (ต่ออายุ token) ทำเหมือนกัน
  if (remembered()) {
    clearIdleWarning();
  } else if (idle >= IDLE_LIMIT_MS) {
    clearIdleWarning();
    logout(
      'ออกจากระบบอัตโนมัติ เนื่องจากไม่มีการใช้งานเกิน 30 นาที — ข้อมูลที่กรอกค้างไว้แต่ยังไม่ได้บันทึก ไม่ได้ถูกเก็บไว้'
    );
    return;
  }
  if (!remembered() && idle >= IDLE_LIMIT_MS - IDLE_WARN_MS) {
    if (!idleToast) {
      idleToast = toast(
        'ไม่มีการใช้งานนานแล้ว ระบบจะออกจากระบบในอีก 2 นาที — ถ้ากรอกข้อมูลค้างไว้ให้บันทึกก่อน แตะหน้าจอ ขยับเมาส์ หรือกดปุ่มใดก็ได้เพื่อใช้งานต่อ',
        'warn',
        { duration: 0 }
      );
    }
  } else {
    clearIdleWarning();
  }

  const exp = tokenExpiresAt(session.token);
  if (exp && now >= exp) {
    logout('หมดเวลาการเข้าสู่ระบบ กรุณาเข้าสู่ระบบใหม่');
    return;
  }
  // ใกล้หมดอายุ และผู้ใช้ยังใช้งานอยู่ -> ต่ออายุ
  if (exp && exp - now < REFRESH_BEFORE_MS && (remembered() || idle < IDLE_LIMIT_MS - IDLE_WARN_MS) && !refreshing) {
    refreshing = true;
    try {
      const r = await api('POST', '/auth/refresh');
      const roleChanged = r.user.role !== session.user.role;
      saveSession({ token: r.token, user: { ...session.user, ...r.user, remember: !!r.user.remember } }); // server เป็นคนตัดสินว่ายังจดจำเครื่องได้ไหม
      if (roleChanged) showApp(); // ถูกเปลี่ยน role ระหว่างใช้งาน -> โหลดเมนูใหม่
    } catch {
      /* 401 ถูกจัดการใน api() แล้ว */
    } finally {
      refreshing = false;
    }
  }
}

// เรียกครั้งเดียวจาก main.js
export function initSessionWatch() {
  // กลับมาใช้งาน = นับเวลาใหม่ และเอาคำเตือนออกทันที (ไม่ต้องรอรอบเช็คถัดไป)
  const onActivity = () => {
    markActivity();
    if (idleToast) clearIdleWarning();
  };
  ['mousemove', 'keydown', 'click', 'scroll', 'touchstart'].forEach(ev =>
    window.addEventListener(ev, onActivity, { passive: true })
  );
  setInterval(sessionTick, 20000);

  window.addEventListener('storage', e => {
    if (e.key !== 'session') return;
    if (!e.newValue) {
      if (session) logout('ออกจากระบบแล้วจากอีกแท็บหนึ่ง', { revoke: false });
    } else {
      adoptSession(e.newValue);
    }
  });
}
