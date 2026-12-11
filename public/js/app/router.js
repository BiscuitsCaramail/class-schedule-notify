// เมนูตาม role และการเปลี่ยนหน้า
import { ROLE_TH } from '../core/constants.js';
import { $, esc } from '../core/dom.js';
import { api } from '../core/api.js';
import { LOADING, errorState } from '../core/ui.js';
import { MENU_ICONS, MENU_SHORT, setCurrentMenu, setMenuBadge } from '../core/nav.js';
import { me } from '../core/session.js';
import { adminUsers, viewAnnouncement, staffCreateTeacher, viewAuditLogs, adminDashboard } from '../pages/admin.js';
import { viewNotifications } from '../pages/common.js';
import { viewReportProblem, adminReports } from '../pages/reports.js';
import { viewAllCourses } from '../pages/courses.js';
import { viewAvailableRooms, viewRooms, viewBookings, viewRoomWeek } from '../pages/rooms.js';
import { studentSchedule, studentEnroll, studentExams, studentMakeups } from '../pages/student.js';
import { teacherCourses, teacherStudents, teacherTimetable, teacherDashboard } from '../pages/teacher.js';

// นักศึกษา/อาจารย์: "การแจ้งเตือน" อยู่ลำดับที่ 2 — เป็นคำมั่นหลักของระบบ ต้องเห็นโดยไม่ต้องเลื่อนหาบนมือถือ
export const MENUS = {
  // นักศึกษา: ลงทะเบียน (ใช้เทอมละครั้ง) อยู่ท้าย ๆ — แถบล่างมือถือได้ ตาราง/แจ้งเตือน/ชดเชย/สอบ ที่ดูบ่อย
  student: [
    ['schedule', 'ตารางเรียน', studentSchedule],
    ['notifications', 'การแจ้งเตือน', viewNotifications],
    ['makeups', 'คาบสอนชดเชย', studentMakeups],
    ['exams', 'ตารางสอบ', studentExams],
    ['enroll', 'ลงทะเบียนวิชา', studentEnroll],
    ['report', 'แจ้งปัญหา', viewReportProblem]
  ],
  teacher: [
    ['courses', 'วิชาของฉัน', teacherCourses],
    ['notifications', 'การแจ้งเตือน', viewNotifications],
    ['timetable', 'ตารางสอน', teacherTimetable],
    ['students', 'นักศึกษาของฉัน', teacherStudents],
    ['stats', 'สรุปสถิติ', teacherDashboard],
    ['roomweek', 'ตารางการใช้ห้อง', viewRoomWeek],
    ['available', 'ค้นหาห้องว่าง', viewAvailableRooms],
    ['report', 'แจ้งปัญหา', viewReportProblem]
  ],
  academic_staff: [
    ['courses', 'วิชาทั้งหมด', viewAllCourses],
    ['teachers', 'บัญชีอาจารย์', staffCreateTeacher],
    ['rooms', 'ห้องเรียน', viewRooms],
    ['roomweek', 'ตารางการใช้ห้อง', viewRoomWeek],
    ['available', 'ค้นหาห้องว่าง', viewAvailableRooms],
    ['report', 'แจ้งปัญหา', viewReportProblem],
    ['notifications', 'การแจ้งเตือน', viewNotifications]
  ],
  room_staff: [
    ['rooms', 'จัดการห้องเรียน', viewRooms],
    ['bookings', 'การจองห้อง', viewBookings],
    ['roomweek', 'ตารางการใช้ห้อง', viewRoomWeek],
    ['available', 'ค้นหาห้องว่าง', viewAvailableRooms],
    ['report', 'แจ้งปัญหา', viewReportProblem],
    ['notifications', 'การแจ้งเตือน', viewNotifications]
  ],
  system_admin: [
    ['dashboard', 'ภาพรวม', adminDashboard],
    ['reports', 'รายงานปัญหา', adminReports],
    ['users', 'ผู้ใช้ทั้งหมด', el => adminUsers(el)],
    ['courses', 'วิชาทั้งหมด', viewAllCourses],
    ['rooms', 'ห้องเรียน', viewRooms],
    ['bookings', 'การจองห้อง', viewBookings],
    ['roomweek', 'ตารางการใช้ห้อง', viewRoomWeek],
    ['available', 'ค้นหาห้องว่าง', viewAvailableRooms],
    ['announce', 'ส่งประกาศ', viewAnnouncement],
    ['audit', 'ประวัติการใช้งาน', viewAuditLogs],
    ['notifications', 'การแจ้งเตือน', viewNotifications]
  ],
  admin: [
    ['dashboard', 'ภาพรวม', adminDashboard],
    ['pending', 'รออนุมัติ', el => adminUsers(el, { pendingOnly: true })],
    ['reports', 'รายงานปัญหา', adminReports],
    ['users', 'ผู้ใช้ทั้งหมด', el => adminUsers(el)],
    ['courses', 'วิชาทั้งหมด', viewAllCourses],
    ['rooms', 'ห้องเรียน', viewRooms],
    ['bookings', 'การจองห้อง', viewBookings],
    ['roomweek', 'ตารางการใช้ห้อง', viewRoomWeek],
    ['available', 'ค้นหาห้องว่าง', viewAvailableRooms],
    ['announce', 'ส่งประกาศ', viewAnnouncement],
    ['audit', 'ประวัติการใช้งาน', viewAuditLogs],
    ['notifications', 'การแจ้งเตือน', viewNotifications]
  ]
};

// หน้าที่เปิดไปที่สัปดาห์ที่ระบุได้ (#schedule?week=2026-10-19 — ลิงก์จากการแจ้งเตือน)
const WEEK_PAGES = ['schedule', 'timetable'];

