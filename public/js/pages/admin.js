// หน้าของผู้ดูแล: ผู้ใช้ ประกาศ บัญชีอาจารย์ ประวัติการใช้งาน ภาพรวมระบบ
import { statTiles, barList } from '../components/charts.js';
import { loadRange, saveRange, rangeForm, bindRangeForm } from '../components/date-range.js';
import { api } from '../core/api.js';
import { ROLE_TH, STATUS_BADGE, REPORT_CATEGORY_TH, REPORT_STATUS_BADGE } from '../core/constants.js';
import { $, esc } from '../core/dom.js';
import { fmtDate, fmtDateTime, today, clean, addDays, fmtNum } from '../core/format.js';
import { route, setMenuBadge } from '../core/nav.js';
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
  LOADING,
  submitRow,
  dateInput,
  table,
  confirmDialog,
  promptDialog,
  THAI_NAME_INPUT
} from '../core/ui.js';

// สร้างบัญชีผู้ใช้ (admin ทุก role / academic_staff เฉพาะอาจารย์)
export function showCreateUser(onDone) {
  const isAdmin = me().role === 'admin';
  const body = openModal(
    isAdmin ? 'สร้างบัญชีผู้ใช้' : 'สร้างบัญชีอาจารย์',
    `<form>
    ${field('ชื่อ-นามสกุล <em>(ภาษาไทย)</em>', THAI_NAME_INPUT)}
    <div class="form-grid">${field('อีเมล', '<input type="email" name="email" required>')}${field('เบอร์โทร', '<input name="phone" inputmode="tel">')}</div>
    ${field('รหัสผ่านเริ่มต้น', '<input name="password" required minlength="8" placeholder="อย่างน้อย 8 ตัวอักษร">')}
    ${
      isAdmin
        ? field(
            'บทบาท',
            `<select name="role">${Object.entries(ROLE_TH)
              .map(([k, v]) => `<option value="${k}" ${k === 'teacher' ? 'selected' : ''}>${v}</option>`)
              .join('')}</select>`
          )
        : '<input type="hidden" name="role" value="teacher">'
    }
    <p class="hint">บัญชีที่สร้างที่นี่ใช้งานได้ทันที ไม่ต้องรออนุมัติ</p>
    ${submitRow('สร้างบัญชี')}
  </form>`
  );
  bindForm($('form', body), async data => {
    await api('POST', '/admin/users', clean(data));
    toast('สร้างบัญชีสำเร็จ');
    closeModal();
    onDone?.();
  });
}

// ================= admin =================

