// วิชา: วิชาทั้งหมด สร้าง/แก้ไข เปลี่ยนห้อง งดเรียน สอนชดเชย ผู้สอนร่วม ยกเลิกฉุกเฉิน
import { api } from '../core/api.js';
import { DAYS } from '../core/constants.js';
import { $, esc } from '../core/dom.js';
import {
  dayTh,
  fmtDate,
  today,
  clean,
  addDays,
  dayOfDate,
  courseTime,
  relDay,
  toMin,
  nowTime
} from '../core/format.js';
import { route } from '../core/nav.js';
import { me } from '../core/session.js';
import {
  toast,
  showError,
  openModal,
  closeModal,
  bindForm,
  field,
  pageHead,
  empty,
  submitRow,
  daySelect,
  timeInput,
  upcomingDateInput,
  roomSelect,
  roomOptions,
  table,
  confirmDialog,
  moreMenu,
  notifySummary,
  recipientsText,
  courseRecipients,
  dateEcho,
  syncDateEcho
} from '../core/ui.js';
import { showStudentsSchedule, showExams } from './common.js';
import { bindFreeRooms } from '../components/room-picker.js';
import { bindDayAvailability } from '../components/day-availability.js';

// ฟอร์มสร้างวิชา (อาจารย์สร้างของตัวเอง / staff สร้างให้อาจารย์)
export async function showCreateCourse(onDone) {
  const isStaff = me().role === 'academic_staff';
  const [rooms, teachers] = await Promise.all([
    api('GET', '/rooms'),
    isStaff ? api('GET', '/teachers') : Promise.resolve([])
  ]);
  if (isStaff && !teachers.length) {
    toast('ยังไม่มีบัญชีอาจารย์ในระบบ กรุณาสร้างบัญชีอาจารย์ก่อน', 'err');
    return;
  }

  const body = openModal(
    'สร้างวิชา',
    `<form>
    ${field('ชื่อวิชา', '<input name="course_name" required>')}
    ${isStaff ? field('อาจารย์ผู้สอน', `<select name="teacher_id" required>${teachers.map(t => `<option value="${t.id}">${esc(t.name)} (${esc(t.email)})</option>`).join('')}</select>`) : ''}
    <div class="form-grid">${field('วัน', daySelect())}${field('เริ่ม', timeInput('start_time'))}${field('จบ', timeInput('end_time'))}</div>
    ${field('ห้อง', roomSelect(rooms))}
    <p class="hint">ระบบจะเช็คว่าอาจารย์ไม่มีสอนวิชาอื่นซ้อนเวลา และห้องว่าง</p>
    ${submitRow('สร้างวิชา')}
  </form>`
  );

  bindForm($('form', body), async data => {
    const payload = clean(data);
    if (payload.teacher_id) payload.teacher_id = Number(payload.teacher_id);
    await api('POST', '/courses', payload);
    toast('สร้างวิชาสำเร็จ');
    closeModal();
    onDone?.();
  });
}

// เปลี่ยนห้องประจำของวิชา — dropdown แสดงเฉพาะห้องที่ว่างทุกสัปดาห์ในวัน-เวลาเรียนของวิชา
export async function showChangeRoom(course, onDone) {
  const q = new URLSearchParams({ day_of_week: course.day_of_week, start: course.start_time, end: course.end_time });
  const free = await api('GET', '/rooms/available?' + q);

  const body = openModal(
    `เปลี่ยนห้อง · ${course.course_name}`,
    free.length
      ? `<form>
    <p class="hint">ห้องปัจจุบัน: <strong>${esc(course.room || 'ไม่ระบุ')}</strong> · เรียน${courseTime(course)} (วัน-เวลาไม่เปลี่ยน)<br>
      แสดงเฉพาะห้องที่ว่างทุกสัปดาห์ในเวลานี้ ${free.length} ห้อง</p>
    ${field('ห้องใหม่', `<select name="room" required>${roomOptions(free)}</select>`)}
    ${field('หมายเหตุถึงนักศึกษา', '<input name="note" placeholder="เช่น ห้องเดิมปิดซ่อมแอร์">')}
    ${submitRow('เปลี่ยนห้องและแจ้งเตือน')}
  </form>`
      : empty('ไม่มีห้องว่างทุกสัปดาห์ในวัน-เวลาเรียนของวิชานี้')
  );

  const form = $('form', body);
  if (form)
    bindForm(form, async data => {
      const r = await api('PATCH', `/courses/${course.id}/room`, clean(data));
      toast(esc(r.message));
      closeModal();
      onDone?.();
    });
}

