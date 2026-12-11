// ห้องเรียน: ค้นหาห้องว่าง จัดการห้อง ตารางการใช้ห้อง การจองห้อง
import { timetable } from '../components/timetable.js';
import { api } from '../core/api.js';
import { $, esc } from '../core/dom.js';
import { dayTh, fmtDate, fmtShort, today, clean, addDays, mondayOf, colorOf, courseTime } from '../core/format.js';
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
  dateInput,
  table,
  LOADING,
  confirmDialog,
  moreMenu
} from '../core/ui.js';

// ค้นหาห้องว่าง
export async function viewAvailableRooms(el) {
  el.innerHTML =
    pageHead('ค้นหาห้องว่าง', 'เช็คกับคาบเรียน สอบ คาบชดเชย และการจองห้อง') +
    `
    <div class="panel">
      <div class="seg" id="mode"><button class="active" data-mode="date">วันที่ (ครั้งเดียว)</button><button data-mode="day">ทุกสัปดาห์</button></div>
      <form id="searchForm">
        <div class="form-grid">
          <span id="whenDate">${field('วันที่', dateInput('date', today()))}</span>
          <span id="whenDay" hidden>${field('วัน', daySelect())}</span>
          ${field('เริ่ม', timeInput('start_time', '09:00'))}
          ${field('จบ', timeInput('end_time', '12:00'))}
          ${field('จำนวนที่นั่งขั้นต่ำ', '<input type="number" name="min_capacity" min="1" placeholder="ไม่ระบุ">')}
        </div>
        <div class="form-actions"><button class="btn btn-primary" type="submit">ค้นหา</button></div>
      </form>
    </div>
    <div id="result"></div>`;

  let mode = 'date';
  $('#mode', el).addEventListener('click', e => {
    const b = e.target.closest('[data-mode]');
    if (!b) return;
    mode = b.dataset.mode;
    el.querySelectorAll('#mode button').forEach(x => x.classList.toggle('active', x === b));
    $('#whenDate', el).hidden = mode !== 'date';
    $('#whenDay', el).hidden = mode !== 'day';
    $('#whenDate input', el).required = mode === 'date';
  });

  bindForm($('#searchForm', el), async data => {
    const q = new URLSearchParams(
      clean({
        start: data.start_time,
        end: data.end_time,
        min_capacity: data.min_capacity,
        ...(mode === 'date' ? { date: data.date } : { day_of_week: data.day_of_week })
      })
    );
    const rooms = await api('GET', '/rooms/available?' + q);
    const when = mode === 'date' ? fmtDate(data.date) : 'ทุกวัน' + dayTh(data.day_of_week);
    $('#result', el).innerHTML =
      `<div class="panel"><h2>ห้องว่าง ${when} ${data.start_time}–${data.end_time} (${rooms.length} ห้อง)</h2>` +
      (rooms.length
        ? table(
            ['ห้อง', 'อาคาร', 'ที่นั่ง'],
            rooms.map(r => [`<strong>${esc(r.code)}</strong>`, esc(r.building || '-'), r.capacity ?? '-'])
          )
        : empty('ไม่มีห้องว่างในช่วงเวลานี้')) +
      '</div>';
  });
}

export const canManageRooms = () => ['room_staff', 'admin'].includes(me().role);

export const SCHEDULE_TYPE_BADGE = {
  เรียนปกติ: '<span class="badge">เรียนปกติ</span>',
  สอบ: '<span class="badge warn">สอบ</span>',
  สอนชดเชย: '<span class="badge">สอนชดเชย</span>', // สีครามเหมือนคาบชดเชยในตารางทุกหน้า
  จองห้อง: '<span class="badge muted">จองห้อง</span>'
};