export async function adminUsers(el, { pendingOnly = false } = {}) {
  const users = await api('GET', pendingOnly ? '/admin/users/pending' : '/admin/users');
  // system_admin ดูได้อย่างเดียว + รีเซ็ตรหัสผ่าน (ยกเว้นบัญชี admin และ system_admin คนอื่น — server ปฏิเสธอยู่แล้ว)
  const isAdmin = me().role === 'admin';
  const canReset = u =>
    u.id !== me().id && u.status !== 'pending' && (isAdmin || !['admin', 'system_admin'].includes(u.role));

  el.innerHTML =
    pageHead(
      pendingOnly ? 'รออนุมัติ' : 'ผู้ใช้ทั้งหมด',
      pendingOnly
        ? 'อาจารย์ที่สมัครเองและรอการอนุมัติ'
        : `${users.length} บัญชี${isAdmin ? '' : ' · ดูได้อย่างเดียว และรีเซ็ตรหัสผ่านให้ผู้ใช้ได้'}`,
      pendingOnly || !isAdmin
        ? ''
        : '<button class="btn btn-primary" data-act="create"><i class="bi bi-plus-lg"></i> สร้างบัญชี</button>'
    ) +
    (pendingOnly
      ? ''
      : `<div class="toolbar"><label class="field"><span>ค้นหา</span><input id="q" placeholder="ชื่อ หรืออีเมล"></label></div>`) +
    `<div id="list"></div>`;

  const render = (q = '') => {
    const rows = users.filter(u => !q || (u.name + ' ' + u.email).toLowerCase().includes(q.toLowerCase()));
    $('#list', el).innerHTML = table(
      ['รหัส', 'ชื่อ', 'อีเมล', 'เบอร์', 'บทบาท', 'สถานะ', ''],
      rows.map(u => {
        const self = u.id === me().id;
        return [
          u.id,
          `<strong>${esc(u.name)}</strong>${self ? ' <span class="badge muted">คุณ</span>' : ''}`,
          esc(u.email),
          esc(u.phone || '-'),
          pendingOnly || self || !isAdmin
            ? `<span class="badge">${ROLE_TH[u.role] || u.role}</span>`
            : `<select class="inline-select" data-role="${u.id}">${Object.entries(ROLE_TH)
                .map(([k, v]) => `<option value="${k}" ${k === u.role ? 'selected' : ''}>${v}</option>`)
                .join('')}</select>`,
          (STATUS_BADGE[u.status || 'pending'] || esc(u.status)) +
            (u.email_verified === 0
              ? ' <span class="badge muted" title="ผู้ใช้ยังไม่ได้กรอกรหัสยืนยันที่ส่งไปทางอีเมล"><i class="bi bi-envelope-exclamation"></i> ยังไม่ยืนยันอีเมล</span>'
              : ''),
          `<div class="actions">
          ${
            isAdmin && (u.status || 'pending') === 'pending'
              ? `${
                  u.email_verified === 0
                    ? '<span class="cell-sub">อนุมัติได้หลังผู้ใช้ยืนยันอีเมล</span>'
                    : `<button class="btn btn-sm btn-primary" data-act="approve" data-id="${u.id}">อนุมัติ</button>`
                }
            <button class="btn btn-sm btn-outline-secondary" data-act="reject" data-id="${u.id}">ปฏิเสธ</button>`
              : ''
          }
          ${!pendingOnly && canReset(u) ? `<button class="btn btn-sm btn-outline-secondary" data-act="reset" data-id="${u.id}">รีเซ็ตรหัสผ่าน</button>` : ''}
          ${!self && !pendingOnly && isAdmin ? `<button class="btn btn-sm btn-outline-danger" data-act="delete" data-id="${u.id}">ลบ</button>` : ''}
        </div>`
        ];
      })
    );
  };
  render();
  $('#q', el)?.addEventListener('input', e => render(e.target.value));

  el.onchange = async e => {
    const sel = e.target.closest('[data-role]');
    if (!sel) return;
    const user = users.find(u => u.id === Number(sel.dataset.role));
    if (
      !(await confirmDialog(`เปลี่ยนบทบาทของ ${user.name} เป็น "${ROLE_TH[sel.value]}"?`, {
        confirmText: 'เปลี่ยนบทบาท'
      }))
    ) {
      sel.value = user.role;
      return;
    }
    try {
      await api('PATCH', `/admin/users/${user.id}/role`, { new_role: sel.value });
      user.role = sel.value;
      toast('เปลี่ยนบทบาทแล้ว');
    } catch (err) {
      sel.value = user.role;
      showError(err);
    }
  };

  el.onclick = async e => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const user = users.find(u => u.id === Number(btn.dataset.id));
    try {
      if (btn.dataset.act === 'create') showCreateUser(() => route());
      if (btn.dataset.act === 'reset') {
        const body = openModal(
          `รีเซ็ตรหัสผ่าน · ${user.name}`,
          `<form>
          ${field('รหัสผ่านใหม่', '<input name="new_password" minlength="8" required autocomplete="new-password">')}
          <p class="hint">ระบบจะแจ้งเจ้าของบัญชีทางอีเมลว่ารหัสผ่านถูกรีเซ็ต (ไม่ส่งรหัสผ่านไปในอีเมล) กรุณาแจ้งรหัสผ่านใหม่ให้ผู้ใช้เอง · เครื่องที่ผู้ใช้ล็อกอินค้างไว้จะถูกออกจากระบบทันที</p>
          ${submitRow('รีเซ็ตรหัสผ่าน')}
        </form>`
        );
        bindForm($('form', body), async data => {
          const r = await api('PATCH', `/admin/users/${user.id}/password`, data);
          toast(esc(r.message));
          closeModal();
        });
      }
      if (btn.dataset.act === 'approve') {
        await api('PATCH', `/admin/users/${user.id}/approve`);
        toast(`อนุมัติ ${esc(user.name)} แล้ว`);
        route();
      }
      if (btn.dataset.act === 'reject') {
        const reason = await promptDialog('เหตุผล (ไม่บังคับ — ส่งถึงผู้สมัครทางอีเมล)', {
          title: `ปฏิเสธ ${user.name}`,
          confirmText: 'ปฏิเสธ',
          danger: true
        });
        if (reason === null) return;
        await api('PATCH', `/admin/users/${user.id}/reject`, clean({ reason }));
        toast(`ปฏิเสธ ${esc(user.name)} แล้ว`);
        route();
      }
      if (btn.dataset.act === 'delete') {
        const ok = await confirmDialog('การลงทะเบียนและประวัติแจ้งเตือนของผู้ใช้นี้จะถูกลบด้วย', {
          title: `ลบบัญชี ${user.name}?`,
          confirmText: 'ลบบัญชี',
          danger: true
        });
        if (!ok) return;
        await api('DELETE', `/admin/users/${user.id}`);
        toast('ลบผู้ใช้แล้ว');
        route();
      }
    } catch (err) {
      showError(err);
    }
  };
}

