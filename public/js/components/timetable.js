// ตารางเรียนรายสัปดาห์ (วันเป็นแถว เวลาเป็นคอลัมน์) พร้อมงด/ชดเชย/สอบ
import { api } from '../core/api.js';
import { DAYS } from '../core/constants.js';
import { $, esc } from '../core/dom.js';
import {
  dayTh,
  toMin,
  today,
  colorOf,
  courseColors,
  addDays,
  mondayOf,
  dayOfDate,
  fmtShort,
  fmtDate,
  relDay,
  nowTime,
  minutesToTime
} from '../core/format.js';
import { me } from '../core/session.js';
import { empty, choiceDialog } from '../core/ui.js';

// สีของคาบ: ใช้สีตามลำดับวิชา (weekItems ใส่ color ให้) ไม่มีค่อยคำนวณจากชื่อ
const colorClass = i => `c${i.color ?? colorOf(i.title)}`;

// ป้ายสถานะ: ไอคอน + ข้อความ — งด/ชดเชย/สอบ ต้องแยกออกได้แม้ไม่เห็นสี
const STATE_ICON = { cancelled: 'x-circle', makeup: 'arrow-repeat', exam: 'pencil-square' };
const badgeHtml = i =>
  i.badge
    ? `<em class="tt-badge">${STATE_ICON[i.state] ? `<i class="bi bi-${STATE_ICON[i.state]}" aria-hidden="true"></i>` : ''}${esc(i.badge)}</em>`
    : '';

// ข้อความที่โปรแกรมอ่านหน้าจออ่านเมื่อโฟกัสคาบ
const itemLabel = i =>
  `${i.title} วัน${dayTh(i.day)} ${i.start}–${i.end}${i.badge ? ' · ' + i.badge : ''}${i.sub ? ' · ' + i.sub : ''}`;