// ตารางการใช้ห้องรายวัน (+ จอง/ยกเลิกจอง สำหรับ room_staff / admin)
export async function showRoomSchedule(room, date = today()) {
  const manage = canManageRooms();
  const s = await api('GET', `/rooms/${encodeURIComponent(room.code)}/schedule?date=${date}`);

  const body = openModal(
    `ตารางการใช้ห้อง ${room.code}`,
    `
    <div class="toolbar">
      <button class="btn btn-sm btn-outline-secondary" data-day="-1"><i class="bi bi-chevron-left" aria-hidden="true"></i> วันก่อน</button>
      <label class="field"><span>วันที่</span><input type="date" id="schedDate" value="${date}"></label>
      <button class="btn btn-sm btn-outline-secondary" data-day="1">วันถัดไป <i class="bi bi-chevron-right" aria-hidden="true"></i></button>
    </div>
    <h3>${fmtDate(date)}${room.is_active ? '' : ' <span class="badge danger">ปิดใช้งาน</span>'}</h3>` +
      table(
        ['เวลา', 'ประเภท', 'รายการ', 'โดย', ...(manage ? [''] : [])],
        s.schedule.map(x => ({
          cls: x.cancelled ? 'muted-row' : '',
          cells: [
            `${x.start_time}–${x.end_time}`,
            SCHEDULE_TYPE_BADGE[x.type] || esc(x.type),
            `${esc(x.title || '-')}${x.cancelled ? ' <span class="badge danger">งดเรียนวันนี้ (ห้องว่าง)</span>' : ''}`,
            esc(x.by || '-'),
            ...(manage
              ? [
                  x.booking_id && date >= today()
                    ? `<button class="btn btn-sm btn-outline-danger" data-cancel="${x.booking_id}">ยกเลิกจอง</button>`
                    : ''
                ]
              : [])
          ]
        }))
      ) +
      (manage && room.is_active && date >= today()
        ? `<h3>จองห้องวันนี้</h3>
      <form id="bookForm">
        <div class="form-grid">${field('เริ่ม', timeInput('start_time'))}${field('จบ', timeInput('end_time'))}</div>
        ${field('วัตถุประสงค์', '<input name="purpose" placeholder="เช่น ประชุมภาควิชา">')}
        ${submitRow('จองห้อง')}
      </form>`
        : ''),
    { wide: true }
  );

  const go = d => showRoomSchedule(room, d).catch(showError);
  $('#schedDate', body).addEventListener('change', e => e.target.value && go(e.target.value));
  body
    .querySelectorAll('[data-day]')
    .forEach(b => b.addEventListener('click', () => go(addDays(date, Number(b.dataset.day)))));

  if (!manage) return;
  const form = $('#bookForm', body);
  if (form)
    bindForm(form, async data => {
      await api('POST', '/room-bookings', clean({ ...data, room_code: room.code, booking_date: date }));
      toast('จองห้องสำเร็จ');
      go(date);
    });
  body.querySelectorAll('[data-cancel]').forEach(btn =>
    btn.addEventListener('click', async () => {
      if (!(await confirmDialog('ยกเลิกการจองนี้ (คืนห้อง)?', { confirmText: 'ยกเลิกการจอง', danger: true }))) return;
      try {
        await api('PATCH', `/room-bookings/${btn.dataset.cancel}/cancel`);
        toast('ยกเลิกการจองแล้ว ห้องว่าง');
        go(date);
      } catch (err) {
        showError(err);
      }
    })
  );
}

