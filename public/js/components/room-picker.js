// เลือกห้องจาก "ห้องที่ว่าง" ตามวัน-เวลาที่กรอกในฟอร์ม — โหลดใหม่ทุกครั้งที่เปลี่ยนวัน/เวลา
// ใช้กับฟอร์มสอนชดเชยและเพิ่มสอบ: ผู้ใช้ไม่ต้องไปเปิดเมนู "ตารางการใช้ห้อง" หาห้องว่างเอง (ซึ่งต้องปิดฟอร์มที่กรอกค้าง)
import { api } from '../core/api.js';
import { $, esc } from '../core/dom.js';
import { toMin } from '../core/format.js';
import { roomOptions } from '../core/ui.js';

// ฟอร์มต้องมี select[name=room], input[name=dateName], select start_time / end_time และ .room-status (ข้อความสถานะ)
// course = วิชา (ใช้ exclude_course_id: ห้อง-เวลาเรียนของวิชาตัวเองไม่นับว่าชน — ตรงกับที่ server เช็คตอนบันทึก)
// ownRoomDefault = true: ค่าว่าง = "ใช้ห้องเดิม" (สอนชดเชย — server ใช้ห้องประจำเมื่อไม่ส่ง room) เสนอเฉพาะเมื่อห้องเดิมว่าง
//                  false: ค่าว่าง = "ไม่ระบุห้อง" (สอบ)
// คืนฟังก์ชัน refresh() (โหลดรายการใหม่)
export function bindFreeRooms(form, { dateName, course, ownRoomDefault = false, onChange = () => {} }) {
  const f = form.elements;
  const status = $('.room-status', form);
  const ownRoom = ownRoomDefault ? course.room : null;
  const blankLabel = ownRoom ? `ใช้ห้องเดิม (${esc(ownRoom)})` : 'ไม่ระบุห้อง';
  let seq = 0;

  const refresh = async () => {
    const keep = f.room.value;
    const date = f[dateName].value;
    const start = f.start_time.value;
    const end = f.end_time.value;
    if (!date || !start || !end || toMin(end) <= toMin(start)) {
      f.room.innerHTML = `<option value="">${blankLabel}</option>`;
      f.room.required = false;
      status.textContent = 'เลือกวันที่และเวลาก่อน แล้วระบบจะแสดงเฉพาะห้องที่ว่าง';
      onChange();
      return;
    }
    const mine = ++seq;
    status.textContent = 'กำลังหาห้องที่ว่าง…';
    let free;
    try {
      free = await api(
        'GET',
        '/rooms/available?' + new URLSearchParams({ date, start, end, exclude_course_id: course.id })
      );
    } catch {
      if (mine === seq) status.textContent = 'โหลดรายการห้องว่างไม่สำเร็จ — ระบบจะเช็คห้องให้อีกครั้งตอนกดยืนยัน';
      return;
    }
    if (mine !== seq) return; // มีการเปลี่ยนวัน/เวลาใหม่กว่านี้แล้ว
    const own = ownRoom && free.find(r => r.code.toLowerCase() === ownRoom.toLowerCase());
    const others = free.filter(r => r !== own);
    const ownBusy = ownRoom && !own;
    f.room.innerHTML =
      (!ownBusy
        ? `<option value="">${blankLabel}</option>`
        : others.length
          ? ''
          : '<option value="" disabled selected>ไม่มีห้องว่างในเวลานี้</option>') +
      // ห้องเดิมไม่ว่าง: ไม่เลือกห้องอื่นให้เอง (ผู้ใช้อาจไม่ทันเห็นว่าห้องเปลี่ยน) — ต้องเลือกเองก่อนส่ง
      (ownBusy && others.length ? '<option value="" disabled selected>-- เลือกห้องใหม่ --</option>' : '') +
      roomOptions(others);
    f.room.required = !!ownBusy; // ห้องเดิมไม่ว่าง = ต้องเลือกห้องใหม่ (ค่าว่างจะกลายเป็นห้องเดิมที่ชน)
    if ([...f.room.options].some(o => o.value === keep && !o.disabled)) f.room.value = keep;
    status.classList.toggle('warn', !!ownBusy);
    status.textContent = !ownBusy
      ? `แสดงเฉพาะห้องที่ว่างในเวลานี้ (${others.length + (own ? 1 : 0)} ห้อง)`
      : others.length
        ? `ห้องเดิม (${ownRoom}) ไม่ว่างในเวลานี้ — เลือกห้องอื่น (ว่าง ${others.length} ห้อง)`
        : 'ไม่มีห้องว่างในเวลานี้ — ลองเปลี่ยนวันหรือเวลา';
    onChange();
  };

  [dateName, 'start_time', 'end_time'].forEach(n => f[n].addEventListener('change', refresh));
  f.room.addEventListener('change', onChange);
  refresh();
  return refresh;
}
