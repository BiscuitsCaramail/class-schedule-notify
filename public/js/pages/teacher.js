// หน้าของอาจารย์ (รวม Dashboard สรุปสถิติ)
import { statTiles, monthsBetween, fmtMonth, fmtMonthLong, groupedBarChart, bindCharts } from '../components/charts.js';
import { loadRange, saveRange, rangeForm, bindRangeForm } from '../components/date-range.js';
import {
  loadTeacherWeekData,
  renderWeek,
  weekStatusText,
  weekItems,
  makeupFor,
  nextItem
} from '../components/timetable.js';
import { api } from '../core/api.js';
import { $, esc } from '../core/dom.js';
import {
  fmtDate,
  fmtShort,
  courseTime,
  fmtNum,
  pct,
  today,
  courseColors,
  mondayOf,
  toMin,
  nowTime,
  relDay
} from '../core/format.js';
import { route } from '../core/nav.js';
import { me } from '../core/session.js';
import { toast, showError, pageHead, empty, table, moreMenu, promptDialog } from '../core/ui.js';
import { showStudentTimetable, showStudentsSchedule, showExams } from './common.js';
import {
  showCreateCourse,
  showChangeRoom,
  showCancelOnce,
  showCourseChanges,
  showMoveOnce,
  showCourseTeachers
} from './courses.js';

// ================= อาจารย์ =================

// การเปลี่ยนแปลงที่ยังไม่ถึงวันของวิชา (งด / ชดเชย / สอบ) เรียงตามวันที่ — แสดงบนการ์ด ให้เห็นผลของสิ่งที่เพิ่งทำ
function upcomingChanges(changes, course) {
  const t = today();
  return [
    ...changes.cancels
      .filter(x => x.course_id === course.id && x.cancel_date >= t && !makeupFor(changes, course.id, x.cancel_date))
      .map(x => ({ date: x.cancel_date, label: 'งด', cls: 'danger', icon: 'x-circle' })),
    ...changes.makeups
      .filter(m => m.course_id === course.id && m.new_date >= t)
      .map(m => ({ date: m.new_date, label: 'ชดเชย', cls: '', icon: 'arrow-repeat' })),
    ...changes.exams
      .filter(e => e.course_id === course.id && e.exam_date >= t)
      .map(e => ({ date: e.exam_date, label: 'สอบ', cls: 'warn', icon: 'pencil-square' }))
  ].sort((a, b) => a.date.localeCompare(b.date));
}

// การ์ดวิชา: งานหลัก 3 อย่าง (งด / ชดเชย / สอบ) อยู่หน้าการ์ด ที่เหลือเก็บใน "เพิ่มเติม"
// สีวิชา (จุดหน้าชื่อ) = สีเดียวกับคาบในตารางสอน · ป้ายการเปลี่ยนแปลงที่จะถึง กดแล้วเปิดประวัติ (ยกเลิก/เลิกงดได้จากที่นั่น)
function courseCard(c, color, changes) {
  const upcoming = upcomingChanges(changes, c);
  return `
      <article class="card">
        <h3><span class="swatch c${color}" aria-hidden="true"></span>${esc(c.course_name)} ${c.is_owner ? '' : '<span class="badge muted">สอนร่วม</span>'}</h3>
        <p class="meta">${courseTime(c)} · ห้อง ${esc(c.room || '-')} · นักศึกษา ${fmtNum(c.student_count)} คน</p>
        ${
          upcoming.length
            ? `<div class="card-changes"><span class="meta">ที่จะถึง:</span>${upcoming
                .slice(0, 3)
                .map(
                  u =>
                    `<button type="button" class="badge ${u.cls}" data-act="changes" data-id="${c.id}" aria-label="${u.label} ${fmtShort(u.date)} — เปิดประวัติการเปลี่ยนแปลงของวิชานี้"><i class="bi bi-${u.icon}" aria-hidden="true"></i> ${u.label} ${fmtShort(u.date)}</button>`
                )
                .join('')}${upcoming.length > 3 ? `<span class="meta">+${upcoming.length - 3}</span>` : ''}</div>`
            : ''
        }
        ${!c.is_owner ? `<p class="meta"><i class="bi bi-person" aria-hidden="true"></i> เจ้าของวิชา: ${esc(c.teacher_name)}</p>` : ''}
        ${c.co_teacher_names ? `<p class="meta"><i class="bi bi-people" aria-hidden="true"></i> ผู้สอนร่วม: ${esc(c.co_teacher_names)}</p>` : ''}
        <div class="actions">
          <button class="btn btn-sm btn-soft" data-act="cancel" data-id="${c.id}"><i class="bi bi-calendar-x" aria-hidden="true"></i> งดเรียน</button>
          <button class="btn btn-sm btn-soft" data-act="move" data-id="${c.id}"><i class="bi bi-arrow-repeat" aria-hidden="true"></i> สอนชดเชย</button>
          <button class="btn btn-sm btn-soft" data-act="exams" data-id="${c.id}"><i class="bi bi-pencil-square" aria-hidden="true"></i> สอบ</button>
          ${moreMenu([
            { act: 'changes', id: c.id, label: 'ประวัติการเปลี่ยนแปลง', icon: 'clock-history' },
            { act: 'students', id: c.id, label: 'ตารางนักศึกษา', icon: 'people' },
            { act: 'teachers', id: c.id, label: 'ผู้สอนร่วม', icon: 'person-plus' },
            { act: 'room', id: c.id, label: 'เปลี่ยนห้องประจำ', icon: 'door-open' }
          ])}
        </div>
      </article>`;
}

