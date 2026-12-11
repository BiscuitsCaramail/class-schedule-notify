// หน้าที่หลาย role ใช้ร่วมกัน: การแจ้งเตือน ตารางนักศึกษา ตารางสอบ เปลี่ยนรหัสผ่าน
import { loadStudentWeekData, renderWeek } from '../components/timetable.js';
import { api } from '../core/api.js';
import { $, esc } from '../core/dom.js';
import { fmtDate, fmtDateTime, clean, today, dayTh, mondayOf, toMin, relDay } from '../core/format.js';
import { me } from '../core/session.js';
import { setMenuBadge } from '../core/nav.js';
import { bindFreeRooms } from '../components/room-picker.js';
import { bindDayAvailability, loadDayBusy, dayStripHtml, freeSlots } from '../components/day-availability.js';
import {
  toast,
  showError,
  openModal,
  closeModal,
  bindForm,
  field,
  pageHead,
  empty,
  LOADING,
  submitRow,
  timeInput,
  upcomingDateInput,
  table,
  promptDialog,
  recipientsText,
  notifySummary,
  courseRecipients,
  stackDialog
} from '../core/ui.js';

// ================= หน้าที่ใช้ร่วมกันหลาย role =================

// ประเภทการแจ้งเตือน (kind จาก server) -> ไอคอน + ชื่อ · สีใช้ชุดเดียวกับป้ายในตาราง (งด = แดง ชดเชย = คราม สอบ = อำพัน)
const NOTE_KIND = {
  cancel: { icon: 'calendar-x', label: 'งดเรียน' },
  makeup: { icon: 'arrow-repeat', label: 'สอนชดเชย' },
  exam: { icon: 'pencil-square', label: 'สอบ' },
  exam_cancel: { icon: 'pencil-square', label: 'ยกเลิกสอบ' },
  restore: { icon: 'arrow-counterclockwise', label: 'กลับมาเรียนปกติ' },
  room: { icon: 'door-open', label: 'เปลี่ยนห้อง' },
  course: { icon: 'journal-text', label: 'แก้ไขวิชา' }
};
const noteKind = n =>
  NOTE_KIND[n.kind] || (n.course_id ? { icon: 'bell', label: '' } : { icon: 'megaphone', label: '' });

// หน้าตารางของ role นี้ (ลิงก์ "ดูในตาราง" พาไปสัปดาห์ที่มีผล) — role อื่นไม่มีตารางรายสัปดาห์
const SCHEDULE_PAGE = { student: 'schedule', teacher: 'timetable' };

export async function viewNotifications(el) {
  const list = await api('GET', '/notifications/me');
  const page = SCHEDULE_PAGE[me().role];
  const note = n => {
    const k = noteKind(n);
    return `<article class="note${n.read_at ? '' : ' unread'}" data-kind="${esc(n.kind || '')}">
      <span class="note-icon" aria-hidden="true"><i class="bi bi-${k.icon}"></i></span>
      <div class="note-body">
        <div class="note-head">${k.label ? `<b>${k.label}</b>` : ''}${n.ref_date ? `<span class="note-date">${esc(relDay(n.ref_date))}</span>` : ''}${n.course_name ? `<span>${esc(n.course_name)}</span>` : ''}</div>
        <p>${esc(n.message)}</p>
        <div class="note-foot"><time>ส่งเมื่อ ${fmtDateTime(n.sent_at)}</time>${
          page && n.ref_date
            ? `<a class="note-link" href="#${page}?week=${esc(n.ref_date)}">ดูในตาราง <i class="bi bi-arrow-right" aria-hidden="true"></i></a>`
            : ''
        }</div>
      </div></article>`;
  };
  const fresh = list.filter(n => !n.read_at);
  const seen = list.filter(n => n.read_at);
  el.innerHTML =
    pageHead('การแจ้งเตือน', 'ทุกการเปลี่ยนแปลงที่เกี่ยวกับคุณ (ส่งทางอีเมลด้วย) · ล่าสุด 100 รายการ') +
    (list.length
      ? (fresh.length
          ? `<h2 class="section-title">ใหม่ <span class="badge">${fresh.length}</span></h2><div class="notes">${fresh.map(note).join('')}</div>`
          : '') +
        (seen.length
          ? `<h2 class="section-title">${fresh.length ? 'ก่อนหน้า' : 'อ่านแล้วทั้งหมด'}</h2><div class="notes">${seen.map(note).join('')}</div>`
          : '')
      : empty('ยังไม่มีการแจ้งเตือน — เมื่อมีการงดเรียน สอนชดเชย หรือสอบ จะขึ้นที่นี่'));

  // เปิดดูแล้ว = อ่านแล้ว (ตัวเลขข้างเมนูหาย) · หน้านี้ยังแสดงป้าย "ใหม่" จนกว่าจะเปิดครั้งถัดไป
  if (fresh.length) {
    api('POST', '/notifications/read')
      .then(() => setMenuBadge('notifications', 0))
      .catch(() => {});
  }
}

