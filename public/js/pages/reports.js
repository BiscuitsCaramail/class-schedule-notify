// รายงานปัญหา: ผู้ใช้แจ้งปัญหา + ดูสถานะของตัวเอง / ผู้ดูแลดูและอัปเดตสถานะ
import { api } from '../core/api.js';
import { ROLE_TH, REPORT_CATEGORY_TH, REPORT_STATUS_TH, REPORT_STATUS_BADGE } from '../core/constants.js';
import { $, esc } from '../core/dom.js';
import { fmtDateTime } from '../core/format.js';
import { setMenuBadge } from '../core/nav.js';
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
  table
} from '../core/ui.js';

const categoryOptions = (value = '') =>
  Object.entries(REPORT_CATEGORY_TH)
    .map(([k, v]) => `<option value="${k}" ${k === value ? 'selected' : ''}>${v}</option>`)
    .join('');

// ================= ผู้ใช้: แจ้งปัญหา =================
export async function viewReportProblem(el) {
  const mine = await api('GET', '/reports/me');
  // หน้าที่เกิดปัญหา = เมนูของ role นี้ (อ่านจากแถบเมนูที่วาดไว้แล้ว)
  const pages = [...document.querySelectorAll('#menu a')]
    .filter(a => a.dataset.id !== 'report')
    .map(a => a.textContent.trim());

  el.innerHTML =
    pageHead('แจ้งปัญหา', 'พบระบบผิดพลาด ข้อมูลไม่ถูกต้อง หรือห้อง/อุปกรณ์ชำรุด แจ้งผู้ดูแลระบบได้ที่นี่') +
    `<div class="panel"><form>
      <div class="form-grid">
        ${field('ประเภทปัญหา', `<select name="category">${categoryOptions('bug')}</select>`)}
        ${field(
          'เกิดที่หน้า',
          `<select name="page"><option value="">ไม่ระบุ</option>${pages.map(p => `<option>${esc(p)}</option>`).join('')}<option>หน้าเข้าสู่ระบบ / สมัครสมาชิก</option></select>`
        )}
      </div>
      ${field('หัวข้อ', '<input name="title" required maxlength="120" placeholder="เช่น กดลงทะเบียนวิชาแล้วขึ้นข้อผิดพลาด">')}
      ${field(
        'รายละเอียด',
        '<textarea name="detail" rows="5" required maxlength="2000" placeholder="เล่าสิ่งที่ทำ สิ่งที่เกิดขึ้น และข้อความผิดพลาดที่เห็น (ถ้ามี) เช่น วิชาไหน ห้องไหน วันที่เท่าไร"></textarea>'
      )}
      <p class="hint">ผู้ดูแลระบบจะเห็นรายงานทันทีที่หน้าแรก เมื่อมีการอัปเดตสถานะ คุณจะได้รับแจ้งในเมนู "การแจ้งเตือน"</p>
      <div class="form-actions"><button class="btn btn-primary" type="submit"><i class="bi bi-send"></i> ส่งรายงาน</button></div>
    </form></div>
    <h3 class="section-title">รายงานของฉัน</h3>
    ${
      mine.length
        ? `<div class="notes">${mine
            .map(
              r => `<article class="note report-note">
          <time>${fmtDateTime(r.created_at)} · ${esc(REPORT_CATEGORY_TH[r.category] || r.category)}${r.page ? ' · ' + esc(r.page) : ''}</time>
          <div class="report-title">${REPORT_STATUS_BADGE[r.status] || ''} <strong>${esc(r.title)}</strong></div>
          <p>${esc(r.detail)}</p>
          ${r.admin_note ? `<div class="report-reply"><i class="bi bi-reply"></i> <span>ผู้ดูแล:</span> ${esc(r.admin_note)}</div>` : ''}
        </article>`
            )
            .join('')}</div>`
        : empty('ยังไม่เคยแจ้งปัญหา')
    }`;

  bindForm($('form', el), async data => {
    const r = await api('POST', '/reports', data);
    toast(esc(r.message));
    await viewReportProblem(el);
  });
}