// คาบปกติของวันนี้ที่ยังสอนไม่จบและยังไม่ถูกงด (งดได้)
const remainingToday = items =>
  items.filter(i => i.course && !i.state && i.date === today() && toMin(i.end) > toMin(nowTime()));

// แผง "วันนี้คุณสอน" — จุดเริ่มของวันของอาจารย์: คาบวันนี้ + งด/ชดเชยได้ในคลิกเดียว + งดทุกคาบที่เหลือ (ป่วยกะทันหัน)
function todayPanel(data) {
  const items = weekItems(data, mondayOf(today()))
    .filter(i => i.date === today())
    .sort((a, b) => toMin(a.start) - toMin(b.start));
  const left = remainingToday(items);
  if (!items.length) {
    const n = nextItem(data);
    return `<section class="panel today-panel"><h2>วันนี้ไม่มีคาบสอน</h2>${
      n
        ? `<p class="meta">คาบถัดไป: <strong>${esc(n.title)}</strong> ${relDay(n.date)} ${n.start}–${n.end}${n.room ? ` · ห้อง ${esc(n.room)}` : ''}</p>`
        : ''
    }</section>`;
  }
  const row = i => {
    const ended = toMin(i.end) <= toMin(nowTime());
    const open = i.course && !i.state && !ended;
    return `<li class="today-item${ended ? ' done' : ''}">
      <time>${i.start}–${i.end}</time>
      <div><strong>${esc(i.title)}</strong> ${i.badge ? `<span class="badge ${i.state === 'cancelled' ? 'danger' : i.state === 'exam' ? 'warn' : ''}">${esc(i.badge)}</span>` : ''}
        <span class="meta">${esc(i.room ? 'ห้อง ' + i.room : 'ไม่ระบุห้อง')}${ended ? ' · สอนจบแล้ว' : ''}</span></div>
      ${
        open
          ? `<span class="actions"><button class="btn btn-sm btn-soft" data-act="cancel" data-id="${i.course.id}" data-date="${i.date}">งด</button><button class="btn btn-sm btn-soft" data-act="move" data-id="${i.course.id}" data-date="${i.date}">ชดเชย</button></span>`
          : ''
      }
    </li>`;
  };
  return `<section class="panel today-panel">
    <div class="today-head"><h2>วันนี้คุณสอน (${items.length} คาบ)</h2>
      ${left.length > 1 ? `<button class="btn btn-sm btn-outline-danger" data-act="cancel-all-today">งดทุกคาบที่เหลือวันนี้ (${left.length})</button>` : ''}</div>
    <ul class="today-list">${items.map(row).join('')}</ul>
  </section>`;
}