// ตารางเรียนรายสัปดาห์ — วันเรียงลงมาทางซ้าย (แถว) เวลาเรียงตามแนวนอนด้านบน (คอลัมน์)
// items: [{ day, start, end, title, sub, state?: 'cancelled'|'makeup'|'exam', badge?, note?, drag?, color? }]
// weekStart (วันจันทร์ YYYY-MM-DD) = แสดงวันที่ใต้ชื่อวัน และไฮไลต์วันนี้
// allDays = แสดงเสาร์–อาทิตย์เสมอ (ปกติแสดงเฉพาะเมื่อมีคาบ) · drag: true = ลากคาบนี้ได้ (ดู enableDrag)
// emptyHtml = แสดงแทนเมื่อไม่มีคาบเลย (เช่น ปุ่มไปลงทะเบียนวิชา)
// highlight = วันที่ (YYYY-MM-DD) ที่คาบของวันนั้นกระพริบให้เห็น (มาจากลิงก์ในการแจ้งเตือน)
// ghost = { date | day, start, end } ช่วงเวลาที่กำลังจะจัด วาดเป็นกรอบเส้นประ (ดูว่าทับคาบไหนของนักศึกษา)
// ทุกคาบกด/โฟกัสได้ (data-i ในตาราง, data-k ในมุมมองรายการ) -> renderWeek เปิดรายละเอียด
export function timetable(
  items,
  { weekStart = null, allDays = false, emptyHtml = '', highlight = null, ghost = null } = {}
) {
  if (!items.length && !ghost) return emptyHtml || empty('ยังไม่มีคาบเรียน');
  const spans = [...items, ...(ghost ? [ghost] : [])];
  let lo = Math.min(8 * 60, ...spans.map(i => toMin(i.start)));
  let hi = Math.max(17 * 60, ...spans.map(i => toMin(i.end)));
  lo = Math.floor(lo / 60) * 60;
  hi = Math.ceil(hi / 60) * 60;
  const span = hi - lo;
  const hours = [];
  for (let h = lo; h < hi; h += 60) hours.push(h);

  const ghostDay = ghost && (ghost.day || (ghost.date && dayOfDate(ghost.date)));
  const hasWeekend = [...items.map(i => i.day), ghostDay || ''].some(d =>
    ['saturday', 'sunday'].includes(d.toLowerCase())
  );
  const flash = i => (highlight && i.date === highlight ? ' data-flash' : '');
  const days = allDays || hasWeekend ? DAYS : DAYS.slice(0, 5);
  // idx = ตำแหน่งใน items (ตอนลาก/กดดูรายละเอียดใช้หาคาบนั้น)
  const indexed = items.map((i, idx) => ({ ...i, idx }));
  const dateOf = d => (weekStart ? addDays(weekStart, DAYS.indexOf(d)) : null);

  // คาบที่เวลาทับกันในวันเดียวกัน (เช่น สอบทับคาบเรียน) แยกเป็นชั้นซ้อนลงมา ไม่บังกัน
  const layout = dayItems => {
    const laneEnds = [];
    const placed = [...dayItems]
      .sort((a, b) => toMin(a.start) - toMin(b.start))
      .map(i => {
        let lane = laneEnds.findIndex(end => end <= toMin(i.start));
        if (lane === -1) {
          lane = laneEnds.length;
          laneEnds.push(0);
        }
        laneEnds[lane] = toMin(i.end);
        return { ...i, lane };
      });
    return { placed, lanes: Math.max(1, laneEnds.length) };
  };

  const row = d => {
    const date = dateOf(d);
    const isToday = date === today();
    const { placed, lanes } = layout(indexed.filter(i => i.day.toLowerCase() === d.toLowerCase()));
    const cells = placed
      .map(
        i => `
      <div class="tt-item ${colorClass(i)} ${i.state || ''}${i.drag ? ' tt-drag' : ''}" data-i="${i.idx}" tabindex="0" role="button" aria-label="${esc(itemLabel(i))}"${flash(i)}
           style="left:${((toMin(i.start) - lo) / span) * 100}%;width:calc(${((toMin(i.end) - toMin(i.start)) / span) * 100}% - 4px);top:calc(${i.lane} * var(--lane) + 6px)"
           title="${esc(i.title)} ${i.start}-${i.end}${i.note ? '\n' + esc(i.note) : ''}">
        ${badgeHtml(i)}
        <b>${esc(i.title)}</b><span>${i.start}–${i.end}</span>${i.sub ? `<span>${esc(i.sub)}</span>` : ''}
      </div>`
      )
      .join('');
    const ghostHere =
      ghost && (ghost.date ? ghost.date === date : ghostDay && ghostDay.toLowerCase() === d.toLowerCase())
        ? `<div class="tt-ghost" style="left:${((toMin(ghost.start) - lo) / span) * 100}%;width:calc(${((toMin(ghost.end) - toMin(ghost.start)) / span) * 100}% - 4px)"><span>ช่วงที่ต้องการ ${ghost.start}–${ghost.end}</span></div>`
        : '';
    return `
      <div class="tt-day${isToday ? ' today' : ''}">${dayTh(d)}${date ? `<small>${fmtShort(date)}${isToday ? ' · วันนี้' : ''}</small>` : ''}</div>
      <div class="tt-track${isToday ? ' today' : ''}" data-day="${d}"${date ? ` data-date="${date}"` : ''} style="--lanes:${lanes}">${ghostHere}${cells}</div>`;
  };

  return (
    `<div class="tt-wrap"><div class="tt" data-lo="${lo}" data-span="${span}" style="--hours:${hours.length}">
    <div class="tt-corner">วัน / เวลา</div>
    <div class="tt-scale" aria-hidden="true">${hours.map(h => `<div>${String(h / 60).padStart(2, '0')}:00</div>`).join('')}</div>
    ${days.map(row).join('')}
  </div></div>` + agenda(indexed, days, dateOf, flash)
  );
}