// ================= ผู้ดูแล: รายงานปัญหาทั้งหมด =================
const FILTERS = [
  ['active', 'ยังไม่แก้ไข'],
  ['open', 'รอตรวจสอบ'],
  ['in_progress', 'กำลังดำเนินการ'],
  ['resolved', 'แก้ไขแล้ว'],
  ['', 'ทั้งหมด']
];

export async function adminReports(el, status = 'active') {
  const { reports, counts } = await api('GET', '/reports' + (status ? `?status=${status}` : ''));
  setMenuBadge('reports', counts.open);
  const countOf = k =>
    k === 'active'
      ? counts.open + counts.in_progress
      : k
        ? counts[k]
        : counts.open + counts.in_progress + counts.resolved;

  el.innerHTML =
    pageHead('รายงานปัญหา', 'ปัญหาที่ผู้ใช้แจ้งเข้ามา · อัปเดตสถานะหรือตอบกลับแล้ว ผู้แจ้งจะเห็นในเมนูการแจ้งเตือน') +
    `<div class="chips">${FILTERS.map(
      ([k, label]) =>
        `<button class="chip${k === status ? ' active' : ''}" data-filter="${k}">${label} (${countOf(k)})</button>`
    ).join('')}</div>` +
    table(
      ['เวลาแจ้ง', 'ผู้แจ้ง', 'ปัญหา', 'สถานะ', ''],
      reports.map(r => [
        `<span class="nowrap">${fmtDateTime(r.created_at)}</span>`,
        `<strong>${esc(r.user_name || '-')}</strong><div class="cell-sub">${esc(ROLE_TH[r.user_role] || r.user_role || '')}</div>`,
        `<div class="cell-sub">${esc(REPORT_CATEGORY_TH[r.category] || r.category)}${r.page ? ' · ' + esc(r.page) : ''}</div>
         <strong>${esc(r.title)}</strong>
         <div class="report-detail">${esc(r.detail)}</div>
         ${r.admin_note ? `<div class="report-reply"><i class="bi bi-reply"></i> <span>${esc(r.handled_by_name || 'ผู้ดูแล')}:</span> ${esc(r.admin_note)}</div>` : ''}`,
        (REPORT_STATUS_BADGE[r.status] || esc(r.status)) +
          (r.updated_at ? `<div class="cell-sub nowrap">อัปเดต ${fmtDateTime(r.updated_at)}</div>` : ''),
        `<button class="btn btn-sm btn-outline-primary" data-manage="${r.id}">จัดการ</button>`
      ])
    );

  el.onclick = e => {
    const chip = e.target.closest('[data-filter]');
    if (chip) return adminReports(el, chip.dataset.filter).catch(showError);
    const btn = e.target.closest('[data-manage]');
    if (btn)
      manageReport(
        reports.find(r => r.id === Number(btn.dataset.manage)),
        () => adminReports(el, status)
      );
  };
}

function manageReport(report, onDone) {
  const body = openModal(
    `รายงานปัญหา #${report.id}`,
    `<p class="cell-sub">${esc(report.user_name || '-')} · ${fmtDateTime(report.created_at)} · ${esc(REPORT_CATEGORY_TH[report.category] || report.category)}</p>
    <h3>${esc(report.title)}</h3>
    <div class="report-detail">${esc(report.detail)}</div>
    <form class="mt-3">
      ${field(
        'สถานะ',
        `<select name="status">${Object.entries(REPORT_STATUS_TH)
          .map(([k, v]) => `<option value="${k}" ${k === report.status ? 'selected' : ''}>${v}</option>`)
          .join('')}</select>`
      )}
      ${field(
        'ตอบกลับผู้แจ้ง (ไม่บังคับ)',
        `<textarea name="admin_note" rows="3" maxlength="1000" placeholder="เช่น แก้ไขแล้ว ลองใหม่อีกครั้ง / แจ้งช่างแล้ว คาดว่าเสร็จวันศุกร์">${esc(report.admin_note || '')}</textarea>`
      )}
      ${submitRow('บันทึก')}
    </form>`
  );
  bindForm($('form', body), async data => {
    const r = await api('PATCH', `/reports/${report.id}`, data);
    toast(esc(r.message));
    closeModal();
    await onDone();
  });
}
