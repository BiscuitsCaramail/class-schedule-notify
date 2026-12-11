// สถานะเมนู: เมนูที่เปิดอยู่ ไอคอนเมนู และสั่งวาดหน้าปัจจุบันใหม่

// เมนูที่เปิดอยู่ (ใช้เลือกไอคอนหัวข้อหน้า) — router เป็นคนตั้ง
export let currentMenu = '';
export function setCurrentMenu(id) {
  currentMenu = id;
}

// วาดหน้าปัจจุบันใหม่ (เช่น หลังบันทึกข้อมูล) — router ลงทะเบียนตัวจริงไว้ตอนเริ่มระบบ
// หน้าต่าง ๆ เรียก route() จากไฟล์นี้ จึงไม่ต้อง import router (กัน import วนกัน)
let renderCurrent = async () => {};
export function setRouteHandler(fn) {
  renderCurrent = fn;
}
export function route() {
  return renderCurrent();
}

export const MENU_ICONS = {
  schedule: 'calendar-week',
  enroll: 'journal-plus',
  exams: 'pencil-square',
  makeups: 'arrow-repeat',
  notifications: 'bell',
  courses: 'journal-bookmark',
  students: 'people',
  timetable: 'calendar3',
  available: 'search',
  teachers: 'person-badge',
  rooms: 'door-open',
  bookings: 'bookmark-check',
  users: 'person-gear',
  announce: 'megaphone',
  pending: 'hourglass-split',
  dashboard: 'speedometer2',
  audit: 'journal-text',
  stats: 'bar-chart-line',
  roomweek: 'grid-3x3-gap',
  report: 'flag',
  reports: 'flag'
};

// ชื่อเมนูแบบสั้น สำหรับแถบเมนูล่างจอมือถือ (ที่ต่อปุ่มกว้างแค่ ~1/5 จอ) — ไม่มีใช้ชื่อเต็ม
export const MENU_SHORT = {
  schedule: 'ตาราง',
  enroll: 'ลงทะเบียน',
  exams: 'สอบ',
  makeups: 'ชดเชย',
  notifications: 'แจ้งเตือน',
  courses: 'วิชา',
  students: 'นักศึกษา',
  timetable: 'ตารางสอน',
  stats: 'สถิติ',
  roomweek: 'การใช้ห้อง',
  available: 'ห้องว่าง',
  teachers: 'อาจารย์',
  rooms: 'ห้อง',
  bookings: 'การจอง',
  users: 'ผู้ใช้',
  pending: 'รออนุมัติ',
  dashboard: 'ภาพรวม',
  reports: 'รายงาน',
  report: 'แจ้งปัญหา'
};

// ตัวเลขแจ้งเตือนข้างชื่อเมนู (เช่น แจ้งเตือนที่ยังไม่อ่าน, รายงานปัญหาใหม่) — 0 = ซ่อน
// มีทั้งเมนูข้าง (#menu) และแถบล่างจอมือถือ (#tabbar) อัปเดตทุกที่
export function setMenuBadge(id, n) {
  document.querySelectorAll(`#menu a[data-id="${id}"], #tabbar a[data-id="${id}"]`).forEach(link => {
    let badge = link.querySelector('.menu-badge');
    if (!n) {
      badge?.remove();
      return;
    }
    if (!badge) {
      badge = document.createElement('b');
      badge.className = 'menu-badge';
      link.append(badge);
    }
    // ตัวเลขให้ตาเห็น + ข้อความเต็มให้โปรแกรมอ่านหน้าจอ (aria-label บน <b> ไม่ถูกอ่าน)
    badge.innerHTML = `<span aria-hidden="true">${n > 99 ? '99+' : n}</span><span class="visually-hidden">ใหม่ ${n} รายการ</span>`;
  });
}
