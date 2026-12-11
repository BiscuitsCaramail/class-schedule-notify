// แถบเวลาของวันเดียว: ช่วงที่ผู้สอน/นักศึกษาของวิชาไม่ว่าง + ช่วงที่เลือกอยู่ + ปุ่ม "ช่วงที่ทุกคนว่าง" ที่ใกล้ที่สุด
// ใช้ในฟอร์มสอนชดเชย/เพิ่มสอบ (กดช่วงว่าง = กรอกเวลาเริ่ม-จบให้ — ไม่ต้องเดาแล้วรอให้ server ปฏิเสธ)
// และหน้าต่างตารางนักศึกษาที่ชน (ภาพรวมทุกคน) · ข้อมูลจาก GET /courses/:id/busy (อาจารย์ของวิชาเท่านั้น)
// ห้องไม่รวมในแถบนี้ — ตัวเลือกห้อง (room-picker.js) แสดงเฉพาะห้องว่างแยกต่างหาก
import { api } from '../core/api.js';
import { $, esc } from '../core/dom.js';
import { toMin, minutesToTime, fmtDate } from '../core/format.js';
import { me } from '../core/session.js';
import { busyClash } from './timetable.js';

const FROM = 7 * 60; // แถบแสดง 07:00–21:00
const TO = 21 * 60;
const STEP = 30; // ช่วงว่างที่เสนอ เริ่มทุก 30 นาที

// ช่วงที่ไม่ว่างของวันที่ระบุ (endpoint ให้ 7 วันนับจาก week — กรองเหลือวันเดียว)
export const loadDayBusy = (courseId, date) =>
  api('GET', `/courses/${courseId}/busy?week=${date}`).then(rows => rows.filter(r => r.date === date));

// ช่วงว่างยาว duration นาที ใกล้เวลาที่ต้องการ (prefer) ที่สุด ไม่ทับกันเอง สูงสุด n ช่วง เรียงตามเวลา
export function freeSlots(busy, duration, prefer, n = 3) {
  const blocked = busy.map(b => [toMin(b.start), toMin(b.end)]);
  const free = [];
  for (let s = FROM; s + duration <= TO; s += STEP) {
    if (!blocked.some(([bs, be]) => s < be && s + duration > bs)) free.push(s);
  }
  const picked = [];
  for (const s of free.sort((a, b) => Math.abs(a - prefer) - Math.abs(b - prefer))) {
    if (picked.length === n) break;
    if (!picked.some(p => s < p + duration && s + duration > p)) picked.push(s);
  }
  return picked.sort((a, b) => a - b).map(s => ({ start: minutesToTime(s), end: minutesToTime(s + duration) }));
}

// แถบเวลา (HTML) — selected = { start, end } วาดเป็นกรอบ (แดงถ้าชน) · ข้อความสรุปอยู่ใน aria-label
export function dayStripHtml(busy, selected = null) {
  const pct = m => ((Math.min(Math.max(m, FROM), TO) - FROM) / (TO - FROM)) * 100;
  const block = (s, e, cls, title = '') =>
    `<span class="${cls}" style="left:${pct(s)}%;width:${pct(e) - pct(s)}%"${title ? ` title="${esc(title)}"` : ''}></span>`;
  const label = b =>
    b.who === 'teacher' ? `ผู้สอนไม่ว่าง (${b.course_name})` : `นักศึกษา ${b.count} คน (${b.course_name})`;
  const hours = [];
  for (let h = FROM; h <= TO; h += 120) hours.push(h);
  const summary = busy.length
    ? 'ช่วงที่ไม่ว่าง: ' + busy.map(b => `${b.start}–${b.end} ${label(b)}`).join(' · ')
    : 'ทุกคนว่างตลอดวัน';
  const clash = selected && busyClash(busy, { date: busy[0]?.date, ...selected });
  return `<div class="day-strip" role="img" aria-label="${esc(summary)}">
      <div class="ds-track">
        ${busy.map(b => block(toMin(b.start), toMin(b.end), `ds-busy ${b.who}`, `${b.start}–${b.end} ${label(b)}`)).join('')}
        ${selected ? block(toMin(selected.start), toMin(selected.end), `ds-pick${clash ? ' bad' : ''}`) : ''}
      </div>
      <div class="ds-scale" aria-hidden="true">${hours.map(h => `<span style="left:${pct(h)}%">${minutesToTime(h)}</span>`).join('')}</div>
    </div>`;
}