// รายชื่อห้อง (room_staff / admin จัดการได้, คนอื่นดูตารางการใช้ห้อง)
export async function viewRooms(el) {
  const manage = canManageRooms();
  const rooms = await api('GET', '/rooms');

  el.innerHTML =
    pageHead(
      'ห้องเรียน',
      `${rooms.length} ห้อง · เปิดใช้งาน ${rooms.filter(r => r.is_active).length} ห้อง`,
      manage ? '<button class="btn btn-primary" data-act="add"><i class="bi bi-plus-lg"></i> เพิ่มห้อง</button>' : ''
    ) +
    table(
      ['ห้อง', 'อาคาร', 'ที่นั่ง', 'สถานะ', 'วิชาที่ใช้ห้องนี้', ''],
      rooms.map(r => ({
        cls: r.is_active ? '' : 'muted-row',
        cells: [
          `<strong>${esc(r.code)}</strong>`,
          esc(r.building || '-'),
          r.capacity ?? '-',
          r.is_active ? '<span class="badge ok">เปิดใช้งาน</span>' : '<span class="badge danger">ปิดใช้งาน</span>',
          r.courses.length
            ? r.courses
                .map(
                  c =>
                    `<span class="badge" title="${esc(c.teacher_name)}">${esc(c.course_name)} · ${dayTh(c.day_of_week)} ${c.start_time}</span>`
                )
                .join(' ')
            : '<span class="meta">ยังไม่มีวิชา</span>',
          `<div class="actions">
          <button class="btn btn-sm btn-soft" data-act="weekly" data-id="${r.id}">ตารางรายสัปดาห์</button>
          <button class="btn btn-sm btn-outline-secondary" data-act="schedule" data-id="${r.id}">${manage ? 'รายวัน / จอง' : 'ตารางรายวัน'}</button>
          ${
            // คำสั่งจัดการห้องเก็บใน "เพิ่มเติม" — เดิม 5 ปุ่มเรียงกันทำให้ตารางเลื่อนแนวนอน
            manage
              ? moreMenu([
                  { act: 'edit', id: r.id, label: 'แก้ไข', icon: 'pencil' },
                  {
                    act: 'toggle',
                    id: r.id,
                    label: r.is_active ? 'ปิดใช้งาน' : 'เปิดใช้งาน',
                    icon: r.is_active ? 'pause-circle' : 'play-circle'
                  },
                  { act: 'delete', id: r.id, label: 'ลบห้อง', icon: 'trash', danger: true }
                ])
              : ''
          }
        </div>`
        ]
      }))
    );

  const roomForm = (r = {}) => `<form>
    ${
      r.id
        ? `<p class="hint">รหัสห้อง <strong>${esc(r.code)}</strong> แก้ไม่ได้ เพราะวิชา สอบ และการจองอ้างถึงรหัสนี้อยู่</p>`
        : field('รหัสห้อง', '<input name="code" required placeholder="เช่น A101">')
    }
    <div class="form-grid">${field('อาคาร', `<input name="building" value="${esc(r.building || '')}">`)}${field('จำนวนที่นั่ง', `<input type="number" min="1" name="capacity" value="${r.capacity ?? ''}">`)}</div>
    ${submitRow(r.id ? 'บันทึก' : 'เพิ่มห้อง')}
  </form>`;
  const toPayload = data => {
    const p = clean(data);
    if (p.capacity) p.capacity = Number(p.capacity);
    return p;
  };

  el.onclick = async e => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const room = rooms.find(r => r.id === Number(btn.dataset.id));
    try {
      if (btn.dataset.act === 'schedule') await showRoomSchedule(room);
      if (btn.dataset.act === 'weekly') {
        openModal(
          `วิชาที่ใช้ห้อง ${room.code} ทุกสัปดาห์`,
          `<p class="hint">${esc(room.building || '')}${room.capacity ? ` · ${room.capacity} ที่นั่ง` : ''} · ${room.courses.length} วิชา</p>` +
            timetable(
              room.courses.map(c => ({
                day: c.day_of_week,
                start: c.start_time,
                end: c.end_time,
                title: c.course_name,
                sub: c.teacher_name
              }))
            ) +
            (room.courses.length
              ? table(
                  ['วิชา', 'วัน-เวลา', 'อาจารย์'],
                  room.courses.map(c => [esc(c.course_name), courseTime(c), esc(c.teacher_name)])
                )
              : ''),
          { wide: true }
        );
      }
      if (btn.dataset.act === 'add') {
        bindForm($('form', openModal('เพิ่มห้อง', roomForm())), async data => {
          await api('POST', '/rooms', toPayload(data));
          toast('เพิ่มห้องแล้ว');
          closeModal();
          route();
        });
      }
      if (btn.dataset.act === 'edit') {
        bindForm($('form', openModal(`แก้ไขห้อง ${room.code}`, roomForm(room))), async data => {
          await api('PUT', `/rooms/${room.id}`, toPayload(data));
          toast('บันทึกแล้ว');
          closeModal();
          route();
        });
      }
      if (btn.dataset.act === 'toggle') {
        if (
          room.is_active &&
          !(await confirmDialog('จะเลือกห้องนี้ให้วิชา สอบ หรือการจองใหม่ไม่ได้ (ของเดิมยังอยู่)', {
            title: `ปิดใช้งานห้อง ${room.code}?`,
            confirmText: 'ปิดใช้งาน'
          }))
        )
          return;
        await api('PUT', `/rooms/${room.id}`, { is_active: !room.is_active });
        toast(room.is_active ? 'ปิดใช้งานห้องแล้ว' : 'เปิดใช้งานห้องแล้ว');
        route();
      }
      if (btn.dataset.act === 'delete') {
        if (!(await confirmDialog(`ลบห้อง ${room.code}?`, { confirmText: 'ลบห้อง', danger: true }))) return;
        await api('DELETE', `/rooms/${room.id}`);
        toast('ลบห้องแล้ว');
        route();
      }
    } catch (err) {
      showError(err);
    }
  };
}