// มุมมองรายการสำหรับจอมือถือ (≤ 576px แสดงแทนตาราง — ตารางแนวนอนเห็นได้แค่ ~3 ชั่วโมงต่อหน้าจอ)
// วันที่ไม่มีคาบไม่แสดง ยกเว้นวันนี้ · มุมมองนี้ลากไม่ได้ (แตะคาบ -> รายละเอียด/สอนชดเชย)
// สัปดาห์นี้: วันที่ผ่านไปแล้วพับไว้ท้ายรายการ วันนี้จึงอยู่บนสุดโดยไม่ต้องเลื่อนหา
function agenda(items, days, dateOf, flash = () => '') {
  const card =
    i => `<li class="tta-item ${colorClass(i)} ${i.state || ''}" data-k="${i.idx}" tabindex="0" role="button" aria-label="${esc(itemLabel(i))}"${flash(i)}>
      <time>${i.start}<br>${i.end}</time>
      <div>${badgeHtml(i)}<b>${esc(i.title)}</b>${i.sub ? `<span>${esc(i.sub)}</span>` : ''}${i.note ? `<span>${esc(i.note)}</span>` : ''}</div>
    </li>`;
  const t = today();
  const upcoming = [];
  const past = [];
  for (const d of days) {
    const date = dateOf(d);
    const isToday = date === t;
    const dayItems = items
      .filter(i => i.day.toLowerCase() === d.toLowerCase())
      .sort((a, b) => toMin(a.start) - toMin(b.start));
    if (!dayItems.length && !isToday) continue;
    const html = `<section class="tta-day${isToday ? ' today' : ''}">
        <h3>${dayTh(d)}${date ? ` <small>${fmtShort(date)}${isToday ? ' · วันนี้' : ''}</small>` : ''}</h3>
        <ul>${dayItems.length ? dayItems.map(card).join('') : '<li class="tta-none">ไม่มีคาบ</li>'}</ul>
      </section>`;
    (date && date < t && mondayOf(t) === dateOf(DAYS[0]) ? past : upcoming).push(html);
  }
  const pastHtml = past.length
    ? `<details class="tta-past"><summary>วันที่ผ่านมาแล้วในสัปดาห์นี้ (${past.length} วัน)</summary>${past.join('')}</details>`
    : '';
  return `<div class="tt-agenda">${upcoming.join('') + pastHtml || empty('ไม่มีคาบในสัปดาห์นี้')}</div>`;
}

// ---------- ตารางรายสัปดาห์แบบมีวันที่ (รวมการงด / ชดเชย / สอบ) ----------
export async function loadStudentWeekData(studentId) {
  const [courses, exams, makeups, cancels] = await Promise.all([
    api('GET', `/schedule/student/${studentId}`),
    api('GET', `/exams/student/${studentId}`),
    api('GET', `/makeup-classes/student/${studentId}`),
    api('GET', `/cancelled-classes/student/${studentId}`)
  ]);
  return { courses, exams, makeups, cancels };
}

// วันงดเรียนที่เกิดจากการย้ายไปสอนชดเชย จะมี makeup_classes ที่ original_date ตรงกัน
export const makeupFor = (data, courseId, date) =>
  data.makeups.find(m => m.course_id === courseId && m.original_date === date);

// ตารางสอนของอาจารย์ที่ล็อกอิน (โครงสร้างข้อมูลเดียวกับ loadStudentWeekData)
export async function loadTeacherWeekData() {
  const [courses, changes] = await Promise.all([
    api('GET', `/courses/teacher/${me().id}`),
    api('GET', '/teacher/schedule-changes')
  ]);
  return { courses, ...changes };
}