// แก้ไขชื่อ / วัน / เวลาของวิชา (academic_staff, admin)
export function showEditCourse(course, onDone) {
  const body = openModal(
    `แก้ไขวิชา · ${course.course_name}`,
    `<form>
    <p class="hint">อาจารย์: ${esc(course.teacher_name)} · ห้อง ${esc(course.room || '-')} (เปลี่ยนห้องใช้ "เปลี่ยนห้อง" ในเมนูเพิ่มเติม)</p>
    ${field('ชื่อวิชา', `<input name="course_name" value="${esc(course.course_name)}" required>`)}
    <div class="form-grid">${field('วัน', daySelect(course.day_of_week))}${field('เริ่ม', timeInput('start_time', course.start_time))}${field('จบ', timeInput('end_time', course.end_time))}</div>
    <p class="hint">ถ้าเปลี่ยนวัน-เวลา ระบบเช็คอาจารย์สอนซ้อน ห้องว่าง และตารางของนักศึกษาทุกคนที่ลงวิชานี้ แล้วแจ้งเตือนนักศึกษากับอาจารย์
      · ถ้ามีงดเรียน/ชดเชยที่ยังไม่ถึงวัน ต้องให้อาจารย์ยกเลิกก่อน</p>
    ${submitRow('บันทึกและแจ้งเตือน')}
  </form>`
  );
  bindForm($('form', body), async data => {
    const r = await api('PUT', `/courses/${course.id}`, data);
    toast(esc(r.message));
    closeModal();
    onDone?.();
  });
}

// วิชาทั้งหมดในระบบ (staff / admin) — ปุ่มหลัก "นักศึกษา" (+ "แก้ไข") ที่เหลืออยู่ใน "เพิ่มเติม"
export async function viewAllCourses(el) {
  const role = me().role;
  const courses = await api('GET', '/courses');
  const canCreate = role === 'academic_staff';
  const canDelete = role === 'admin';
  const canChangeRoom = ['academic_staff', 'admin'].includes(role);
  const canEmergency = ['system_admin', 'admin'].includes(role);

  el.innerHTML =
    pageHead(
      'วิชาทั้งหมด',
      `${courses.length} วิชา`,
      canCreate
        ? '<button class="btn btn-primary" data-act="create"><i class="bi bi-plus-lg" aria-hidden="true"></i> สร้างวิชา</button>'
        : ''
    ) +
    table(
      ['วิชา', 'อาจารย์', 'วัน-เวลา', 'ห้อง', ''],
      courses.map(c => [
        `<strong>${esc(c.course_name)}</strong><div class="cell-sub">นักศึกษา ${c.student_count ?? 0} คน</div>`,
        esc(c.teacher_name) +
          (c.co_teacher_names
            ? `<div class="cell-sub"><i class="bi bi-people" aria-hidden="true"></i> สอนร่วม: ${esc(c.co_teacher_names)}</div>`
            : ''),
        courseTime(c),
        esc(c.room || '-'),
        `<div class="actions">
        <button class="btn btn-sm btn-soft" data-act="students" data-id="${c.id}">นักศึกษา</button>
        ${canChangeRoom ? `<button class="btn btn-sm btn-outline-secondary" data-act="edit" data-id="${c.id}">แก้ไข</button>` : ''}
        ${moreMenu(
          [
            { act: 'exams', id: c.id, label: 'ตารางสอบ', icon: 'pencil-square' },
            { act: 'teachers', id: c.id, label: 'ผู้สอน', icon: 'people' },
            canChangeRoom && { act: 'room', id: c.id, label: 'เปลี่ยนห้อง', icon: 'door-open' },
            canEmergency && {
              act: 'emergency',
              id: c.id,
              label: 'ยกเลิกคาบฉุกเฉิน',
              icon: 'exclamation-triangle',
              danger: true
            },
            canDelete && { act: 'delete', id: c.id, label: 'ลบวิชา', icon: 'trash', danger: true }
          ].filter(Boolean)
        )}
      </div>`
      ])
    );

  el.onclick = async e => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const course = courses.find(c => c.id === Number(btn.dataset.id));
    try {
      if (btn.dataset.act === 'create') await showCreateCourse(() => route());
      if (btn.dataset.act === 'students') await showStudentsSchedule(course);
      if (btn.dataset.act === 'exams') await showExams(course);
      if (btn.dataset.act === 'room') await showChangeRoom(course, () => route());
      if (btn.dataset.act === 'edit') showEditCourse(course, () => route());
      if (btn.dataset.act === 'teachers') await showCourseTeachers(course, () => route());
      if (btn.dataset.act === 'emergency') showEmergencyCancel(course);
      if (btn.dataset.act === 'delete') {
        const ok = await confirmDialog('การลงทะเบียน สอบ การยกเลิก และคาบชดเชยของวิชานี้จะถูกลบทั้งหมด', {
          title: `ลบวิชา "${course.course_name}"?`,
          confirmText: 'ลบวิชา',
          danger: true
        });
        if (!ok) return;
        await api('DELETE', `/admin/courses/${course.id}`);
        toast('ลบวิชาแล้ว');
        route();
      }
    } catch (err) {
      showError(err);
    }
  };
}