// งดทุกคาบที่เหลือของวันนี้ (เช่น ป่วยกะทันหัน) — บอกจำนวนผู้รับรวมก่อน แล้วงดทีละวิชา รายงานผลรวม
async function cancelAllToday(data) {
  const left = remainingToday(weekItems(data, mondayOf(today())));
  if (!left.length) return;
  const students = left.reduce((n, i) => n + (i.course.student_count || 0), 0);
  const list = left.map(i => `• ${i.start}–${i.end} ${i.course.course_name}`).join('\n');
  const reason = await promptDialog('เหตุผล (ส่งถึงนักศึกษาทุกวิชา — ไม่บังคับ)', {
    title: `งด ${left.length} คาบที่เหลือวันนี้?`,
    message: `${list}\n\nระบบจะแจ้งนักศึกษารวมประมาณ ${students} คน และผู้สอนร่วมของแต่ละวิชาทันที`,
    placeholder: 'เช่น ป่วยกะทันหัน',
    confirmText: `งด ${left.length} คาบ`,
    danger: true
  });
  if (reason === null) return;
  let ok = 0;
  let notified = 0;
  const failed = [];
  for (const i of left) {
    try {
      const r = await api('POST', `/courses/${i.course.id}/cancel-once`, {
        cancel_date: i.date,
        ...(reason ? { reason } : {})
      });
      ok++;
      notified += r.notified?.students || 0;
    } catch (err) {
      failed.push(`${i.course.course_name}: ${err.message}`);
    }
  }
  if (ok) toast(`งดแล้ว ${ok} คาบ · แจ้งนักศึกษารวม ${notified} คน`);
  if (failed.length) showError(new Error(`งดไม่สำเร็จ ${failed.length} คาบ — ${failed.join(' · ')}`));
  route();
}

export async function teacherCourses(el) {
  const [courses, changes] = await Promise.all([
    api('GET', `/courses/teacher/${me().id}`),
    api('GET', '/teacher/schedule-changes')
  ]);
  const data = { courses, ...changes };
  const colors = courseColors(courses);
  const done = () => route(); // บันทึกแล้ววาดใหม่ — การ์ด/แผงวันนี้แสดงสิ่งที่เพิ่งเปลี่ยน

  el.innerHTML =
    pageHead(
      'วิชาของฉัน',
      `${courses.length} วิชาที่คุณสอน (รวมวิชาที่สอนร่วม)`,
      // สร้างวิชาใช้นาน ๆ ครั้ง — ไม่ใช่ปุ่มเด่นที่สุดของหน้า (งานประจำคือ งด/ชดเชย/สอบ บนการ์ดและแผงวันนี้)
      '<button class="btn btn-outline-secondary" data-act="create"><i class="bi bi-plus-lg" aria-hidden="true"></i> สร้างวิชา</button>'
    ) +
    (courses.length
      ? todayPanel(data) +
        `<div class="cards">${courses.map(c => courseCard(c, colors.get(c.id), changes)).join('')}</div>`
      : empty('ยังไม่มีวิชา — กด "สร้างวิชา" เพื่อเริ่ม'));

  el.onclick = async e => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const course = courses.find(c => c.id === Number(btn.dataset.id));
    const date = btn.dataset.date || '';
    try {
      const act = btn.dataset.act;
      if (act === 'create') await showCreateCourse(done);
      if (act === 'cancel-all-today') await cancelAllToday(data);
      if (act === 'students') await showStudentsSchedule(course);
      if (act === 'exams') await showExams(course, { manage: true, onChange: done });
      if (act === 'changes') await showCourseChanges(course, done);
      if (act === 'room') await showChangeRoom(course, done);
      if (act === 'teachers') await showCourseTeachers(course, done);
      if (act === 'cancel') await showCancelOnce(course, { date, onDone: done });
      if (act === 'move') await showMoveOnce(course, date ? { original_date: date } : {}, done);
    } catch (err) {
      showError(err);
    }
  };
}

export async function teacherStudents(el) {
  const students = await api('GET', '/teacher/students');

  el.innerHTML =
    pageHead('นักศึกษาของฉัน', `${students.length} คน ที่ลงทะเบียนวิชาที่คุณสอน`) +
    `<div class="toolbar"><label class="field"><span>ค้นหา</span><input id="q" placeholder="ชื่อ, อีเมล หรือวิชา"></label></div>
     <div id="list"></div>`;

  const render = (q = '') => {
    const rows = students.filter(
      s =>
        !q ||
        (s.name + ' ' + s.email + ' ' + s.courses.map(c => c.course_name).join(' '))
          .toLowerCase()
          .includes(q.toLowerCase())
    );
    $('#list', el).innerHTML = table(
      ['ชื่อ', 'อีเมล', 'เรียนกับคุณ', ''],
      rows.map(s => [
        `<strong>${esc(s.name)}</strong>`,
        esc(s.email),
        s.courses.map(c => `<span class="badge">${esc(c.course_name)}</span>`).join(' '),
        `<button class="btn btn-sm btn-soft" data-id="${s.id}">ดูตารางเรียน</button>`
      ])
    );
  };
  render();
  $('#q', el).addEventListener('input', e => render(e.target.value));

  el.onclick = async e => {
    const btn = e.target.closest('[data-id]');
    if (!btn) return;
    try {
      await showStudentTimetable(students.find(s => s.id === Number(btn.dataset.id)));
    } catch (err) {
      showError(err);
    }
  };
}