// data = { courses, exams, makeups, cancels } ใช้ได้ทั้งตารางนักศึกษาและตารางสอนอาจารย์
// dragCourses = คาบปกติที่ยังไม่ถึงวันและไม่ถูกงด ลากไปสอนชดเชยได้ (ตารางสอนของอาจารย์)
// ทุกคาบมี date (วันที่จริงในสัปดาห์นั้น) และ color (สีของวิชา ไม่ซ้ำกันใน 6 วิชาแรก)
export function weekItems(data, weekStart, { mark = () => false, dragCourses = false } = {}) {
  const end = addDays(weekStart, 6);
  const inWeek = d => d >= weekStart && d <= end;
  const prefix = c => (mark(c) ? '★ ' : '');
  const colors = courseColors(data.courses);
  const items = [];

  for (const c of data.courses) {
    const date = addDays(
      weekStart,
      DAYS.findIndex(d => d.toLowerCase() === c.day_of_week.toLowerCase())
    );
    const cancel = data.cancels.find(x => x.course_id === c.id && x.cancel_date === date);
    const moved = cancel && makeupFor(data, c.id, date);
    items.push({
      day: c.day_of_week,
      start: c.start_time,
      end: c.end_time,
      title: prefix(c) + c.course_name,
      sub: [c.room, c.teacher_name].filter(Boolean).join(' · '),
      room: c.room || '',
      teacher: c.teacher_name || '',
      course: c,
      date,
      color: colors.get(c.id),
      // ลากได้: คาบที่ยังไม่ถึง (วันนี้ = ยังสอนไม่จบ)
      drag: dragCourses && !cancel && (date > today() || (date === today() && toMin(c.end_time) > toMin(nowTime()))),
      ...(cancel
        ? {
            state: 'cancelled',
            badge: moved ? `ย้ายไป ${fmtShort(moved.new_date)}` : 'งดเรียน',
            note: cancel.reason || '',
            cancel
          }
        : {})
    });
  }
  for (const m of data.makeups.filter(m => inWeek(m.new_date))) {
    items.push({
      day: dayOfDate(m.new_date),
      start: m.start_time,
      end: m.end_time,
      title: prefix(data.courses.find(c => c.id === m.course_id) || {}) + m.course_name,
      sub: [m.room, `แทนวันที่ ${fmtShort(m.original_date)}`].filter(Boolean).join(' · '),
      room: m.room || '',
      replaces: m.original_date,
      date: m.new_date,
      color: colors.get(m.course_id),
      state: 'makeup',
      badge: 'สอนชดเชย',
      note: m.reason || ''
    });
  }
  for (const e of data.exams.filter(e => inWeek(e.exam_date))) {
    items.push({
      day: dayOfDate(e.exam_date),
      start: e.start_time,
      end: e.end_time,
      title: prefix(data.courses.find(c => c.id === e.course_id) || {}) + e.course_name,
      sub: e.room || '',
      room: e.room || '',
      date: e.exam_date,
      color: colors.get(e.course_id),
      state: 'exam',
      badge: 'สอบ',
      note: e.note || ''
    });
  }
  return items;
}

// สรุปการเปลี่ยนแปลงของสัปดาห์เป็นตัวเลข { cancels, makeups, exams } — ใช้เป็นคำบรรยายใต้หัวข้อหน้า
export function weekCounts(data, weekStart) {
  const end = addDays(weekStart, 6);
  const inWeek = d => d >= weekStart && d <= end;
  return {
    cancels: data.cancels.filter(x => inWeek(x.cancel_date) && !makeupFor(data, x.course_id, x.cancel_date)).length,
    makeups: data.makeups.filter(m => inWeek(m.new_date)).length,
    exams: data.exams.filter(e => inWeek(e.exam_date)).length
  };
}

// "สัปดาห์นี้: งด 1 · ชดเชย 1 · สอบ 1" หรือ "สัปดาห์นี้เรียนตามตารางปกติ"
export function weekStatusText(data) {
  const n = weekCounts(data, mondayOf(today()));
  const parts = [
    n.cancels && `งดเรียน ${n.cancels}`,
    n.makeups && `สอนชดเชย ${n.makeups}`,
    n.exams && `สอบ ${n.exams}`
  ].filter(Boolean);
  return parts.length ? `สัปดาห์นี้: ${parts.join(' · ')}` : 'สัปดาห์นี้เรียนตามตารางปกติ';
}

// คาบถัดไป (ยังไม่จบ ไม่ถูกงด) ภายในสัปดาห์นี้หรือสัปดาห์หน้า — ไม่มีคืน null
export function nextItem(data) {
  const t = today();
  const time = nowTime();
  const thisWeek = mondayOf(t);
  return (
    [...weekItems(data, thisWeek), ...weekItems(data, addDays(thisWeek, 7))]
      .filter(i => i.state !== 'cancelled' && (i.date > t || (i.date === t && toMin(i.end) > toMin(time))))
      .sort((a, b) => a.date.localeCompare(b.date) || toMin(a.start) - toMin(b.start))[0] || null
  );
}