// วันเรียนครั้งถัดไปของวิชา (ใช้เป็นค่าเริ่มต้นตอนเลือกวันงดเรียน)
export function nextClassDate(course) {
  const target = DAYS.findIndex(d => d.toLowerCase() === course.day_of_week.toLowerCase());
  let d = today();
  // วันนี้เป็นวันเรียนแต่สอนจบไปแล้ว -> เริ่มที่สัปดาห์หน้า (ไม่เสนอให้งด/ย้ายคาบที่สอนไปแล้ว — server ก็ไม่รับ)
  if (toMin(course.end_time) <= toMin(nowTime())) d = addDays(d, 1);
  while (DAYS.indexOf(dayOfDate(d)) !== target) d = addDays(d, 1);
  return d;
}

// ตัวอย่างข้อความที่นักศึกษาจะได้รับ — รูปแบบเดียวกับที่ server ส่ง (routes/class-changes.js)
// วันที่จัดรูปแบบในเบราว์เซอร์ ชื่อวันย่ออาจต่างจากของ server เล็กน้อย
export const previewText = msg => (msg ? `ตัวอย่างข้อความที่ส่ง:\n${msg}` : '');

// วันเรียน n ครั้งถัดไป (นับวันนี้ด้วยถ้าวันนี้เป็นวันเรียน)
export const nextClassDates = (course, n = 6) =>
  Array.from({ length: n }, (_, i) => addDays(nextClassDate(course), i * 7));

// วันเรียนที่งด/ย้ายไปแล้ว (เลือกซ้ำไม่ได้) -> Map(วันที่ -> ป้าย) — อาจารย์เท่านั้นที่เรียกข้อมูลนี้ได้
async function takenDates(course) {
  if (me().role !== 'teacher') return new Map();
  const { cancels, makeups } = await api('GET', '/teacher/schedule-changes');
  const moved = new Set(makeups.filter(m => m.course_id === course.id).map(m => m.original_date));
  return new Map(
    cancels
      .filter(c => c.course_id === course.id)
      .map(c => [c.cancel_date, moved.has(c.cancel_date) ? 'ย้ายแล้ว' : 'งดแล้ว'])
  );
}

// เลือกวันเรียนแบบปุ่ม (ไม่ต้องจำว่าวิชาเรียนวันอะไร ไม่มีทางเลือกวันผิด) + "วันอื่น…" สำหรับวันไกลกว่านั้น
// ค่าที่ส่งจริงอยู่ใน <input type=date name=...> · ปุ่มเป็น radio ชื่อ name_pick (ลบออกก่อนส่ง)
function classDatePicker(course, name, label, { taken = new Map(), selected = '' } = {}) {
  const dates = nextClassDates(course);
  const pick = selected || dates.find(d => !taken.has(d)) || '';
  const other = !dates.includes(pick);
  return `<fieldset class="date-picker">
    <legend>${label} <span class="legend-note">(วัน${dayTh(course.day_of_week)} ${course.start_time}–${course.end_time})</span></legend>
    <div class="chips">${dates
      .map(
        d => `<label class="chip chip-radio${taken.has(d) ? ' taken' : ''}">
          <input type="radio" name="${name}_pick" value="${d}" ${d === pick ? 'checked' : ''} ${taken.has(d) ? 'disabled' : ''}>
          <span>${relDay(d)}${taken.has(d) ? ` · ${taken.get(d)}` : ''}</span></label>`
      )
      .join('')}
      <label class="chip chip-radio"><input type="radio" name="${name}_pick" value="other" ${other ? 'checked' : ''}><span>วันอื่น…</span></label>
    </div>
    <input type="date" name="${name}" value="${pick}" min="${today()}" required aria-label="${label}" ${other ? '' : 'hidden'}>${dateEcho(pick)}
  </fieldset>`;
}

