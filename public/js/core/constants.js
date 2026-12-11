// ค่าคงที่: ชื่อวัน ชื่อ role ป้ายสถานะ

// ================= ค่าคงที่ =================
export const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export const DAY_TH = {
  monday: 'จันทร์',
  tuesday: 'อังคาร',
  wednesday: 'พุธ',
  thursday: 'พฤหัสบดี',
  friday: 'ศุกร์',
  saturday: 'เสาร์',
  sunday: 'อาทิตย์'
};

export const ROLE_TH = {
  student: 'นักศึกษา',
  teacher: 'อาจารย์',
  academic_staff: 'เจ้าหน้าที่วิชาการ',
  room_staff: 'เจ้าหน้าที่ห้องเรียน',
  system_admin: 'ผู้ดูแลระบบ',
  admin: 'แอดมิน'
};

export const STATUS_BADGE = {
  active: '<span class="badge ok">ใช้งาน</span>',
  pending: '<span class="badge warn">รออนุมัติ</span>',
  rejected: '<span class="badge danger">ถูกปฏิเสธ</span>'
};

// รายงานปัญหา: ประเภท และป้ายสถานะ
export const REPORT_CATEGORY_TH = {
  bug: 'ระบบผิดพลาด / ใช้งานไม่ได้',
  schedule: 'ข้อมูลวิชา / ตารางไม่ถูกต้อง',
  room: 'ห้องเรียน / อุปกรณ์ชำรุด',
  account: 'บัญชี / การเข้าสู่ระบบ',
  other: 'อื่น ๆ'
};

export const REPORT_STATUS_TH = { open: 'รอตรวจสอบ', in_progress: 'กำลังดำเนินการ', resolved: 'แก้ไขแล้ว' };

export const REPORT_STATUS_BADGE = {
  open: '<span class="badge warn">รอตรวจสอบ</span>',
  in_progress: '<span class="badge">กำลังดำเนินการ</span>',
  resolved: '<span class="badge ok">แก้ไขแล้ว</span>'
};