// ผูกกับฟอร์ม: ฟอร์มต้องมี .availability, input[name=dateName], select start_time / end_time
// เปลี่ยนวัน/เวลา = วาดใหม่ · กด "ช่วงที่ทุกคนว่าง" = ใส่เวลาเริ่ม-จบให้ (ความยาวเท่าเดิม) แล้วแจ้ง change ให้ส่วนอื่น (ห้องว่าง) อัปเดต
// defaultDuration = ความยาวคาบ (นาที) เมื่อยังไม่ได้เลือกเวลา
export function bindDayAvailability(form, { course, dateName, defaultDuration = 120 }) {
  const box = $('.availability', form);
  if (!box || me().role !== 'teacher') return () => {};
  const f = form.elements;
  const cache = new Map();
  let seq = 0;
  // ส่วนที่วาดใหม่ + ข้อความสถานะสั้น ๆ ที่โปรแกรมอ่านหน้าจออ่าน (ไม่อ่านทั้งก้อนทุกครั้งที่วาดใหม่)
  box.innerHTML = '<div class="avail-body"></div><p class="visually-hidden" aria-live="polite"></p>';
  const body = box.firstElementChild;
  const live = box.lastElementChild;
  const say = text => {
    if (live.textContent !== text) live.textContent = text;
  };

  const render = async () => {
    const date = f[dateName].value;
    if (!date) {
      body.innerHTML = '<p class="hint">เลือกวันที่ แล้วระบบจะแสดงช่วงเวลาที่ผู้สอนและนักศึกษาทุกคนว่าง</p>';
      return;
    }
    const mine = ++seq;
    if (!cache.has(date))
      cache.set(
        date,
        loadDayBusy(course.id, date).catch(() => null)
      );
    const busy = await cache.get(date);
    if (mine !== seq) return; // เปลี่ยนวันใหม่ระหว่างรอ
    if (!busy) {
      body.innerHTML = '<p class="hint">ตรวจช่วงว่างของวันนี้ไม่ได้ตอนนี้ — ระบบจะตรวจอีกครั้งตอนกดยืนยัน</p>';
      return;
    }
    const start = f.start_time.value;
    const end = f.end_time.value;
    const valid = start && end && toMin(end) > toMin(start);
    const selected = valid ? { start, end } : null;
    const duration = valid ? toMin(end) - toMin(start) : defaultDuration;
    const clash = selected ? busyClash(busy, { date, ...selected }) : '';
    const slots = freeSlots(busy, duration, valid ? toMin(start) : toMin(course.start_time));
    say(
      clash
        ? `ช่วงที่เลือก${clash}`
        : selected
          ? `ช่วงที่เลือก ${start}–${end} ทุกคนว่าง`
          : `มีช่วงที่ทุกคนว่าง ${slots.length} ช่วง`
    );
    body.innerHTML = `
      <div class="avail-head">
        <strong>ช่วงเวลาของ${esc(fmtDate(date))}</strong>
        <span class="avail-legend"><i class="lg teacher"></i>ผู้สอนไม่ว่าง <i class="lg student"></i>นักศึกษาบางคนไม่ว่าง <i class="lg pick"></i>ที่เลือก</span>
      </div>
      ${dayStripHtml(busy, selected)}
      <p class="avail-status${clash ? ' bad' : selected ? ' ok' : ''}">${
        clash
          ? `<i class="bi bi-exclamation-triangle-fill" aria-hidden="true"></i> ช่วงที่เลือก${esc(clash)}`
          : selected
            ? '<i class="bi bi-check-circle-fill" aria-hidden="true"></i> ช่วงที่เลือก ผู้สอนและนักศึกษาทุกคนว่าง (ห้องดูในช่อง "ห้อง")'
            : 'เลือกเวลาเริ่ม-จบ หรือกดช่วงที่ทุกคนว่างด้านล่าง'
      }</p>
      ${
        slots.length
          ? `<div class="avail-slots"><span>ช่วงที่ทุกคนว่าง (${duration / 60 >= 1 ? `${+(duration / 60).toFixed(2)} ชม.` : `${duration} นาที`}):</span>
          ${slots.map(s => `<button type="button" class="chip${s.start === start && s.end === end ? ' active' : ''}" data-slot="${s.start}|${s.end}" aria-pressed="${s.start === start && s.end === end}">${s.start}–${s.end}</button>`).join('')}</div>`
          : '<p class="hint">ไม่มีช่วงที่ทุกคนว่างพอสำหรับความยาวนี้ในวันนี้ — ลองเลือกวันอื่น</p>'
      }`;
  };

  box.addEventListener('click', async e => {
    const b = e.target.closest('[data-slot]');
    if (!b) return;
    const [start, end] = b.dataset.slot.split('|');
    f.start_time.value = start;
    f.end_time.value = end;
    // แจ้งส่วนอื่นของฟอร์ม (ห้องว่าง ตัวอย่างข้อความ เวลาที่สรุปไว้) ว่าเวลาเปลี่ยน
    f.end_time.dispatchEvent(new Event('change', { bubbles: true }));
    await render(); // ปุ่มถูกวาดใหม่ -> โฟกัสปุ่มของช่วงที่เพิ่งเลือก (คีย์บอร์ดไม่หลุด)
    $(`[data-slot="${start}|${end}"]`, box)?.focus();
  });
  [dateName, 'start_time', 'end_time'].forEach(n => f[n].addEventListener('change', render));
  render();
  return render;
}