function bindDatePicker(form, name, onChange) {
  const input = form.elements[name];
  form.querySelectorAll(`[name="${name}_pick"]`).forEach(r =>
    r.addEventListener('change', () => {
      input.hidden = r.value !== 'other';
      if (r.value === 'other') input.focus();
      else input.value = r.value;
      syncDateEcho(input);
      onChange();
    })
  );
  input.addEventListener('change', onChange);
}

// งดเรียน 1 ครั้ง — บอกก่อนยืนยันว่าจะแจ้งกี่คนด้วยข้อความอะไร · หลังบันทึกมีปุ่ม "เลิกงด" ใน toast
// date = วันที่เลือกไว้ก่อน (เช่น กดจากคาบในตารางสอน) · onDone = เรียกหลังบันทึก/เลิกงด (วาดตารางใหม่)
export async function showCancelOnce(course, { date = '', onDone } = {}) {
  const taken = await takenDates(course);
  const body = openModal(
    `งดเรียน 1 ครั้ง · ${course.course_name}`,
    `<form>
    <p class="hint">งดเฉพาะวันที่เลือก คาบถัดไปเรียนตามปกติ · ถ้าจะนัดสอนวันอื่นแทน ใช้ "สอนชดเชย" (งดและนัดวันใหม่ในครั้งเดียว)</p>
    ${classDatePicker(course, 'cancel_date', 'วันที่งดเรียน', { taken, selected: date })}
    ${field('เหตุผล (ส่งถึงนักศึกษาด้วย)', '<input name="reason" maxlength="300" placeholder="เช่น ติดประชุม">')}
    ${notifySummary(courseRecipients(course))}
    ${submitRow('งดเรียนและแจ้งเตือน')}
  </form>`
  );
  const form = $('form', body);
  const preview = () => {
    const reason = form.elements.reason.value.trim();
    const d = form.elements.cancel_date.value;
    $('.notify-preview', form).textContent = previewText(
      d &&
        `งดเรียน: วิชา "${course.course_name}" วันที่ ${fmtDate(d)} (คาบถัดไปเรียนตามปกติ)${reason ? `\nเหตุผล: ${reason}` : ''}`
    );
  };
  bindDatePicker(form, 'cancel_date', preview);
  form.elements.reason.addEventListener('input', preview);
  preview();

  bindForm(form, async data => {
    delete data.cancel_date_pick;
    const r = await api('POST', `/courses/${course.id}/cancel-once`, clean(data));
    closeModal();
    onDone?.();
    toast(`งดเรียน ${esc(fmtDate(data.cancel_date))} แล้ว · แจ้ง${esc(recipientsText(r.notified))}`, 'ok', {
      action: {
        label: 'เลิกงด',
        onClick: () => undoCancel(course, { id: r.cancelId, cancel_date: data.cancel_date }, onDone)
      }
    });
  });
}

// เลิกงด = กลับมาเรียนตามปกติ (แจ้งทุกคนอีกครั้ง) — ถามก่อนเสมอ
async function undoCancel(course, cancel, onDone) {
  const ok = await confirmDialog(
    `วิชา ${course.course_name} วันที่ ${fmtDate(cancel.cancel_date)} จะกลับมาเรียนตามปกติ — ระบบจะแจ้ง${recipientsText(courseRecipients(course))} อีกครั้ง`,
    { title: 'เลิกงดเรียน?', confirmText: 'เลิกงด' }
  );
  if (!ok) return false;
  try {
    const r = await api('DELETE', `/courses/${course.id}/cancel-once/${cancel.id}`);
    toast(`กลับมาเรียนตามปกติ · แจ้ง${esc(recipientsText(r.notified ?? {}))}`);
    onDone?.();
    return true;
  } catch (err) {
    showError(err);
    return false;
  }
}

