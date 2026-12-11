// ================= จุดเริ่มต้นของหน้าเว็บ =================
// ผูก event ทั้งหมดครั้งเดียว แล้วเลือกว่าจะแสดงหน้าเข้าสู่ระบบหรือหน้าหลัก
//
// โครงสร้างโฟลเดอร์ js/
//   core/        ส่วนพื้นฐาน: ค่าคงที่ จัดรูปแบบ session เรียก API ชิ้นส่วน UI เมนู
//   components/  ส่วนแสดงผลที่ใช้หลายหน้า: ตารางรายสัปดาห์ กราฟ ตัวเลือกช่วงวันที่
//   pages/       หน้าของแต่ละกลุ่มผู้ใช้
//   app/         router หน้าเข้าสู่ระบบ ตัวจับเวลา session ธีม
import { $ } from './core/dom.js';
import { setUnauthorizedHandler, setSlowHandler } from './core/api.js';
import { setRouteHandler, route } from './core/nav.js';
import { initUi, setConflictPeek, toast } from './core/ui.js';
import {
  session,
  tokenExpiresAt,
  resetActivity,
  storedLastActivity,
  IDLE_LIMIT_MS,
  remembered
} from './core/session.js';
import { renderRoute, showApp, initMenuSheet } from './app/router.js';
import { initAuthForms, showAuth, logout } from './app/auth.js';
import { initSessionWatch } from './app/session-watch.js';
import { initTheme } from './app/theme.js';
import { showChangePassword, showConflictStudents } from './pages/common.js';

// server บอกว่า token ใช้ไม่ได้แล้ว -> ออกจากระบบ (ไม่ต้องแจ้ง server ซ้ำ)
setUnauthorizedHandler(reason => logout(reason, { revoke: false }));
setRouteHandler(renderRoute);

// คำขอรอนานเกิน 4 วิ (server แผนฟรีกำลังตื่น / เน็ตช้า) -> บอกผู้ใช้ว่ากำลังรออะไร แทนวงหมุนเงียบ ๆ
let slowToast = null;
setSlowHandler(slow => {
  if (slow && !slowToast) {
    slowToast = toast('เซิร์ฟเวอร์กำลังเริ่มทำงานหรืออินเทอร์เน็ตช้า อาจใช้เวลาถึง 1 นาที — กรุณารอสักครู่', 'warn', {
      duration: 0
    });
  } else if (!slow && slowToast) {
    slowToast.remove();
    slowToast = null;
  }
});

initUi();
setConflictPeek(showConflictStudents); // ปุ่ม "ดูตารางของนักศึกษาที่ชน" ในกล่อง error
initTheme();
initAuthForms();
initSessionWatch();
initMenuSheet();
$('#changePassword').addEventListener('click', showChangePassword);
window.addEventListener('hashchange', () => session && route());

// เปิดหน้าเว็บใหม่: ถ้า token หมดอายุ หรือไม่ได้ใช้งานเกินเวลา ให้ล็อกอินใหม่
const storedActivity = storedLastActivity();
if (!session) {
  showAuth();
} else if (Date.now() >= tokenExpiresAt(session.token)) {
  logout('หมดเวลาการเข้าสู่ระบบ กรุณาเข้าสู่ระบบใหม่');
} else if (!remembered() && storedActivity && Date.now() - storedActivity >= IDLE_LIMIT_MS) {
  logout('ออกจากระบบอัตโนมัติ เนื่องจากไม่มีการใช้งานเกิน 30 นาที');
} else {
  resetActivity();
  showApp();
}