// ตารางสอนรายสัปดาห์ — ลากคาบปกติไปวาง วัน/เวลาอื่น = เปิดฟอร์มสอนชดเชยที่กรอกค่าให้แล้ว
// กด/Enter ที่คาบ = รายละเอียด + ปุ่มงดเรียน/สอนชดเชย (ทางเลือกของการลาก สำหรับคีย์บอร์ดและจอมือถือ)
// week = วันใดก็ได้ในสัปดาห์ที่จะเปิด (หลังบันทึก วาดใหม่ที่สัปดาห์เดิม / ลิงก์จากการแจ้งเตือน)
export async function teacherTimetable(el, week, { highlight } = {}) {
  const data = await loadTeacherWeekData();
  const redraw = weekStart => teacherTimetable(el, weekStart);
  // ช่วงที่ผู้สอน/นักศึกษาของวิชาไม่ว่าง (ระบายตอนลาก) — จำไว้ต่อวิชาต่อสัปดาห์ วาดหน้าใหม่ = โหลดใหม่
  const busyCache = new Map();
  const busyFor = (item, weekStart) => {
    const key = `${item.course.id}|${weekStart}`;
    if (!busyCache.has(key)) {
      busyCache.set(
        key,
        api('GET', `/courses/${item.course.id}/busy?week=${weekStart}`).catch(() => null)
      );
    }
    return busyCache.get(key);
  };
  el.innerHTML =
    pageHead('ตารางสอน', data.courses.length ? `${data.courses.length} วิชา · ${weekStatusText(data)}` : '') +
    (data.courses.length
      ? `<div class="drag-hint">
          <p class="hint"><i class="bi bi-arrows-move" aria-hidden="true"></i> <span class="wide-only">ลากคาบไปวันหรือเวลาอื่นเพื่อสอนชดเชย หรือกดที่คาบเพื่องด/ชดเชย — ระบบเปิดฟอร์มให้ตรวจก่อนยืนยันเสมอ</span><span class="narrow-only">แตะที่คาบเพื่อดูรายละเอียด งดเรียน หรือสอนชดเชย</span></p>
          <p class="busy-legend wide-only" aria-label="สีระหว่างลากคาบ"><span>ระหว่างลาก:</span><i class="lg teacher"></i>ผู้สอนไม่ว่าง <i class="lg student"></i>นักศึกษาบางคนไม่ว่าง</p>
        </div>`
      : '') +
    '<div id="teacherWeek"></div>';
  renderWeek($('#teacherWeek', el), data, {
    startWeek: week,
    highlight,
    allDays: true, // ลากไปเสาร์–อาทิตย์ได้
    busyFor,
    emptyHtml: empty('ยังไม่มีวิชาที่สอน', '<a class="btn btn-primary btn-sm" href="#courses">ไปที่วิชาของฉัน</a>'),
    // วางลงช่องที่รู้แล้วว่าชน: ยังเปิดฟอร์มได้ (ห้อง/เวลาแก้ในฟอร์มได้) แต่บอกการชนไว้บนฟอร์มเลย ไม่ต้องรอให้ server ปฏิเสธ
    onMove: (item, to, weekStart, clash) => {
      if (to.date < today()) return showError(new Error('วันที่ผ่านไปแล้ว เลือกวันที่ยังไม่ถึง'));
      if (to.date === item.date && to.start === item.start) return; // วางที่เดิม
      showMoveOnce(
        item.course,
        { original_date: item.date, new_date: to.date, start_time: to.start, end_time: to.end, warn: clash },
        () => redraw(weekStart)
      ).catch(showError);
    },
    // คาบปกติที่ยังไม่ถึงวัน: งดได้ / สอนชดเชยได้ · คาบที่งดไว้ (ไม่ใช่ฉุกเฉิน ยังไม่ย้าย): เพิ่มวันสอนชดเชยได้
    itemActions: item => {
      if (!item.course || item.date < today()) return [];
      const endedToday = item.date === today() && toMin(item.end) <= toMin(nowTime());
      if (endedToday && !item.state) return []; // คาบวันนี้สอนจบแล้ว งด/ย้ายไม่ได้
      if (!item.state)
        return [
          { value: 'cancel', label: 'งดเรียนคาบนี้' },
          { value: 'move', label: 'สอนชดเชยคาบนี้', primary: true }
        ];
      if (item.state === 'cancelled' && item.badge === 'งดเรียน' && !item.cancel?.emergency)
        return [{ value: 'convert', label: 'สอนชดเชยคาบนี้', primary: true }];
      return [];
    },
    onItemAction: (item, action, weekStart) => {
      const run =
        action === 'cancel'
          ? showCancelOnce(item.course, { date: item.date, onDone: () => redraw(weekStart) })
          : showMoveOnce(item.course, { original_date: item.date, convert: action === 'convert' }, () =>
              redraw(weekStart)
            );
      run.catch(showError);
    }
  });
}