// ประวัติการงดเรียน/ชดเชยของวิชา + ปุ่มจัดการ (เฉพาะที่ยังไม่ถึงวัน)
// งดไว้แล้วอยากนัดสอนวันอื่น -> "สอนชดเชยคาบนี้" (ไม่ต้องเลิกงดก่อน นักศึกษาได้แจ้งครั้งเดียว)
// onChange = เรียกหลังเปลี่ยนอะไรสำเร็จ (หน้าที่เปิดมาวาดใหม่ เช่น ป้ายบนการ์ดวิชา)
export async function showCourseChanges(course, onChange) {
  const all = await api('GET', '/teacher/schedule-changes');
  const makeups = all.makeups.filter(m => m.course_id === course.id);
  const cancels = all.cancels.filter(
    c => c.course_id === course.id && !makeups.some(m => m.original_date === c.cancel_date)
  );
  const t = today();

  const body = openModal(
    `ประวัติการเปลี่ยนแปลง · ${course.course_name}`,
    `<p class="hint">จัดการได้เฉพาะรายการที่ยังไม่ถึงวัน — ทุกการเปลี่ยนแปลงแจ้งนักศึกษาให้อัตโนมัติ</p>
    <h3>งดเรียน</h3>` +
      table(
        ['วันที่', 'เหตุผล', ''],
        cancels.map(c => [
          fmtDate(c.cancel_date),
          esc(c.reason || '-'),
          c.emergency
            ? '<span class="badge danger" title="ผู้ดูแลระบบยกเลิกกรณีฉุกเฉิน ติดต่อผู้ดูแลระบบหากต้องการเปลี่ยนแปลง">ฉุกเฉิน · แก้เองไม่ได้</span>'
            : c.cancel_date >= t
              ? `<div class="actions">
                  <button class="btn btn-sm btn-soft" data-convert="${c.cancel_date}">สอนชดเชยคาบนี้</button>
                  <button class="btn btn-sm btn-outline-secondary" data-undo-cancel="${c.id}">เลิกงด</button></div>`
              : '<span class="badge muted">ผ่านแล้ว</span>'
        ])
      ) +
      `<h3>สอนชดเชย</h3>` +
      table(
        ['งดวันที่', 'ไปสอนวันที่', 'เวลา', 'ห้อง', 'เหตุผล', ''],
        makeups.map(m => [
          fmtDate(m.original_date),
          fmtDate(m.new_date),
          `${m.start_time}–${m.end_time}`,
          esc(m.room || '-'),
          esc(m.reason || '-'),
          m.original_date >= t && m.new_date >= t
            ? `<button class="btn btn-sm btn-outline-secondary" data-undo-makeup="${m.id}">ยกเลิกคาบชดเชย</button>`
            : '<span class="badge muted">ผ่านแล้ว</span>'
        ])
      ),
    { wide: true }
  );

  body
    .querySelectorAll('[data-convert]')
    .forEach(b =>
      b.addEventListener('click', () =>
        showMoveOnce(course, { original_date: b.dataset.convert, convert: true }, onChange).catch(showError)
      )
    );
  body.querySelectorAll('[data-undo-cancel]').forEach(b =>
    b.addEventListener('click', async () => {
      const cancel = cancels.find(c => c.id === Number(b.dataset.undoCancel));
      if (await undoCancel(course, cancel, onChange)) showCourseChanges(course, onChange);
    })
  );
  body.querySelectorAll('[data-undo-makeup]').forEach(b =>
    b.addEventListener('click', async () => {
      const m = makeups.find(x => x.id === Number(b.dataset.undoMakeup));
      const ok = await confirmDialog(
        `วิชา ${course.course_name} จะไม่มีสอนชดเชยวันที่ ${fmtDate(m.new_date)} ${m.start_time}–${m.end_time} และกลับมาเรียนวันที่ ${fmtDate(m.original_date)} ตามปกติ — ระบบจะแจ้ง${recipientsText(courseRecipients(course))}`,
        { title: 'ยกเลิกคาบชดเชย?', confirmText: 'ยกเลิกคาบชดเชย', danger: true }
      );
      if (!ok) return;
      try {
        const r = await api('DELETE', `/courses/${course.id}/makeup/${m.id}`);
        toast(`ยกเลิกคาบชดเชยแล้ว · แจ้ง${esc(recipientsText(r.notified ?? {}))}`);
        onChange?.();
        showCourseChanges(course, onChange);
      } catch (err) {
        showError(err);
      }
    })
  );
}