// ส่งประกาศ (admin / system_admin)
export function viewAnnouncement(el) {
  el.innerHTML =
    pageHead('ส่งประกาศ', 'บันทึกในเมนูการแจ้งเตือนของผู้รับ และส่งทางอีเมล') +
    `
    <div class="panel"><form>
      ${field(
        'ส่งถึง',
        `<select name="role"><option value="">ผู้ใช้ทุกคนที่ใช้งานได้</option>${Object.entries(ROLE_TH)
          .map(([k, v]) => `<option value="${k}">${v}ทุกคน</option>`)
          .join('')}</select>`
      )}
      ${field('ข้อความ', '<textarea name="message" rows="5" required placeholder="เช่น ระบบจะปิดปรับปรุงวันเสาร์นี้ 20:00-22:00"></textarea>')}
      <div class="form-actions"><button class="btn btn-primary" type="submit">ส่งประกาศ</button></div>
    </form></div>`;
  bindForm($('form', el), async (data, form) => {
    const target = data.role ? ROLE_TH[data.role] + 'ทุกคน' : 'ผู้ใช้ทุกคน';
    if (!(await confirmDialog(`ส่งประกาศถึง${target}?`, { confirmText: 'ส่งประกาศ' }))) return;
    const r = await api('POST', '/announcements', clean(data));
    toast(esc(r.message));
    form.reset();
  });
}

export async function staffCreateTeacher(el) {
  const teachers = await api('GET', '/teachers');
  el.innerHTML =
    pageHead(
      'บัญชีอาจารย์',
      `${teachers.length} คน (เฉพาะที่ใช้งานได้)`,
      '<button class="btn btn-primary" data-act="create"><i class="bi bi-plus-lg"></i> สร้างบัญชีอาจารย์</button>'
    ) +
    table(
      ['id', 'ชื่อ', 'อีเมล'],
      teachers.map(t => [t.id, `<strong>${esc(t.name)}</strong>`, esc(t.email)])
    );
  el.onclick = e => {
    if (e.target.closest('[data-act=create]')) showCreateUser(() => route());
  };
}