// ตารางเรียนรายสัปดาห์ + สอบ + คาบชดเชย ของนักศึกษาคนหนึ่ง
export async function showStudentTimetable(student) {
  openModal(`ตารางเรียนของ ${student.name}`, LOADING, { wide: true });
  const data = await loadStudentWeekData(student.id);
  const isTeacher = me().role === 'teacher';

  const body = openModal(
    `ตารางเรียนของ ${student.name}`,
    (isTeacher ? '<p class="hint">★ = วิชาที่คุณสอน</p>' : '') + '<div id="studentWeek"></div>',
    { wide: true }
  );
  renderWeek($('#studentWeek', body), data, { mark: c => isTeacher && c.teacher_id === me().id });
}

// ดูตารางของนักศึกษาทุกคนในวิชา — เลือกทีละคน เห็นตารางรายสัปดาห์เหมือนที่นักศึกษาเห็น
export async function showStudentsSchedule(course) {
  const body = openModal(`นักศึกษาในวิชา ${course.course_name}`, LOADING, { wide: true });
  const students = await api('GET', `/courses/${course.id}/students-schedule`);
  if (!students.length) {
    body.innerHTML = empty('ยังไม่มีนักศึกษาลงทะเบียนวิชานี้');
    return;
  }

  body.innerHTML = `
    <p class="hint">ตารางที่นักศึกษาแต่ละคนเห็นจริง (รวมงดเรียน ชดเชย สอบ) ใช้ประกอบการตัดสินใจก่อนย้ายวันเรียน · ★ = วิชานี้</p>
    <div class="chips">${students
      .map(
        (s, i) =>
          `<button type="button" class="chip${i === 0 ? ' active' : ''}" data-sid="${s.studentId}" aria-pressed="${i === 0}">${esc(s.studentName)}</button>`
      )
      .join('')}</div>
    <div id="studentWeek"></div>`;

  const cache = new Map();
  const pick = async studentId => {
    body.querySelectorAll('[data-sid]').forEach(b => {
      const on = Number(b.dataset.sid) === studentId;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', String(on));
    });
    const box = $('#studentWeek', body);
    if (!cache.has(studentId)) {
      box.innerHTML = LOADING;
      cache.set(studentId, await loadStudentWeekData(studentId));
    }
    renderWeek(box, cache.get(studentId), { mark: c => c.id === course.id });
  };

  body
    .querySelectorAll('[data-sid]')
    .forEach(btn => btn.addEventListener('click', () => pick(Number(btn.dataset.sid)).catch(showError)));
  await pick(students[0].studentId);
}