// สอนชดเชย = งดวันเดิม + สอนวันใหม่ (บันทึกพร้อมกัน แจ้งครั้งเดียว)
// prefill = { original_date, new_date, start_time, end_time, warn } จากการลากคาบ หรือ { original_date, convert: true }
//   convert = วันเดิมงดไว้แล้ว เพิ่มแค่วันสอนชดเชย · warn = การชนที่รู้แล้วตอนวาง (บอกบนฟอร์มเลย)
// แถบช่วงว่างของวันที่เลือก (day-availability.js): เห็นว่าผู้สอน/นักศึกษาไม่ว่างตอนไหน กดช่วงที่ทุกคนว่างได้
// ห้อง: แสดงเฉพาะห้องที่ว่างตามวัน-เวลาที่เลือก (โหลดใหม่ทุกครั้งที่เปลี่ยน) — ไม่ต้องไปเปิดเมนูอื่นหาห้องว่าง
// onDone = เรียกหลังบันทึกสำเร็จ (เช่น วาดตารางสอนใหม่)
export async function showMoveOnce(course, prefill = {}, onDone) {
  const convert = !!prefill.convert;
  const taken = convert ? new Map() : await takenDates(course);
  const from = prefill.original_date || '';
  const dragged = prefill.new_date
    ? `<div class="move-summary"><i class="bi bi-arrow-right-circle" aria-hidden="true"></i>
        <span><b>${fmtDate(from)}</b> ${course.start_time}–${course.end_time}</span>
        <i class="bi bi-arrow-right" aria-hidden="true"></i>
        <span><b>${fmtDate(prefill.new_date)}</b> ${prefill.start_time}–${prefill.end_time}</span></div>`
    : '';
  // วันเดิม: งดไว้แล้ว (convert) = คงที่ · มาจากตาราง/แผงวันนี้/การลาก = บรรทัดเดียว + "เปลี่ยน" (ตัวเลือกพับไว้)
  //          เปิดจากปุ่มบนการ์ด (ยังไม่รู้วัน) = ตัวเลือกวันแบบปุ่มเต็ม
  const picker = classDatePicker(course, 'original_date', 'งดคาบวันที่', { taken, selected: from });
  const original = convert
    ? `<p class="move-summary"><i class="bi bi-calendar-x" aria-hidden="true"></i>
        <span>คาบวันที่ <b>${fmtDate(from)}</b> งดเรียนไว้แล้ว — เลือกวันและเวลาที่จะสอนชดเชย</span></p>
       <input type="hidden" name="original_date" value="${from}">`
    : from && !prefill.new_date
      ? `<p class="orig-line">งดคาบวันที่ <b>${fmtDate(from)}</b> ${course.start_time}–${course.end_time}
          <button type="button" class="btn btn-link btn-sm" data-change-orig aria-expanded="false">เปลี่ยน</button></p>
         <div class="orig-picker" hidden>${picker}</div>`
      : from
        ? `<div class="orig-picker" hidden>${picker}</div>` // มาจากการลาก: สรุป "จาก → ไป" ด้านบนบอกวันเดิมแล้ว
        : picker;
  const startNow = prefill.start_time || course.start_time;
  const endNow = prefill.end_time || course.end_time;
  const body = openModal(
    `สอนชดเชย · ${course.course_name}`,
    `<form>
    ${dragged}
    ${
      prefill.warn
        ? `<div class="form-warn" role="alert"><i class="bi bi-exclamation-triangle-fill" aria-hidden="true"></i><div>ช่วงที่วาง${esc(prefill.warn)} — เลือกช่วงที่ทุกคนว่างจากแถบด้านล่าง หรือกดยืนยันให้ระบบตรวจอีกครั้ง</div></div>`
        : ''
    }
    ${original}
    ${field('ไปสอนวันที่', upcomingDateInput('new_date', prefill.new_date || ''))}
    <div class="availability"></div>
    <details class="time-manual">
      <summary>เวลา <b class="time-now">${startNow}–${endNow}</b> · กำหนดเวลาเอง</summary>
      <div class="form-grid">${field('เริ่ม', timeInput('start_time', startNow))}${field('จบ', timeInput('end_time', endNow))}</div>
    </details>
    ${field('ห้อง', '<select name="room"></select>', '<span class="room-status" aria-live="polite">เลือกวันที่ไปสอนก่อน แล้วระบบจะแสดงเฉพาะห้องที่ว่าง</span>')}
    ${field('เหตุผล (ส่งถึงนักศึกษาด้วย)', '<input name="reason" maxlength="300" placeholder="เช่น ติดประชุมวิชาการ">')}
    ${notifySummary(courseRecipients(course))}
    ${submitRow('นัดสอนชดเชยและแจ้งเตือน')}
  </form>`
  );
  const form = $('form', body);
  const f = form.elements;

  const preview = () => {
    const room = f.room.value || course.room || 'ไม่ระบุ';
    const reason = f.reason.value.trim();
    const where = `วันที่ ${fmtDate(f.new_date.value)} เวลา ${f.start_time.value}-${f.end_time.value} ห้อง ${room}`;
    const tail = `${reason ? `\nเหตุผล: ${reason}` : ''}\n(คาบถัดไปเรียนตามตารางปกติ)`;
    const from = fmtDate(f.original_date.value);
    $('.notify-preview', form).textContent = previewText(
      f.original_date.value &&
        f.new_date.value &&
        (convert
          ? `สอนชดเชย: วิชา "${course.course_name}" ที่งดเรียนวันที่ ${from} จะสอนชดเชย${where}${tail}`
          : `ย้ายไปสอนชดเชย: วิชา "${course.course_name}" งดเรียนวันที่ ${from} และไปสอนชดเชย${where}${tail}`)
    );
  };

  if (!convert) bindDatePicker(form, 'original_date', preview);
  f.reason.addEventListener('input', preview);
  $('[data-change-orig]', form)?.addEventListener('click', e => {
    const box = $('.orig-picker', form);
    box.hidden = false;
    e.currentTarget.closest('.orig-line').remove();
    $('input[type=radio]:checked, input[type=radio]', box)?.focus();
  });
  // เวลาเลือกจากปุ่ม "ช่วงที่ทุกคนว่าง" เป็นหลัก — ช่องเวลาพับไว้ใน "กำหนดเวลาเอง" สรุปเวลาที่เลือกไว้ที่หัวข้อ
  const timeNow = () => {
    $('.time-now', form).textContent = `${f.start_time.value}–${f.end_time.value}`;
  };
  ['start_time', 'end_time'].forEach(n => f[n].addEventListener('change', timeNow));
  // ห้อง: เฉพาะห้องที่ว่างตามวัน-เวลาที่เลือก · ค่าว่าง = ห้องประจำของวิชา (เสนอเฉพาะเมื่อห้องประจำว่าง)
  bindFreeRooms(form, { dateName: 'new_date', course, ownRoomDefault: true, onChange: preview });
  bindDayAvailability(form, {
    course,
    dateName: 'new_date',
    defaultDuration: toMin(course.end_time) - toMin(course.start_time)
  });

  bindForm(form, async data => {
    delete data.original_date_pick;
    const payload = clean(data);
    if (convert) payload.convert_cancel = true;
    const r = await api('POST', `/courses/${course.id}/move-once`, payload);
    closeModal();
    toast(
      `นัดสอนชดเชย ${esc(fmtDate(data.new_date))} ${data.start_time}–${data.end_time} แล้ว · แจ้ง${esc(recipientsText(r.notified))}`
    );
    await onDone?.();
  });
}