// แถบเมนูล่างจอมือถือ: เมนูแรก ๆ + "เพิ่มเติม" (เปิดเมนูเต็ม) ถ้ามีเกิน 5
const TAB_COUNT = 4;

// ตัวเลขการแจ้งเตือนที่ยังไม่อ่าน — ไม่สำเร็จก็ไม่เป็นไร (แค่ไม่มีตัวเลข)
export async function refreshUnread() {
  try {
    const { count } = await api('GET', '/notifications/unread-count');
    setMenuBadge('notifications', count);
  } catch {
    /* ไม่แสดงตัวเลข */
  }
}

const closeMenuSheet = () => {
  $('#app').classList.remove('menu-open');
  $('#tabMore')?.setAttribute('aria-expanded', 'false');
};

// วาดหน้าตามเมนูใน URL (#courses) — ไม่มี/ไม่รู้จัก = เมนูแรกของ role
export async function renderRoute() {
  const menu = MENUS[me().role] || [];
  const [id, query = ''] = location.hash.slice(1).split('?');
  const item = menu.find(m => m[0] === id) || menu[0];
  if (!item) return;

  closeMenuSheet();
  document.querySelectorAll('#menu a, #tabbar a').forEach(a => {
    const on = a.dataset.id === item[0];
    a.classList.toggle('active', on);
    if (on) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  // จอแท็บเล็ตเมนูเป็นแถบเลื่อนซ้ายขวา — เลื่อนให้เห็นเมนูที่เปิดอยู่
  $('#menu a.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  setCurrentMenu(item[0]);
  const el = $('#view');
  el.onclick = null;
  el.onchange = null;
  el.onkeydown = null;
  el.innerHTML = LOADING;
  const week = WEEK_PAGES.includes(item[0]) ? new URLSearchParams(query).get('week') || undefined : undefined;
  try {
    // ลิงก์จากการแจ้งเตือน: เปิดสัปดาห์นั้น + ไฮไลต์คาบของวันที่ที่เปลี่ยน
    await (week ? item[2](el, week, { highlight: week }) : item[2](el));
  } catch (err) {
    el.innerHTML = errorState(esc(err.message));
    el.onclick = e => e.target.closest('[data-retry]') && renderRoute();
  }
  // ย้ายโฟกัสไปหัวข้อหน้าใหม่ (คีย์บอร์ด/โปรแกรมอ่านหน้าจอไม่หลงอยู่ที่ <body>) — ยกเว้นมีหน้าต่างเปิดอยู่
  if (!document.querySelector('dialog[open]')) $('#view h1')?.focus({ preventScroll: true });
  if (item[0] !== 'notifications') refreshUnread();
}

// อักษรย่อใน avatar: พยัญชนะตัวแรก — ชื่อไทยที่ขึ้นต้นด้วยสระหน้า (เ แ โ ใ ไ) ข้ามสระไป ("เกศินี" -> "ก" ไม่ใช่ "เ")
export const initial = name => {
  const s = String(name || '').trim();
  return (s.match(/[ก-ฮA-Za-z0-9]/) || [s.charAt(0) || '?'])[0];
};

// แสดงหน้าหลัก (หลังเข้าสู่ระบบ): ข้อมูลผู้ใช้ + เมนูตาม role แล้ววาดหน้าแรก
export function showApp() {
  $('#auth').hidden = true;
  $('#app').hidden = false;
  $('#meName').textContent = me().name;
  $('#meRole').textContent = ROLE_TH[me().role] || me().role;
  $('#meAvatar').textContent = initial(me().name);
  $('#meAvatar').title = `${me().name} · ${ROLE_TH[me().role] || me().role}`; // จอเล็กซ่อนชื่อ เหลือแต่รูป
  const menu = MENUS[me().role] || [];
  const link = ([id, label], short = false) =>
    `<a href="#${id}" data-id="${id}"><i class="bi bi-${MENU_ICONS[id] || 'circle'}" aria-hidden="true"></i><span>${short ? MENU_SHORT[id] || label : label}</span></a>`;
  const tabs = menu.length <= TAB_COUNT + 1 ? menu : menu.slice(0, TAB_COUNT);
  // in-tab = อยู่ในแถบล่างแล้ว — เมนู "เพิ่มเติม" บนมือถือไม่ต้องแสดงซ้ำ (style.css)
  $('#menu').innerHTML = menu
    .map((m, i) => link(m).replace('<a ', i < tabs.length ? '<a class="in-tab" ' : '<a '))
    .join('');

  $('#tabbar').innerHTML =
    tabs.map(m => link(m, true)).join('') +
    (tabs.length < menu.length
      ? `<button type="button" id="tabMore" aria-expanded="false" aria-controls="menu"><i class="bi bi-grid" aria-hidden="true"></i><span>เพิ่มเติม</span></button>`
      : '');
  $('#tabMore')?.addEventListener('click', e => {
    e.stopPropagation();
    const open = $('#app').classList.toggle('menu-open');
    e.currentTarget.setAttribute('aria-expanded', String(open));
    if (open) $('#menu a')?.focus();
  });
  renderRoute();
}

// ปิดเมนูเต็มบนมือถือ: คลิกที่อื่น / Esc (เรียกครั้งเดียวจาก main.js)
export function initMenuSheet() {
  document.addEventListener('click', e => {
    if ($('#app').classList.contains('menu-open') && !e.target.closest('#menu, #tabMore')) closeMenuSheet();
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && $('#app').classList.contains('menu-open')) {
      closeMenuSheet();
      $('#tabMore')?.focus();
    }
  });
}