// ดูตารางสอบของวิชา (อาจารย์เจ้าของวิชาเพิ่ม/ยกเลิกได้)
// ตารางของนักศึกษาที่ชน — กดจากกล่อง error ตอนงด/ชดเชย/สอบ/แก้เวลาวิชาไม่ผ่าน (ลงทะเบียนไว้ด้วย setConflictPeek ใน main.js)
// เปิดเป็นหน้าต่างซ้อน ฟอร์มที่กรอกค้างจึงไม่หาย · เปิดที่สัปดาห์ของวันที่ขอ · ★ = วิชาที่ชน
// form = ฟอร์มที่ error (ถ้ามี) — ช่วงที่ทุกคนว่างในภาพรวมกดแล้วกรอกเวลาในฟอร์มนั้น + ปิดหน้าต่างนี้
export async function showConflictStudents(data, form = null) {
  const students = [...new Map(data.conflicts.filter(c => c.studentId).map(c => [c.studentId, c])).values()];
  if (!students.length) return;
  const clashIds = new Set(data.conflicts.map(c => c.conflictCourseId).filter(Boolean));
  const s = data.slot || {};
  const when = s.date
    ? `${fmtDate(s.date)} ${s.start_time}–${s.end_time}`
    : s.day_of_week
      ? `ทุกวัน${dayTh(s.day_of_week)} ${s.start_time}–${s.end_time}`
      : '';
  // ภาพรวมทุกคน (อาจารย์ + วันที่ระบุ): แถบช่วงว่างของวันนั้น + ช่วงที่ต้องการ + ช่วงที่ทุกคนว่าง — ไม่ต้องไล่ดูทีละคน
  const overview = s.date && s.course_id && me().role === 'teacher';
  const { body, close } = stackDialog(
    `ตารางของนักศึกษาที่ชน (${students.length} คน)`,
    `${when ? `<p class="hint">ช่วงที่ต้องการ: <strong>${when}</strong> (กรอบเส้นประในตาราง) · ★ = วิชาที่ชน</p>` : ''}
    <div class="chips">${overview ? '<button type="button" class="chip active" data-sid="all" aria-pressed="true"><i class="bi bi-people" aria-hidden="true"></i> ภาพรวมทุกคน</button>' : ''}${students
      .map(
        (c, i) =>
          `<button type="button" class="chip${!overview && i === 0 ? ' active' : ''}" data-sid="${c.studentId}" aria-pressed="${!overview && i === 0}">${esc(c.studentName)}</button>`
      )
      .join('')}</div>
    <div class="peek-week"></div>`
  );
  const box = $('.peek-week', body);
  const cache = new Map();
  const ghost = s.date
    ? { date: s.date, start: s.start_time, end: s.end_time }
    : s.day_of_week
      ? { day: s.day_of_week, start: s.start_time, end: s.end_time }
      : null;
  const showOverview = async () => {
    box.innerHTML = LOADING;
    let busy;
    try {
      busy = await loadDayBusy(s.course_id, s.date);
    } catch (err) {
      box.innerHTML = empty(esc(err.message));
      return;
    }
    const duration = toMin(s.end_time) - toMin(s.start_time);
    const slots = freeSlots(busy, duration, toMin(s.start_time));
    box.innerHTML = `<h3 class="section-title">${esc(fmtDate(s.date))} — ผู้สอนและนักศึกษาทุกคนในวิชา</h3>
      <p class="avail-legend"><i class="lg teacher"></i>ผู้สอนไม่ว่าง <i class="lg student"></i>นักศึกษาบางคนไม่ว่าง <i class="lg pick"></i>ช่วงที่ต้องการ</p>
      ${dayStripHtml(busy, { start: s.start_time, end: s.end_time })}
      ${
        slots.length
          ? `<div class="avail-slots"><span>ช่วงที่ทุกคนว่างวันนั้น (ยาวเท่าเดิม)${canFill ? ' — กดเพื่อใช้เวลานี้ในฟอร์ม' : ''}:</span>
            ${slots
              .map(x =>
                canFill
                  ? `<button type="button" class="chip" data-fill="${x.start}|${x.end}">${x.start}–${x.end}</button>`
                  : `<strong>${x.start}–${x.end}</strong>`
              )
              .join(' ')}</div>`
          : '<p class="avail-status">วันนั้นไม่มีช่วงที่ทุกคนว่างพอ — ลองเลือกวันอื่น</p>'
      }`;
  };
  // กรอกเวลาในฟอร์มได้เมื่อฟอร์มมีช่องเวลา และวันที่ในฟอร์มยังเป็นวันเดียวกับที่ชน
  const formDate = form && (form.elements.new_date || form.elements.exam_date);
  const canFill = !!(form?.elements.start_time && formDate && formDate.value === s.date);
  box.addEventListener('click', e => {
    const b = e.target.closest('[data-fill]');
    if (!b) return;
    const [start, end] = b.dataset.fill.split('|');
    form.elements.start_time.value = start;
    form.elements.end_time.value = end;
    form.elements.end_time.dispatchEvent(new Event('change', { bubbles: true })); // ห้องว่าง/แถบช่วงว่าง/ตัวอย่างข้อความอัปเดต
    close();
    form.elements.start_time.focus();
  });
  const pick = async id => {
    body.querySelectorAll('[data-sid]').forEach(b => {
      const on = b.dataset.sid === String(id);
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', String(on));
    });
    if (id === 'all') return showOverview();
    if (!cache.has(id)) {
      box.innerHTML = LOADING;
      try {
        cache.set(id, await loadStudentWeekData(id));
      } catch (err) {
        box.innerHTML = empty(esc(err.message));
        return;
      }
    }
    renderWeek(box, cache.get(id), {
      startWeek: s.date ? mondayOf(s.date) : undefined,
      mark: c => clashIds.has(c.id),
      ghost
    });
  };
  body
    .querySelectorAll('[data-sid]')
    .forEach(b => b.addEventListener('click', () => pick(b.dataset.sid === 'all' ? 'all' : Number(b.dataset.sid))));
  await pick(overview ? 'all' : students[0].studentId);
}