// ผู้สอนของวิชา: เจ้าของ + ผู้สอนร่วม (ผู้สอนร่วมมีสิทธิ์เหมือนเจ้าของ)
// เพิ่ม/นำออกได้: เจ้าของวิชา, เจ้าหน้าที่วิชาการ, admin
export async function showCourseTeachers(course, onChange = () => {}) {
  const role = me().role;
  const teachers = await api('GET', `/courses/${course.id}/teachers`);
  const owner = teachers.find(t => t.is_owner);
  const canManage = ['academic_staff', 'admin'].includes(role) || (role === 'teacher' && owner?.id === me().id);
  const candidates = canManage ? (await api('GET', '/teachers')).filter(t => !teachers.some(x => x.id === t.id)) : [];

  const body = openModal(
    `ผู้สอน · ${course.course_name}`,
    `<p class="hint">ผู้สอนร่วมทำได้เหมือนเจ้าของวิชา: งดเรียน สอนชดเชย จัดสอบ เปลี่ยนห้อง และดูตารางนักศึกษา${canManage ? '' : ' · เพิ่ม/นำออกได้เฉพาะเจ้าของวิชาหรือเจ้าหน้าที่'}</p>` +
      table(
        ['ชื่อ', 'อีเมล', 'บทบาท', ''],
        teachers.map(t => [
          `<strong>${esc(t.name)}</strong>${t.id === me().id ? ' <span class="badge muted">คุณ</span>' : ''}`,
          esc(t.email),
          t.is_owner ? '<span class="badge">เจ้าของวิชา</span>' : '<span class="badge muted">ผู้สอนร่วม</span>',
          canManage && !t.is_owner
            ? `<button class="btn btn-sm btn-outline-danger" data-remove="${t.id}">นำออก</button>`
            : ''
        ])
      ) +
      (canManage
        ? `<h3>เพิ่มผู้สอนร่วม</h3>` +
          (candidates.length
            ? `<form class="inline-form">
          <select name="teacher_id" required aria-label="เลือกอาจารย์ที่จะเพิ่มเป็นผู้สอนร่วม"><option value="">-- เลือกอาจารย์ --</option>${candidates
            .map(t => `<option value="${t.id}">${esc(t.name)} (${esc(t.email)})</option>`)
            .join('')}</select>
          <button class="btn btn-primary" type="submit"><i class="bi bi-person-plus" aria-hidden="true"></i> เพิ่ม</button>
        </form>
        <p class="hint">อาจารย์ที่เพิ่มต้องว่างใน${courseTime(course)} ทุกสัปดาห์ และจะได้รับแจ้งเตือน</p>`
            : '<p class="hint">ไม่มีอาจารย์ท่านอื่นที่เพิ่มได้</p>')
        : ''),
    { wide: true }
  );

  const refresh = async () => {
    await showCourseTeachers(course, onChange);
    onChange();
  };
  const form = $('form', body);
  if (form)
    bindForm(form, async data => {
      const r = await api('POST', `/courses/${course.id}/teachers`, { teacher_id: Number(data.teacher_id) });
      toast(esc(r.message));
      await refresh();
    });
  body.querySelectorAll('[data-remove]').forEach(b =>
    b.addEventListener('click', async () => {
      const t = teachers.find(x => x.id === Number(b.dataset.remove));
      const ok = await confirmDialog(`นำอาจารย์${t.name} ออกจากผู้สอนร่วมวิชา "${course.course_name}"?`, {
        confirmText: 'นำออก',
        danger: true
      });
      if (!ok) return;
      try {
        const r = await api('DELETE', `/courses/${course.id}/teachers/${t.id}`);
        toast(esc(r.message));
        await refresh();
      } catch (err) {
        showError(err);
      }
    })
  );
}

