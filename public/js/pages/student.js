// หน้าของนักศึกษา
import { loadStudentWeekData, renderWeek, nextItem, weekStatusText } from '../components/timetable.js';
import { api } from '../core/api.js';
import { $, esc } from '../core/dom.js';
import { DAYS } from '../core/constants.js';
import { fmtDate, today, courseTime, dayTh, relDay, toMin, nowTime } from '../core/format.js';
import { me } from '../core/session.js';
import { toast, showError, pageHead, table, field, empty, confirmDialog } from '../core/ui.js';

// ================= นักศึกษา =================

// "อีก 25 นาที" / "อีก 2 ชม. 10 นาที" / "กำลังเรียน · เหลือ 40 นาที" (เฉพาะวันนี้) — วันอื่นไม่มี
export function nextStatus(n, now = nowTime(), t = today()) {
  if (n.date !== t) return '';
  const left = m => (m >= 60 ? `${Math.floor(m / 60)} ชม.${m % 60 ? ` ${m % 60} นาที` : ''}` : `${m} นาที`);
  const toStart = toMin(n.start) - toMin(now);
  return toStart > 0 ? `อีก ${left(toStart)}` : `กำลังเรียน · เหลือ ${left(toMin(n.end) - toMin(now))}`;
}

// การ์ด "คาบถัดไป" — ตอบคำถามแรกของนักศึกษา: ตอนนี้ต้องไปไหน เมื่อไร (รวมคาบชดเชย/สอบ ข้ามคาบที่งด)
// ห้องตัวใหญ่ข้างเวลา (สิ่งที่ต้องรู้ตอนเดินไปเรียน) · วันนี้บอกว่าอีกกี่นาที / กำลังเรียนอยู่
function nextUpCard(data) {
  const n = nextItem(data);
  if (!n) return '';
  const status = nextStatus(n);
  const extra = [n.teacher, n.replaces ? `แทนคาบวันที่ ${fmtDate(n.replaces)}` : '', n.state ? n.note : '']
    .filter(Boolean)
    .map(esc)
    .join(' · ');
  return `<section class="next-up c${n.color ?? 0}${n.state ? ' ' + n.state : ''}" aria-label="คาบถัดไป">
    <div class="next-when"><span>${relDay(n.date)}${status ? ` · <b>${status}</b>` : ''}</span><strong>${n.start}–${n.end}</strong></div>
    <div class="next-room"><span>ห้อง</span><strong>${esc(n.room || '—')}</strong></div>
    <div class="next-what">
      ${n.badge ? `<span class="badge ${n.state === 'exam' ? 'warn' : ''}">${esc(n.badge)}</span>` : ''}
      <h2>${esc(n.title)}</h2>
      ${extra ? `<p>${extra}</p>` : ''}
    </div>
  </section>`;
}

// week = วันใดก็ได้ในสัปดาห์ที่จะเปิด · highlight = วันที่ที่คาบกระพริบ (ลิงก์จากการแจ้งเตือน #schedule?week=...)
export async function studentSchedule(el, week, { highlight } = {}) {
  const data = await loadStudentWeekData(me().id);
  const courses = data.courses;
  el.innerHTML =
    pageHead('ตารางเรียนของฉัน', courses.length ? `${courses.length} วิชา · ${weekStatusText(data)}` : '') +
    nextUpCard(data) +
    '<div id="studentWeek"></div>' +
    (courses.length
      ? `<details class="course-list"><summary>วิชาที่ลงทะเบียน (${courses.length} วิชา)</summary>` +
        table(
          ['วิชา', 'วัน-เวลา', 'ห้อง', 'อาจารย์'],
          courses.map(c => [esc(c.course_name), courseTime(c), esc(c.room || '-'), esc(c.teacher_name)])
        ) +
        '</details>'
      : '');
  renderWeek($('#studentWeek', el), data, {
    startWeek: week,
    highlight,
    emptyHtml: empty(
      'ยังไม่ได้ลงทะเบียนวิชา — ลงทะเบียนแล้วตารางเรียนจะขึ้นที่นี่',
      '<a class="btn btn-primary btn-sm" href="#enroll"><i class="bi bi-journal-plus" aria-hidden="true"></i> ไปลงทะเบียนวิชา</a>'
    )
  });
}