// รายการสิ่งที่เปลี่ยนในสัปดาห์ (ใต้ตาราง)
// hideEmpty = สัปดาห์ที่ไม่มีอะไรเปลี่ยน ไม่ต้องแสดงกล่อง (หัวข้อหน้าบอก "เรียนตามตารางปกติ" อยู่แล้ว)
// แถวของวันนี้ติดป้าย "วันนี้" — กล่องนี้แทนแถบแจ้งเตือนวันนี้เดิม (เดิมบอกเรื่องเดียวกันซ้ำ 2 ที่)
export function weekChanges(data, weekStart, { hideEmpty = false } = {}) {
  const end = addDays(weekStart, 6);
  const inWeek = d => d >= weekStart && d <= end;
  const rows = [
    ...data.cancels
      .filter(x => inWeek(x.cancel_date) && !makeupFor(data, x.course_id, x.cancel_date))
      .map(x => ({
        date: x.cancel_date,
        html: `<span class="badge danger">งดเรียน</span> <strong>${esc(x.course_name)}</strong> ${x.start_time}–${x.end_time}${x.reason ? ` — ${esc(x.reason)}` : ''}`
      })),
    ...data.makeups
      .filter(m => inWeek(m.original_date) || inWeek(m.new_date))
      .map(m => ({
        date: inWeek(m.original_date) ? m.original_date : m.new_date,
        html: `<span class="badge">ชดเชย</span> <strong>${esc(m.course_name)}</strong> งด ${fmtShort(m.original_date)} → สอน ${fmtShort(m.new_date)} ${m.start_time}–${m.end_time}${m.room ? ` ห้อง ${esc(m.room)}` : ''}${m.reason ? ` — ${esc(m.reason)}` : ''}`
      })),
    ...data.exams
      .filter(e => inWeek(e.exam_date))
      .map(e => ({
        date: e.exam_date,
        html: `<span class="badge warn">สอบ</span> <strong>${esc(e.course_name)}</strong> ${e.start_time}–${e.end_time}${e.room ? ` ห้อง ${esc(e.room)}` : ''}${e.note ? ` — ${esc(e.note)}` : ''}`
      }))
  ].sort((a, b) => a.date.localeCompare(b.date));

  if (!rows.length && (hideEmpty || !data.courses.length)) return '';
  const heading =
    weekStart === mondayOf(today())
      ? 'การเปลี่ยนแปลงในสัปดาห์นี้'
      : `การเปลี่ยนแปลงในสัปดาห์ ${fmtShort(weekStart)} – ${fmtShort(end)}`;
  return (
    `<div class="panel week-changes"><h2>${heading}</h2>` +
    (rows.length
      ? `<ul class="changes">${rows.map(r => `<li${r.date === today() ? ' class="is-today"' : ''}><time>${r.date === today() ? '<b>วันนี้</b> ' : ''}${dayTh(dayOfDate(r.date))} ${fmtShort(r.date)}</time>${r.html}</li>`).join('')}</ul>`
      : '<p class="meta">ไม่มีการเปลี่ยนแปลง เรียนตามตารางปกติ</p>') +
    '</div>'
  );
}

// ---------- รายละเอียดคาบ (กด/Enter ที่คาบ) ----------
const STATE_BADGE = { cancelled: 'danger', makeup: '', exam: 'warn' };

export function itemDetailHtml(i) {
  const row = (label, value) => (value ? `<dt>${label}</dt><dd>${value}</dd>` : '');
  return `<div class="tt-detail">
    ${i.badge ? `<span class="badge ${STATE_BADGE[i.state] ?? ''}">${esc(i.badge)}</span>` : ''}
    <dl>
      ${row('วันที่', i.date ? `${relDay(i.date)} · ${fmtDate(i.date)}` : `ทุกวัน${dayTh(i.day)}`)}
      ${row('เวลา', `${i.start}–${i.end} น.`)}
      ${row('ห้อง', esc(i.room || 'ไม่ระบุ'))}
      ${row('ผู้สอน', esc(i.teacher))}
      ${row('แทนคาบวันที่', i.replaces ? fmtDate(i.replaces) : '')}
      ${row(i.state === 'cancelled' ? 'เหตุผล' : 'หมายเหตุ', esc(i.note))}
    </dl>
  </div>`;
}

// ---------- ลากคาบไปวางวัน/เวลาใหม่ ----------
// ใช้ pointer events จึงลากได้ทั้งเมาส์และนิ้ว · ปัดเวลาทีละ 15 นาที ความยาวคาบเท่าเดิม
// ช่วงเวลาที่วางได้ 06:00–22:00 (ตรงกับตัวเลือกเวลาในฟอร์ม) · ปล่อยแล้วเรียก onDrop(item, { date, start, end })
const SNAP = 15;
const DAY_FIRST = 6 * 60;
const DAY_LAST = 22 * 60;