export const DASH_SERIES = [
  { key: 'cancels', label: 'งดเรียน' },
  { key: 'makeups', label: 'สอนชดเชย' },
  { key: 'emergency_cancels', label: 'ยกเลิกฉุกเฉิน' }
];

// ================= Dashboard อาจารย์ =================
export async function teacherDashboard(el) {
  const draw = async range => {
    const q = range.from && range.to ? `?from=${range.from}&to=${range.to}` : '';
    const d = await api('GET', '/teacher/dashboard' + q);
    saveRange('teacherDashRange', { from: d.from, to: d.to });
    const t = d.totals;
    const byMonth = Object.fromEntries(d.monthly.map(m => [m.month, m]));

    el.innerHTML =
      pageHead('สรุปสถิติ', `วิชาที่คุณสอน (รวมวิชาที่สอนร่วม) · ${fmtDate(d.from)} – ${fmtDate(d.to)}`) +
      rangeForm(d.from, d.to) +
      statTiles([
        { label: 'คาบตามตาราง', value: t.sessions, icon: 'calendar3', sub: `${d.courses.length} วิชา` },
        {
          label: 'งดเรียน',
          value: t.cancels,
          icon: 'x-circle',
          sub: `${pct(t.cancels, t.sessions)} ของคาบทั้งหมด (ไม่มีชดเชย)`
        },
        { label: 'สอนชดเชย', value: t.makeups, icon: 'arrow-repeat', sub: 'งดแล้วไปสอนวันอื่นแทน' },
        {
          label: 'ยกเลิกฉุกเฉิน',
          value: t.emergency_cancels,
          icon: 'exclamation-triangle',
          sub: 'โดยผู้ดูแลระบบ',
          tone: t.emergency_cancels ? 'danger' : ''
        },
        { label: 'สอบนอกเวลา', value: t.exams, icon: 'pencil-square' }
      ]) +
      (d.courses.length
        ? groupedBarChart({
            title: 'งดเรียน / ชดเชย รายเดือน',
            sub: 'นับตามวันที่ของคาบที่ถูกงดหรือย้าย',
            series: DASH_SERIES,
            rows: monthsBetween(d.from, d.to).map(m => ({
              label: fmtMonth(m),
              longLabel: fmtMonthLong(m),
              values: {
                cancels: byMonth[m]?.cancels || 0,
                makeups: byMonth[m]?.makeups || 0,
                emergency_cancels: byMonth[m]?.emergency_cancels || 0
              }
            }))
          })
        : '') +
      `<h3 class="section-title">แยกตามวิชา</h3>` +
      table(
        [
          'วิชา',
          'วัน-เวลา',
          ...['นักศึกษา', 'คาบ', 'งด', 'ชดเชย', 'ฉุกเฉิน', 'สอบ', 'อัตรางด'].map(h => `<span class="num">${h}</span>`)
        ],
        d.courses.map(c => [
          `<strong>${esc(c.course_name)}</strong>${c.is_owner ? '' : ' <span class="badge muted">สอนร่วม</span>'}`,
          `<span class="nowrap">${courseTime(c)}</span>`,
          ...[c.students, c.sessions, c.cancels, c.makeups, c.emergency_cancels, c.exams].map(
            v => `<span class="num">${fmtNum(v)}</span>`
          ),
          `<span class="num">${pct(c.cancels + c.emergency_cancels, c.sessions)}</span>`
        ])
      ) +
      '<p class="hint mt-2">อัตรางด = (งด + ยกเลิกฉุกเฉิน) ÷ คาบตามตาราง · รายการที่กด "ยกเลิกการงด" แล้วจะไม่ถูกนับ</p>';

    bindRangeForm(el, draw);
    bindCharts(el);
  };
  await draw(loadRange('teacherDashRange'));
}