// ================= เมนูตาม role =================
// ไอคอน Bootstrap Icons ของแต่ละเมนู
// ================= ประวัติการใช้งาน (Audit Log) =================
export const AUDIT_KEY_TH = {
  course: 'วิชา',
  course_name: 'ชื่อวิชา',
  teacher: 'อาจารย์',
  teacher_id: 'อาจารย์ (id)',
  reason: 'เหตุผล',
  cancel_date: 'วันที่งด',
  original_date: 'วันเดิม',
  new_date: 'วันใหม่',
  exam_date: 'วันสอบ',
  booking_date: 'วันที่จอง',
  start_time: 'เริ่ม',
  end_time: 'จบ',
  day_of_week: 'วัน',
  room: 'ห้อง',
  code: 'รหัสห้อง',
  name: 'ชื่อ',
  email: 'อีเมล',
  phone: 'เบอร์',
  role: 'role',
  new_role: 'role ใหม่',
  message: 'ข้อความ',
  note: 'หมายเหตุ',
  course_id: 'วิชา (id)',
  purpose: 'วัตถุประสงค์'
};

// สรุปรายละเอียดเป็นบรรทัดเดียว (ไม่แสดง id ใน URL ซ้ำ — ดูได้จาก path)
export function auditSummary(details) {
  if (!details || typeof details !== 'object') return esc(details || '');
  const flat = {
    ...(details.body || {}),
    ...Object.fromEntries(Object.entries(details).filter(([k]) => !['params', 'body'].includes(k)))
  };
  const parts = Object.entries(flat)
    .filter(([, v]) => v !== '' && v != null)
    .map(
      ([k, v]) =>
        `<span class="kv"><span>${esc(AUDIT_KEY_TH[k] || k)}:</span> ${esc(typeof v === 'object' ? JSON.stringify(v) : String(v)).slice(0, 120)}</span>`
    );
  return parts.join(' ') || '<span class="text-muted">-</span>';
}

export async function viewAuditLogs(el) {
  el.innerHTML =
    pageHead('ประวัติการใช้งาน', 'ใครทำอะไรในระบบ เมื่อไหร่ · ดูได้อย่างเดียว แก้ไขหรือลบไม่ได้') +
    `<form class="toolbar" id="auditFilter">
      ${field('ตั้งแต่', dateInput('from', addDays(today(), -30), false))}
      ${field('ถึง', dateInput('to', '', false))}
      ${field('ค้นหา', '<input name="q" placeholder="ชื่อผู้ใช้ การกระทำ หรือรายละเอียด">')}
      <label class="form-check toolbar-check"><input class="form-check-input" type="checkbox" name="emergency" value="1"> <span class="form-check-label">เฉพาะฉุกเฉิน</span></label>
      <button class="btn btn-primary" type="submit"><i class="bi bi-funnel"></i> กรอง</button>
    </form>
    <div id="list">${LOADING}</div>
    <div class="load-more" id="more"></div>`;

  let logs = [];
  let filter = { from: addDays(today(), -30) };

  const render = hasMore => {
    $('#list', el).innerHTML = table(
      ['เวลา', 'ผู้ใช้', 'การกระทำ', 'รายละเอียด', 'IP'],
      logs.map(l => ({
        cls: l.emergency ? 'row-emergency' : '',
        cells: [
          `<span class="nowrap">${fmtDateTime(l.created_at)}</span>`,
          `<strong>${esc(l.user_name || '-')}</strong><div class="cell-sub">${esc(ROLE_TH[l.user_role] || l.user_role || 'ไม่ได้เข้าสู่ระบบ')}</div>`,
          `${l.emergency ? '<span class="badge danger"><i class="bi bi-exclamation-triangle-fill"></i> ฉุกเฉิน</span> ' : ''}${esc(l.action)}
         ${l.status >= 400 ? `<span class="badge warn">${l.status}</span>` : ''}
         <div class="cell-sub"><code>${esc(l.method)} ${esc(l.path)}</code></div>`,
          `<div class="audit-details">${auditSummary(l.details)}</div>`,
          `<span class="cell-sub">${esc(l.ip || '-')}</span>`
        ]
      }))
    );
    $('#more', el).innerHTML = hasMore
      ? '<button class="btn btn-outline-secondary" data-act="more">โหลดเพิ่ม</button>'
      : '';
  };

  const load = async (append = false) => {
    const params = new URLSearchParams(
      clean({ ...filter, before: append && logs.length ? logs[logs.length - 1].id : '', limit: 100 })
    );
    const r = await api('GET', '/audit-logs?' + params);
    logs = append ? logs.concat(r.logs) : r.logs;
    render(r.hasMore);
  };

  bindForm($('#auditFilter', el), async data => {
    filter = clean({ from: data.from, to: data.to, q: data.q.trim(), emergency: data.emergency || '' });
    await load();
  });
  el.onclick = async e => {
    const btn = e.target.closest('[data-act=more]');
    if (!btn) return;
    btn.disabled = true;
    try {
      await load(true);
    } catch (err) {
      btn.disabled = false;
      showError(err);
    }
  };
  await load();
}