// รายการจองห้องทั้งหมด (room_staff / system_admin / admin)
export async function viewBookings(el) {
  const manage = canManageRooms();
  el.innerHTML =
    pageHead('การจองห้อง', 'ยกเลิกแล้วยังเก็บประวัติไว้') +
    `
    <div class="toolbar">
      <label class="field"><span>กรองวันที่</span><input type="date" id="bkDate"></label>
      <label class="field"><span>สถานะ</span><select id="bkStatus" class="inline-select">
        <option value="upcoming">ที่ยังไม่ถึงวัน</option><option value="active">ใช้งานทั้งหมด</option>
        <option value="cancelled">ยกเลิกแล้ว</option><option value="">ทั้งหมด</option>
      </select></label>
    </div>
    <div id="list"></div>`;

  const load = async () => {
    const date = $('#bkDate', el).value;
    const status = $('#bkStatus', el).value;
    let rows = await api('GET', '/room-bookings' + (date ? `?date=${date}` : ''));
    if (status === 'upcoming') rows = rows.filter(b => b.status === 'active' && b.booking_date >= today());
    else if (status) rows = rows.filter(b => b.status === status);

    $('#list', el).innerHTML = table(
      ['วันที่', 'เวลา', 'ห้อง', 'วัตถุประสงค์', 'ผู้จอง', 'สถานะ', ...(manage ? [''] : [])],
      rows.map(b => ({
        cls: b.status === 'cancelled' ? 'muted-row' : '',
        cells: [
          fmtDate(b.booking_date),
          `${b.start_time}–${b.end_time}`,
          `<strong>${esc(b.room_code)}</strong>`,
          esc(b.purpose || '-'),
          esc(b.booked_by_name || '-'),
          b.status === 'cancelled'
            ? '<span class="badge danger">ยกเลิกแล้ว</span>'
            : b.booking_date < today()
              ? '<span class="badge muted">ผ่านแล้ว</span>'
              : '<span class="badge ok">ใช้งาน</span>',
          ...(manage
            ? [
                b.status === 'active' && b.booking_date >= today()
                  ? `<button class="btn btn-sm btn-outline-danger" data-cancel="${b.id}">ยกเลิกจอง</button>`
                  : ''
              ]
            : [])
        ]
      }))
    );
  };

  $('#bkDate', el).addEventListener('change', () => load().catch(showError));
  $('#bkStatus', el).addEventListener('change', () => load().catch(showError));
  el.onclick = async e => {
    const btn = e.target.closest('[data-cancel]');
    if (!btn) return;
    if (!(await confirmDialog('ยกเลิกการจองนี้ (คืนห้อง)?', { confirmText: 'ยกเลิกการจอง', danger: true }))) return;
    try {
      await api('PATCH', `/room-bookings/${btn.dataset.cancel}/cancel`);
      toast('ยกเลิกการจองแล้ว');
      load();
    } catch (err) {
      showError(err);
    }
  };
  await load();
}