// วิชาที่ลงไว้ซึ่งเวลาเรียนประจำทับกับวิชานี้ (ไม่มีคืน undefined) — server เช็คซ้ำรวมสอบ/ชดเชยตอนกดลงทะเบียน
const clashWith = (course, mine) =>
  mine.find(
    m =>
      m.id !== course.id &&
      m.day_of_week.toLowerCase() === course.day_of_week.toLowerCase() &&
      toMin(course.start_time) < toMin(m.end_time) &&
      toMin(course.end_time) > toMin(m.start_time)
  );

export async function studentEnroll(el) {
  const [all, mine] = await Promise.all([api('GET', '/courses'), api('GET', `/schedule/student/${me().id}`)]);
  const enrolled = new Set(mine.map(c => c.id));

  el.innerHTML =
    pageHead('ลงทะเบียนวิชา', 'วิชาที่เวลาชนกับวิชาที่ลงไว้แล้วจะลงไม่ได้ · ลงแล้วถอนเองไม่ได้ ต้องติดต่อเจ้าหน้าที่') +
    `<form class="toolbar" role="search" id="enrollFilter">
      ${field('ค้นหา', '<input type="search" name="q" placeholder="ชื่อวิชา อาจารย์ หรือห้อง" autocomplete="off">')}
      ${field('วัน', `<select name="day"><option value="">ทุกวัน</option>${DAYS.map(d => `<option value="${d}">${dayTh(d)}</option>`).join('')}</select>`)}
      <label class="toolbar-check"><input type="checkbox" name="open"> ซ่อนวิชาที่ลงแล้ว</label>
    </form>
    <p class="meta" id="enrollCount" aria-live="polite"></p>
    <div id="enrollList"></div>`;

  // กรองในเครื่อง (รายวิชาโหลดมาครบแล้ว) — ไม่ต้องเรียก server ทุกครั้งที่พิมพ์
  const form = $('#enrollFilter', el);
  const draw = () => {
    const q = form.elements.q.value.trim().toLowerCase();
    const day = form.elements.day.value;
    const hideEnrolled = form.elements.open.checked;
    const list = all.filter(
      c =>
        (!q || [c.course_name, c.teacher_name, c.room].some(v => (v || '').toLowerCase().includes(q))) &&
        (!day || c.day_of_week.toLowerCase() === day.toLowerCase()) &&
        !(hideEnrolled && enrolled.has(c.id))
    );
    $('#enrollCount', el).textContent = `แสดง ${list.length} จาก ${all.length} วิชา`;
    const action = c => {
      if (enrolled.has(c.id)) return `<span class="badge ok" tabindex="-1" data-done="${c.id}">ลงทะเบียนแล้ว</span>`;
      const clash = clashWith(c, mine);
      if (clash)
        return `<span class="badge danger">ชนกับ ${esc(clash.course_name)}</span>
          <button class="btn btn-sm btn-outline-secondary" disabled aria-label="ลงทะเบียน ${esc(c.course_name)} ไม่ได้ เวลาชนกับ ${esc(clash.course_name)}">ลงทะเบียน</button>`;
      return `<button class="btn btn-sm btn-primary" data-enroll="${c.id}">ลงทะเบียน</button>`;
    };
    $('#enrollList', el).innerHTML = !all.length
      ? empty('ยังไม่มีวิชาให้ลงทะเบียน')
      : !list.length
        ? empty('ไม่พบวิชาที่ตรงกับการค้นหา — ลองเปลี่ยนคำค้นหรือเลือก "ทุกวัน"')
        : table(
            ['วิชา', 'อาจารย์', 'วัน-เวลา', 'ห้อง', ''],
            list.map(c => [
              `<strong>${esc(c.course_name)}</strong>`,
              esc(c.teacher_name),
              courseTime(c),
              esc(c.room || '-'),
              `<div class="actions">${action(c)}</div>`
            ])
          );
  };
  form.addEventListener('input', draw);
  form.addEventListener('submit', e => e.preventDefault());
  draw();

  el.onclick = async e => {
    const btn = e.target.closest('[data-enroll]');
    if (!btn) return;
    const course = all.find(c => c.id === Number(btn.dataset.enroll));
    // ลงแล้วนักศึกษาถอนเองไม่ได้ — ถามก่อน กันแตะพลาดบนมือถือ
    const ok = await confirmDialog(
      `${courseTime(course)} · ห้อง ${course.room || '-'} · ${course.teacher_name}\nลงทะเบียนแล้วถอนเองไม่ได้ ถ้าต้องการถอนต้องติดต่อเจ้าหน้าที่`,
      { title: `ลงทะเบียน "${course.course_name}"?`, confirmText: 'ลงทะเบียน' }
    );
    if (!ok) return;
    btn.disabled = true;
    try {
      await api('POST', '/enroll', { course_id: course.id });
      toast(`ลงทะเบียน "${esc(course.course_name)}" สำเร็จ — ดูได้ที่ <a href="#schedule">ตารางเรียน</a>`);
      // วาดเฉพาะรายการใหม่ คำค้น/ตัวกรองที่ตั้งไว้ไม่หาย · วิชาที่ลงแล้วใช้เช็คชนกับวิชาอื่นต่อ
      enrolled.add(course.id);
      mine.push(course);
      draw();
      $(`[data-done="${course.id}"]`, el)?.focus(); // ปุ่มเดิมหายไป -> โฟกัสที่ป้าย "ลงทะเบียนแล้ว" แทน
    } catch (err) {
      showError(err);
      btn.disabled = false;
    }
  };
}