export function dropTime(clientX, grabOffset, trackRect, lo, span, duration) {
  const raw = lo + ((clientX - grabOffset - trackRect.left) / trackRect.width) * span;
  const start = Math.min(Math.max(Math.round(raw / SNAP) * SNAP, DAY_FIRST), DAY_LAST - duration);
  return { start: minutesToTime(start), end: minutesToTime(start + duration) };
}

// ช่วงที่ไม่ว่างที่ทับเวลาที่จะวาง -> ข้อความสั้น ๆ บนป้ายตอนลาก ('' = ว่าง)
// busy: [{ date, start, end, who: 'teacher'|'student', course_name, count }] จาก GET /courses/:id/busy
export function busyClash(busy, target) {
  const hits = (busy || []).filter(
    b => b.date === target.date && toMin(b.start) < toMin(target.end) && toMin(b.end) > toMin(target.start)
  );
  if (!hits.length) return '';
  const teacher = hits.find(h => h.who === 'teacher');
  if (teacher) return `ผู้สอนไม่ว่าง (${teacher.course_name})`;
  const top = hits.reduce((a, b) => (b.count > a.count ? b : a));
  return `ชนกับนักศึกษา ${top.count} คน (${top.course_name}${hits.length > 1 ? ` และอีก ${hits.length - 1} วิชา` : ''})`;
}

// ระบายช่องที่ไม่ว่างในแต่ละวัน (เฉพาะระหว่างลาก) — ผู้สอนไม่ว่าง = เข้ม · นักศึกษาไม่ว่าง = จาง
function paintBusy(container, busy, lo, span) {
  for (const b of busy) {
    const track = container.querySelector(`.tt-track[data-date="${b.date}"]`);
    const s = Math.max(toMin(b.start), lo);
    const e = Math.min(toMin(b.end), lo + span);
    if (!track || e <= s) continue;
    const el = document.createElement('div');
    el.className = `tt-busy ${b.who}`;
    el.style.left = `${((s - lo) / span) * 100}%`;
    el.style.width = `${((e - s) / span) * 100}%`;
    track.prepend(el); // อยู่ใต้คาบเรียน (คาบที่มาทีหลังใน DOM ทับด้านบน)
  }
}