// ฟอร์มเพิ่มสอบ: แถบช่วงว่างของวันที่เลือก + ห้องเฉพาะที่ว่าง + บอกก่อนกดว่าจะแจ้งกี่คนด้วยข้อความอะไร
// onChange = เรียกหลังเพิ่ม/ยกเลิกสอบสำเร็จ (หน้าที่เปิดมาวาดใหม่ เช่น ป้ายบนการ์ดวิชา)
export async function showExams(course, { manage = false, onChange } = {}) {
  const exams = await api('GET', `/courses/${course.id}/exams`);

  const body = openModal(
    `สอบนอกเวลา · ${course.course_name}`,
    `<h3>รายการสอบ</h3>` +
      table(
        ['วันที่', 'เวลา', 'ห้อง', 'หมายเหตุ', ...(manage ? [''] : [])],
        exams.map(e => [
          fmtDate(e.exam_date),
          `${e.start_time}–${e.end_time}`,
          esc(e.room || '-'),
          esc(e.note || '-'),
          ...(manage
            ? [
                e.exam_date >= today()
                  ? `<button class="btn btn-sm btn-outline-danger" data-del="${e.id}">ยกเลิกสอบ</button>`
                  : '<span class="badge muted">ผ่านแล้ว</span>'
              ]
            : [])
        ])
      ) +
      (manage
        ? `<h3>เพิ่มสอบ</h3>
      <form id="examForm">
        <div class="form-grid">${field('วันที่สอบ', upcomingDateInput('exam_date'))}${field('เริ่ม', timeInput('start_time'))}${field('จบ', timeInput('end_time'))}</div>
        <div class="availability"></div>
        ${field('ห้อง', '<select name="room"></select>', '<span class="room-status" aria-live="polite"></span>')}
        ${field('หมายเหตุ (ส่งถึงนักศึกษาด้วย)', '<input name="note" maxlength="300" placeholder="เช่น สอบกลางภาค นำเครื่องคิดเลขมาด้วย">')}
        <p class="hint">ระบบจะเช็คว่าเวลาสอบไม่ชนกับคาบเรียน/สอบอื่นของนักศึกษาและผู้สอนก่อนบันทึก</p>
        ${notifySummary(courseRecipients(course))}
        ${submitRow('เพิ่มสอบและแจ้งเตือน')}
      </form>`
        : ''),
    { wide: true }
  );

  if (!manage) return;
  const form = $('#examForm', body);
  const f = form.elements;
  // ตัวอย่างข้อความ — รูปแบบเดียวกับ server (routes/class-changes.js "เพิ่มสอบนอกเวลา")
  const preview = () => {
    const note = f.note.value.trim();
    $('.notify-preview', form).textContent =
      f.exam_date.value && f.start_time.value && f.end_time.value
        ? `ตัวอย่างข้อความที่ส่ง:\nเพิ่มสอบนอกเวลา: วิชา "${course.course_name}" วันที่ ${fmtDate(f.exam_date.value)} เวลา ${f.start_time.value}-${f.end_time.value} ห้อง ${f.room.value || 'ไม่ระบุ'}${note ? `\nหมายเหตุ: ${note}` : ''}`
        : '';
  };
  f.note.addEventListener('input', preview);
  bindFreeRooms(form, { dateName: 'exam_date', course, onChange: preview });
  bindDayAvailability(form, { course, dateName: 'exam_date', defaultDuration: 120 });
  bindForm(form, async data => {
    const r = await api('POST', `/courses/${course.id}/exams`, clean(data));
    toast(`เพิ่มสอบ ${esc(fmtDate(data.exam_date))} แล้ว · แจ้ง${esc(recipientsText(r.notified))}`);
    onChange?.();
    showExams(course, { manage, onChange });
  });
  body.querySelectorAll('[data-del]').forEach(btn =>
    btn.addEventListener('click', async () => {
      const exam = exams.find(x => x.id === Number(btn.dataset.del));
      const reason = await promptDialog('เหตุผล (ไม่บังคับ — ส่งถึงนักศึกษาด้วย)', {
        title: `ยกเลิกสอบ ${fmtDate(exam.exam_date)}?`,
        message: `${exam.start_time}–${exam.end_time} ห้อง ${exam.room || 'ไม่ระบุ'} — ระบบจะแจ้ง${recipientsText(courseRecipients(course))} ทันที`,
        confirmText: 'ยกเลิกสอบ',
        danger: true
      });
      if (reason === null) return;
      try {
        const r = await api('DELETE', `/courses/${course.id}/exams/${exam.id}`, clean({ reason }));
        toast(`ยกเลิกสอบแล้ว · แจ้ง${esc(recipientsText(r.notified))}`);
        onChange?.();
        showExams(course, { manage, onChange });
      } catch (err) {
        showError(err);
      }
    })
  );
}

// เปลี่ยนรหัสผ่านของตัวเอง (ทุก role)
export function showChangePassword() {
  const body = openModal(
    'เปลี่ยนรหัสผ่าน',
    `<form>
    ${field('รหัสผ่านเดิม', '<input type="password" name="current_password" required autocomplete="current-password">')}
    ${field('รหัสผ่านใหม่', '<input type="password" name="new_password" minlength="8" required autocomplete="new-password">')}
    ${field('ยืนยันรหัสผ่านใหม่', '<input type="password" name="confirm" minlength="8" required autocomplete="new-password">')}
    ${submitRow('เปลี่ยนรหัสผ่าน')}
  </form>`
  );
  bindForm($('form', body), async data => {
    if (data.new_password !== data.confirm) throw new Error('รหัสผ่านใหม่ทั้งสองช่องไม่ตรงกัน');
    const r = await api('PATCH', '/me/password', {
      current_password: data.current_password,
      new_password: data.new_password
    });
    toast(esc(r.message));
    closeModal();
  });
}