export async function studentExams(el) {
  const exams = await api('GET', `/exams/student/${me().id}`);
  el.innerHTML =
    pageHead('ตารางสอบ', 'สอบนอกเวลาของทุกวิชาที่ลงทะเบียน') +
    table(
      ['วันที่', 'เวลา', 'วิชา', 'ห้อง', 'หมายเหตุ'],
      exams.map(e => [
        fmtDate(e.exam_date) + (e.exam_date < today() ? ' <span class="badge muted">ผ่านแล้ว</span>' : ''),
        `${e.start_time}–${e.end_time}`,
        esc(e.course_name),
        esc(e.room || '-'),
        esc(e.note || '-')
      ]),
      'ยังไม่มีสอบนอกเวลา — เมื่ออาจารย์จัดสอบ ระบบจะแจ้งเตือนและแสดงที่นี่'
    );
}

export async function studentMakeups(el) {
  const list = await api('GET', `/makeup-classes/student/${me().id}`);
  el.innerHTML =
    pageHead('คาบสอนชดเชย', 'คาบที่อาจารย์ย้ายไปสอนวันอื่นเป็นครั้งคราว') +
    table(
      ['วิชา', 'งดเรียนวันที่', 'ย้ายไปวันที่', 'เวลา', 'ห้อง', 'เหตุผล'],
      list.map(m => [
        esc(m.course_name),
        fmtDate(m.original_date),
        `<strong>${fmtDate(m.new_date)}</strong>`,
        `${m.start_time}–${m.end_time}`,
        esc(m.room || '-'),
        esc(m.reason || '-')
      ]),
      'ยังไม่มีคาบสอนชดเชย — เมื่ออาจารย์ย้ายคาบ ระบบจะแจ้งเตือนและแสดงที่นี่'
    );
}