// ================= ตารางการใช้ห้องรายสัปดาห์ (ทุกห้อง × ทุกวัน) =================
// อาจารย์: ดูก่อนเลือกห้องสอนชดเชย/สอบ/ย้ายห้อง (★ = วิชา/การจองของคุณ)
// เจ้าหน้าที่/ผู้ดูแล: กดช่องของห้อง+วัน เพื่อเปิดตารางรายวันของห้องนั้น (room_staff/admin จองห้องต่อได้เลย)
const ROOM_WEEK_CLASS = { สอบ: 'exam', สอนชดเชย: 'makeup', จองห้อง: 'booking' };
const canOpenRoomDay = () => ['academic_staff', 'room_staff', 'system_admin', 'admin'].includes(me().role);
// class ของคอลัมน์วัน: วันนี้ / เสาร์–อาทิตย์
const dayCls = d =>
  [d.date === today() ? 'today' : '', /^(saturday|sunday)$/i.test(d.day_of_week) ? 'weekend' : '']
    .filter(Boolean)
    .join(' ');

function roomWeekItem(x) {
  const mine = x.owner_id === me().id;
  const cls = x.cancelled ? 'cancelled' : ROOM_WEEK_CLASS[x.type] || `c${colorOf(x.title)}`;
  const tag = x.cancelled ? (x.moved ? 'ย้ายไปชดเชย' : 'งด · ห้องว่าง') : x.type === 'เรียนปกติ' ? '' : x.type;
  const tip = `${x.type}: ${x.title} · ${x.start_time}–${x.end_time}${x.by ? ` · ${x.by}` : ''}`;
  return `<div class="rw-item ${cls}${mine ? ' mine' : ''}" title="${esc(tip)}">
    ${tag ? `<span class="rw-tag">${tag}</span>` : ''}<span class="rw-time">${x.start_time}–${x.end_time}</span>
    <b>${mine ? '★ ' : ''}${esc(x.title)}</b>
    ${x.by ? `<span class="rw-by">${esc(x.by)}</span>` : ''}
  </div>`;
}