// Break-glass: ผู้ดูแลระบบยกเลิกคาบแทนอาจารย์กรณีฉุกเฉิน
export function showEmergencyCancel(course) {
  const counts =
    course.student_count == null
      ? {}
      : { students: course.student_count, teachers: course.teacher_count || 1, teacherWord: 'ผู้สอน' };
  const body = openModal(
    `ยกเลิกคาบฉุกเฉิน · ${course.course_name}`,
    `<form>
    <div class="alert alert-danger small d-flex gap-2" role="alert">
      <i class="bi bi-exclamation-triangle-fill" aria-hidden="true"></i>
      <div>ใช้เฉพาะกรณีฉุกเฉินที่อาจารย์ยกเลิกเองไม่ได้ ระบบจะ<strong>แจ้งนักศึกษาและอาจารย์ทุกคนในวิชาทันที</strong>
        บันทึกลงประวัติการใช้งานพร้อมป้าย "ฉุกเฉิน" และอาจารย์จะยกเลิกการงดครั้งนี้เองไม่ได้</div>
    </div>
    <p class="hint">ผู้สอน: ${esc(course.teacher_name)}${course.co_teacher_names ? ', ' + esc(course.co_teacher_names) : ''}</p>
    ${classDatePicker(course, 'cancel_date', 'วันที่ยกเลิก')}
    ${field('เหตุผล', '<textarea name="reason" rows="3" minlength="10" required placeholder="เช่น อาจารย์ป่วยกะทันหัน ติดต่อไม่ได้"></textarea>', 'อย่างน้อย 10 ตัวอักษร — เก็บไว้ตรวจสอบภายหลังและส่งให้ทุกคนในวิชา')}
    ${notifySummary(counts)}
    ${submitRow('<i class="bi bi-exclamation-triangle" aria-hidden="true"></i> ยกเลิกคาบและแจ้งเตือน')}
  </form>`
  );
  const form = $('form', body);
  bindDatePicker(form, 'cancel_date', () => {});
  $('[type=submit]', body).className = 'btn btn-danger';
  bindForm(form, async data => {
    const ok = await confirmDialog(
      `ยกเลิกวิชา "${course.course_name}" วันที่ ${fmtDate(data.cancel_date)} กรณีฉุกเฉิน? ระบบจะแจ้งนักศึกษาและอาจารย์ทุกคนทันที`,
      { title: 'ยืนยันยกเลิกคาบฉุกเฉิน', confirmText: 'ยกเลิกคาบ', danger: true }
    );
    if (!ok) return;
    const r = await api('POST', `/staff/courses/${course.id}/emergency-cancel`, {
      cancel_date: data.cancel_date,
      reason: data.reason.trim()
    });
    toast(esc(r.message));
    closeModal();
  });
}