// busyFor(item) -> Promise<busy[] | null> (ไม่ส่ง = ไม่ระบายช่อง)
function enableDrag(container, items, onDrop, busyFor) {
  const tt = container.querySelector('.tt');
  if (!tt) return;
  const lo = Number(tt.dataset.lo);
  const span = Number(tt.dataset.span);

  container.querySelectorAll('.tt-item.tt-drag').forEach(el => {
    el.addEventListener('pointerdown', down => {
      if (down.button !== 0) return;
      const item = items[Number(el.dataset.i)];
      const duration = toMin(item.end) - toMin(item.start);
      const grabOffset = down.clientX - el.getBoundingClientRect().left;
      let dragging = false;
      let target = null;
      const tip = document.createElement('div');
      tip.className = 'tt-drop-tip';
      // โหลดช่วงที่ไม่ว่างตั้งแต่กดลง (ก่อนเริ่มลากจริง) ส่วนใหญ่จึงมาทันตอนเริ่มลาก
      // busy: undefined = กำลังโหลด · null = โหลดไม่ได้ · [] = ข้อมูลจริง
      let busy = busyFor ? undefined : null;
      let lastPoint = null;
      const busyLoad = busyFor ? Promise.resolve(busyFor(item)).catch(() => null) : null;
      down.preventDefault(); // ไม่ให้เบราว์เซอร์เลือกข้อความ/ลากแบบของมันเองแทน
      el.focus({ preventScroll: true }); // preventDefault ทำให้ไม่ได้โฟกัสเอง

      const clearDrop = keep =>
        container.querySelectorAll('.tt-track.drop').forEach(t => t !== keep && t.classList.remove('drop'));

      // ฟังที่ window: ลากเร็วจนเมาส์หลุดจากคาบก็ยังตามได้ (เฉพาะ pointer ตัวเดียวกับที่กดลง)
      const move = ev => {
        if (ev.pointerId !== down.pointerId) return;
        const dx = ev.clientX - down.clientX;
        const dy = ev.clientY - down.clientY;
        if (!dragging) {
          if (Math.hypot(dx, dy) < 6) return; // ขยับนิดเดียว = ไม่ใช่การลาก (เป็นการกดดูรายละเอียด)
          dragging = true;
          el.classList.add('dragging');
          document.body.append(tip);
          busyLoad?.then(b => {
            busy = b ?? null;
            if (!dragging) return;
            if (b) paintBusy(container, b, lo, span);
            if (lastPoint) updateTip(lastPoint); // ข้อมูลมาตอนเมาส์ยังไม่ขยับ -> อัปเดตป้ายเลย
          });
        }
        el.style.transform = `translate(${dx}px, ${dy}px)`;
        lastPoint = ev;
        updateTip(ev);
      };

      const updateTip = ev => {
        const track = document
          .elementsFromPoint(ev.clientX, ev.clientY)
          .find(n => n.classList?.contains('tt-track') && n.dataset.date);
        clearDrop(track);
        if (track) {
          track.classList.add('drop');
          const t = dropTime(ev.clientX, grabOffset, track.getBoundingClientRect(), lo, span, duration);
          target = { date: track.dataset.date, ...t };
          const problem = target.date < today() ? 'วันนี้ผ่านไปแล้ว' : busy ? busyClash(busy, target) : '';
          const note = problem
            ? problem
            : busy === undefined
              ? 'กำลังตรวจตาราง…'
              : busy === null && busyFor
                ? 'ตรวจช่องว่างไม่ได้ — ระบบจะตรวจตอนยืนยัน'
                : '';
          target.clash = problem;
          tip.textContent = `${dayTh(dayOfDate(target.date))} ${fmtShort(target.date)} · ${t.start}–${t.end}${note ? ' · ' + note : ''}`;
          tip.classList.toggle('bad', !!problem);
        } else {
          target = null;
          tip.textContent = 'วางในแถวของวันที่ต้องการ';
          tip.classList.add('bad');
        }
        // ไม่ให้ป้ายล้นขอบจอ (ลากใกล้ขอบขวา/ล่าง ป้ายย้ายไปอีกฝั่งของเมาส์)
        const w = tip.offsetWidth;
        const h = tip.offsetHeight;
        tip.style.left = `${ev.clientX + 14 + w > window.innerWidth - 8 ? ev.clientX - 14 - w : ev.clientX + 14}px`;
        tip.style.top = `${ev.clientY + 14 + h > window.innerHeight - 8 ? ev.clientY - 14 - h : ev.clientY + 14}px`;
      };

      const finish = (ev, drop) => {
        if (ev.pointerId !== down.pointerId) return;
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onCancel);
        el.classList.remove('dragging');
        el.style.transform = '';
        tip.remove();
        clearDrop(null);
        container.querySelectorAll('.tt-busy').forEach(n => n.remove());
        // ลากจริง = ไม่ต้องเปิดรายละเอียดจาก click ที่ตามมาหลังปล่อย
        if (dragging) {
          el.dataset.dragged = '1';
          setTimeout(() => delete el.dataset.dragged, 0);
        }
        const dropped = drop && dragging && target;
        dragging = false;
        if (dropped) onDrop(item, target);
      };
      const onUp = ev => finish(ev, true);
      const onCancel = ev => finish(ev, false);
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onCancel);
    });
  });
}