export async function viewRoomWeek(el) {
  let weekOf = today();
  let q = '';
  let usedOnly = false;
  let data = null;
  const lower = s => String(s || '').toLowerCase();

  el.innerHTML =
    pageHead(
      'ตารางการใช้ห้อง',
      'ห้องไหนใช้ วันไหน เวลาไหน (รวมงดเรียน สอนชดเชย สอบ และการจอง) · ใช้ดูก่อนเลือกห้องสอนชดเชย สอบ หรือย้ายห้อง'
    ) +
    `<div class="toolbar">
      <label class="field"><span>ค้นหาห้อง</span><input id="rwQ" placeholder="รหัสห้อง หรืออาคาร"></label>
      <label class="form-check toolbar-check"><input class="form-check-input" type="checkbox" id="rwUsed"> <span class="form-check-label">เฉพาะห้องที่มีการใช้ในสัปดาห์</span></label>
    </div>
    <div class="rw-legend">
      <span class="rw-item c0">เรียนปกติ</span><span class="rw-item makeup">สอนชดเชย</span><span class="rw-item exam">สอบ</span><span class="rw-item booking">จองห้อง</span><span class="rw-item cancelled">งด (ห้องว่าง)</span>
      ${me().role === 'teacher' ? '<span class="hint">★ = วิชาของคุณ</span>' : ''}${canOpenRoomDay() ? '<span class="hint">กดช่องเพื่อดูตารางรายวันของห้อง</span>' : ''}
    </div>
    <div id="rwBody"></div>`;

  const draw = () => {
    const thisWeek = mondayOf(today()) === data.from;
    // แสดงครบ 7 วันเสมอ (มีสอน/ชดเชย/สอบวันเสาร์–อาทิตย์ได้ อาจารย์ต้องเห็นว่าห้องว่างไหม)
    const days = data.days;
    const rooms = data.rooms.filter(
      r =>
        (!q || lower(`${r.code} ${r.building || ''}`).includes(lower(q))) &&
        (!usedOnly || data.items.some(x => lower(x.room) === lower(r.code)))
    );
    const end = new Date(data.to + 'T00:00:00').toLocaleDateString('th-TH', {
      day: 'numeric',
      month: 'short',
      year: 'numeric'
    });
    const cell = (r, d) => {
      const list = data.items.filter(x => lower(x.room) === lower(r.code) && x.date === d.date);
      const open = canOpenRoomDay() && !r.unlisted;
      // ช่องที่กดได้ = ปุ่ม (Tab ถึง + Enter/Space เปิด) สำหรับคีย์บอร์ดและโปรแกรมอ่านหน้าจอ
      const attrs = open
        ? ` data-room="${esc(r.code)}" data-date="${d.date}" tabindex="0" role="button" aria-label="ดูตารางห้อง ${esc(r.code)} วันที่ ${fmtShort(d.date)}"`
        : '';
      return `<td class="${dayCls(d)}${open ? ' rw-open' : ''}"${attrs}>${list.map(roomWeekItem).join('')}</td>`;
    };

    $('#rwBody', el).innerHTML =
      `<div class="week-nav">
        <button class="btn btn-sm btn-outline-secondary" data-week="-7"><i class="bi bi-chevron-left" aria-hidden="true"></i> สัปดาห์ก่อน</button>
        <strong>${fmtShort(data.from)} – ${end}${thisWeek ? ' <span class="badge">สัปดาห์นี้</span>' : ''}</strong>
        <span class="actions">
          ${thisWeek ? '' : '<button class="btn btn-sm btn-outline-secondary" data-week="0">กลับสัปดาห์นี้</button>'}
          <button class="btn btn-sm btn-outline-secondary" data-week="7">สัปดาห์ถัดไป <i class="bi bi-chevron-right" aria-hidden="true"></i></button>
        </span>
      </div>` +
      (rooms.length
        ? `<div class="rw-wrap"><table class="room-week">
          <thead><tr><th class="rw-room">ห้อง</th>${days
            .map(d => `<th class="${dayCls(d)}">${dayTh(d.day_of_week)}<small>${fmtShort(d.date)}</small></th>`)
            .join('')}</tr></thead>
          <tbody>${rooms
            .map(
              r => `<tr>
            <th class="rw-room"><b>${esc(r.code)}</b>${r.is_active ? '' : ' <span class="badge danger">ปิดใช้งาน</span>'}
              <small>${[r.building, r.capacity ? `${r.capacity} ที่นั่ง` : ''].filter(Boolean).map(esc).join(' · ')}</small></th>
            ${days.map(d => cell(r, d)).join('')}
          </tr>`
            )
            .join('')}</tbody></table></div>`
        : empty(data.rooms.length ? 'ไม่พบห้องที่ตรงกับการค้นหา' : 'ยังไม่มีห้องเรียนในระบบ'));
  };

  const load = async () => {
    $('#rwBody', el).innerHTML = LOADING;
    data = await api('GET', `/rooms/weekly?date=${weekOf}`);
    draw();
  };

  $('#rwQ', el).addEventListener('input', e => {
    q = e.target.value.trim();
    draw();
  });
  $('#rwUsed', el).addEventListener('change', e => {
    usedOnly = e.target.checked;
    draw();
  });
  el.onclick = async e => {
    const nav = e.target.closest('[data-week]');
    if (nav) {
      const n = Number(nav.dataset.week);
      weekOf = n === 0 ? today() : addDays(data.from, n);
      await load().catch(showError);
      return;
    }
    const td = e.target.closest('td[data-room]');
    if (td) {
      const room = data.rooms.find(r => r.code === td.dataset.room);
      await showRoomSchedule(room, td.dataset.date).catch(showError);
    }
  };
  el.onkeydown = e => {
    if (!['Enter', ' '].includes(e.key) || !e.target.matches('td[data-room]')) return;
    e.preventDefault();
    e.target.click();
  };
  await load();
}