// ================= Dashboard admin: ภาพรวมระบบ =================
// แถบแจ้งเตือนบนสุดเมื่อมีรายงานปัญหาใหม่ (ไม่มีเรื่องใหม่ = ไม่แสดง)
function reportsAlert(rp) {
  if (!rp.open) return '';
  return `<div class="alert alert-danger d-flex align-items-center gap-2"><i class="bi bi-flag-fill"></i>
      <div class="flex-grow-1">มีรายงานปัญหาใหม่ <strong>${fmtNum(rp.open)}</strong> เรื่อง รอตรวจสอบ</div>
      <a class="btn btn-sm btn-danger" href="#reports">ดูรายงาน</a></div>`;
}

// หัวข้อ "รายงานปัญหา": จำนวนตามสถานะ + เรื่องที่ยังไม่แก้ไขล่าสุด 5 เรื่อง (แสดงเสมอ)
function reportsSection(rp) {
  return (
    `<h3 class="section-title">รายงานปัญหา</h3>` +
    statTiles([
      {
        label: 'รอตรวจสอบ',
        value: rp.open,
        icon: 'flag',
        tone: rp.open ? 'danger' : '',
        sub: 'เรื่องใหม่ที่ยังไม่มีคนรับ'
      },
      { label: 'กำลังดำเนินการ', value: rp.inProgress, icon: 'tools' },
      { label: 'แก้ไขแล้ว', value: rp.resolved, icon: 'check2-circle' }
    ]) +
    `<section class="panel">
      <div class="panel-head"><h3>รายงานที่ยังไม่แก้ไข</h3><a class="btn btn-sm btn-soft" href="#reports">จัดการรายงาน <i class="bi bi-arrow-right"></i></a></div>
      ${
        rp.recent.length
          ? `<ul class="activity">${rp.recent
              .map(
                r => `<li>
          <div>${REPORT_STATUS_BADGE[r.status] || ''} <strong>${esc(r.title)}</strong>
            <div class="cell-sub">${esc(r.user_name || '-')} · ${esc(ROLE_TH[r.user_role] || r.user_role || '')} · ${esc(REPORT_CATEGORY_TH[r.category] || r.category)}</div></div>
          <time>${fmtDateTime(r.created_at)}</time>
        </li>`
              )
              .join('')}</ul>`
          : empty('ไม่มีรายงานปัญหาค้างอยู่')
      }
    </section>`
  );
}