// วาดตารางรายสัปดาห์พร้อมปุ่มเลื่อนสัปดาห์ ลงใน container
// opts: mark (★), startWeek (วันจันทร์ที่จะเปิด), allDays (แสดงเสาร์–อาทิตย์เสมอ), emptyHtml
//       onMove(item, { date, start, end }, weekStart) = เปิดให้ลากคาบปกติไปวันอื่นได้
//       busyFor(item, weekStart) -> Promise<busy[]> ระบายช่องที่ผู้สอน/นักศึกษาไม่ว่างระหว่างลาก (ป้ายบอกว่าชนกับอะไร)
//       itemActions(item) -> [{ value, label, primary }] ปุ่มในหน้ารายละเอียดคาบ · onItemAction(item, value, weekStart)
//       highlight (วันที่ — คาบของวันนั้นกระพริบ + เลื่อนให้เห็น ครั้งแรกที่วาด) · ghost (ช่วงที่กำลังจะจัด)
//       (ทางเลือกของการลาก: ใช้คีย์บอร์ด/จอมือถือก็สอนชดเชยจากตารางได้)
export function renderWeek(container, data, opts = {}) {
  let weekStart = opts.startWeek ? mondayOf(opts.startWeek) : mondayOf(today());
  let items = [];
  container.classList.add('week-view');
  // ประกาศให้โปรแกรมอ่านหน้าจอเมื่อเลื่อนสัปดาห์ — อยู่นอก container (วาดใหม่ทั้งก้อนแล้ว live region เดิมหาย ไม่ถูกประกาศ)
  let live = container.previousElementSibling?.classList.contains('week-live')
    ? container.previousElementSibling
    : null;
  if (!live) {
    live = document.createElement('p');
    live.className = 'visually-hidden week-live';
    live.setAttribute('aria-live', 'polite');
    container.before(live);
  }
  const draw = () => {
    const end = addDays(weekStart, 6);
    const isThisWeek = weekStart === mondayOf(today());
    items = weekItems(data, weekStart, { ...opts, dragCourses: !!opts.onMove });
    container.innerHTML =
      `
      <div class="week-nav">
        <button class="btn btn-sm btn-outline-secondary" data-week="-7"><i class="bi bi-chevron-left" aria-hidden="true"></i> สัปดาห์ก่อน</button>
        <strong class="week-label" tabindex="-1">${fmtShort(weekStart)} – ${new Date(end + 'T00:00:00').toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' })}${isThisWeek ? ' <span class="badge">สัปดาห์นี้</span>' : ''}</strong>
        <span class="actions">
          ${isThisWeek ? '' : '<button class="btn btn-sm btn-outline-secondary" data-week="0">กลับสัปดาห์นี้</button>'}
          <button class="btn btn-sm btn-outline-secondary" data-week="7">สัปดาห์ถัดไป <i class="bi bi-chevron-right" aria-hidden="true"></i></button>
        </span>
      </div>` +
      weekChanges(data, weekStart, { hideEmpty: true }) +
      timetable(items, {
        weekStart,
        allDays: opts.allDays,
        emptyHtml: opts.emptyHtml,
        highlight: opts.highlight,
        ghost: opts.ghost
      });
    if (opts.onMove)
      enableDrag(
        container,
        items,
        (item, target) => opts.onMove(item, target, weekStart, target.clash || ''),
        opts.busyFor && (item => opts.busyFor(item, weekStart))
      );
  };

  const showItem = async item => {
    const actions = opts.itemActions?.(item) || [];
    const choice = await choiceDialog(item.title, itemDetailHtml(item), actions);
    if (choice) opts.onItemAction?.(item, choice, weekStart);
  };

  container.onclick = e => {
    const b = e.target.closest('[data-week]');
    if (b) {
      const n = Number(b.dataset.week);
      weekStart = n === 0 ? mondayOf(today()) : addDays(weekStart, n);
      draw();
      live.textContent = `สัปดาห์ ${fmtDate(weekStart)} ถึง ${fmtDate(addDays(weekStart, 6))}`;
      // วาดใหม่ทั้งแถบ = ปุ่มเดิมหายไป -> คืนโฟกัสให้ปุ่มเดียวกัน (ถ้ายังมี) ไม่งั้นที่ชื่อสัปดาห์
      ($(`[data-week="${n}"]`, container) || $('.week-label', container))?.focus();
      return;
    }
    const el = e.target.closest('[data-i], [data-k]');
    if (!el || el.dataset.dragged) return;
    const item = items[Number(el.dataset.i ?? el.dataset.k)];
    if (item) showItem(item);
  };
  container.onkeydown = e => {
    if (!['Enter', ' '].includes(e.key)) return;
    const el = e.target.closest('[data-i], [data-k]');
    if (!el) return;
    e.preventDefault();
    el.click();
  };
  draw();
  // มาจากลิงก์ในการแจ้งเตือน: เลื่อนให้เห็นคาบที่เปลี่ยน (ตัวที่มองเห็นอยู่ — ตารางบนจอใหญ่ / รายการบนมือถือ)
  if (opts.highlight) {
    const flashed = [...container.querySelectorAll('[data-flash]')];
    flashed.forEach(n => n.closest('details')?.setAttribute('open', '')); // อยู่ในวันที่ผ่านแล้ว (พับไว้) ก็กางออก
    flashed.find(n => n.offsetParent !== null)?.scrollIntoView({ block: 'center' });
  }
}