export async function adminDashboard(el) {
  const draw = async range => {
    const q = range.from && range.to ? `?from=${range.from}&to=${range.to}` : '';
    const d = await api('GET', '/admin/dashboard' + q);
    saveRange('adminDashRange', { from: d.from, to: d.to });
    const o = d.overview,
      p = d.period;
    setMenuBadge('reports', d.reports.open);

    el.innerHTML =
      pageHead('ภาพรวมระบบ', `ข้อมูล ณ ปัจจุบัน และกิจกรรมในช่วง ${fmtDate(d.from)} – ${fmtDate(d.to)}`) +
      reportsAlert(d.reports) +
      (o.pendingTeachers && me().role === 'admin'
        ? `<div class="alert alert-warning d-flex align-items-center gap-2"><i class="bi bi-hourglass-split"></i>
            <div class="flex-grow-1">มีอาจารย์รออนุมัติ ${fmtNum(o.pendingTeachers)} คน</div>
            <a class="btn btn-sm btn-warning" href="#pending">ไปที่รออนุมัติ</a></div>`
        : '') +
      reportsSection(d.reports) +
      `<h3 class="section-title">ตอนนี้ในระบบ</h3>` +
      statTiles([
        {
          label: 'ผู้ใช้',
          value: o.users,
          icon: 'people',
          sub: `รออนุมัติ ${fmtNum(o.pendingTeachers)} · ยังไม่ยืนยันอีเมล ${fmtNum(o.unverified)}`
        },
        { label: 'วิชา', value: o.courses, icon: 'journal-bookmark', sub: `สอนร่วม ${fmtNum(o.coTaughtCourses)} วิชา` },
        { label: 'การลงทะเบียน', value: o.enrollments, icon: 'journal-check' },
        { label: 'ห้องเรียน', value: o.rooms, icon: 'door-open', sub: `เปิดใช้งาน ${fmtNum(o.activeRooms)} ห้อง` },
        { label: 'การจองห้องที่จะถึง', value: o.upcomingBookings, icon: 'bookmark-check' }
      ]) +
      `<h3 class="section-title">ในช่วงที่เลือก</h3>` +
      rangeForm(d.from, d.to) +
      statTiles([
        { label: 'งดเรียน', value: p.cancels, icon: 'x-circle', sub: 'ไม่มีชดเชย' },
        { label: 'สอนชดเชย', value: p.makeups, icon: 'arrow-repeat' },
        {
          label: 'ยกเลิกฉุกเฉิน',
          value: p.emergencyCancels,
          icon: 'exclamation-triangle',
          tone: p.emergencyCancels ? 'danger' : ''
        },
        { label: 'สอบนอกเวลา', value: p.exams, icon: 'pencil-square' },
        { label: 'การจองห้อง', value: p.bookings, icon: 'bookmark' },
        { label: 'การแจ้งเตือนที่ส่ง', value: p.notifications, icon: 'bell' }
      ]) +
      `<div class="dash-grid">
        <section class="panel">
          <h3>ผู้ใช้แยกตาม role</h3>
          ${barList(d.usersByRole.map(r => ({ label: ROLE_TH[r.role] || r.role, value: r.total, note: `ใช้งานได้ ${fmtNum(r.active)} คน` })))}
        </section>
        <section class="panel">
          <h3>อาจารย์ที่งด/ชดเชยมากที่สุด</h3>
          <p class="hint">นับตามเจ้าของวิชา ในช่วงที่เลือก</p>
          ${table(
            ['อาจารย์', ...['วิชา', 'งด', 'ชดเชย', 'ฉุกเฉิน'].map(h => `<span class="num">${h}</span>`)],
            d.topTeachers.map(t => [
              esc(t.name),
              ...[t.courses, t.cancels, t.makeups, t.emergency_cancels].map(
                v => `<span class="num">${fmtNum(v)}</span>`
              )
            ])
          )}
        </section>
      </div>
      <section class="panel">
        <div class="panel-head"><h3>กิจกรรมล่าสุด</h3><a class="btn btn-sm btn-soft" href="#audit">ดูทั้งหมด <i class="bi bi-arrow-right"></i></a></div>
        ${
          d.recentActivity.length
            ? `<ul class="activity">${d.recentActivity
                .map(
                  a => `
          <li${a.emergency ? ' class="emergency"' : ''}>
            <div>${a.emergency ? '<span class="badge danger">ฉุกเฉิน</span> ' : ''}<strong>${esc(a.user_name || 'ไม่ทราบผู้ใช้')}</strong>
              <span class="cell-sub">${esc(ROLE_TH[a.user_role] || a.user_role || '')}</span> · ${esc(a.action)}</div>
            <time>${fmtDateTime(a.created_at)}</time>
          </li>`
                )
                .join('')}</ul>`
            : empty('ยังไม่มีกิจกรรม')
        }
      </section>`;

    bindRangeForm(el, draw);
  };
  await draw(loadRange('adminDashRange'));
}
