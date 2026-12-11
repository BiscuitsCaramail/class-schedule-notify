// ชิ้นส่วนหน้าจอที่ใช้ซ้ำ: toast, modal, ฟอร์ม, ตาราง, ช่องกรอกวัน/เวลา/ห้อง
import { DAYS } from './constants.js';
import { $, esc } from './dom.js';
import { dayTh, toMin, today, pad2, minutesToTime, fmtDate } from './format.js';

// type: 'ok' | 'warn' | 'err' · error = role alert (ขัดจังหวะโปรแกรมอ่านหน้าจอ) · ที่เหลืออ่านผ่าน #toasts (aria-live polite ถาวร)
// action = { label, onClick } ปุ่มในข้อความ (เช่น "เลิกงด") · duration มิลลิวินาที (0 = อยู่จนกดปิด)
// อยู่นานพอให้อ่านภาษาไทยยาว ๆ จบ: สำเร็จ 6 วิ / มีปุ่ม 12 วิ / error 8 วิ · เอาเมาส์ชี้หรือโฟกัสอยู่ = ยังไม่หาย
// คืน element ไว้ให้ปิดเองได้ (เช่น คำเตือนก่อนออกจากระบบอัตโนมัติ)
export function toast(html, type = 'ok', { action = null, duration } = {}) {
  const el = document.createElement('div');
  el.className = 'app-toast ' + type;
  if (type === 'err') el.setAttribute('role', 'alert');
  const icon = { err: 'exclamation-octagon-fill', warn: 'exclamation-triangle-fill' }[type] || 'check-circle-fill';
  el.innerHTML = `<i class="bi bi-${icon}" aria-hidden="true"></i>
    <div class="toast-body">${html}</div>
    ${action ? `<button type="button" class="toast-action">${esc(action.label)}</button>` : ''}
    <button type="button" class="toast-close" aria-label="ปิดข้อความ"><i class="bi bi-x-lg" aria-hidden="true"></i></button>`;
  $('#toasts').append(el);

  const ms = duration ?? (type === 'ok' ? (action ? 12000 : 6000) : 8000);
  let timer = null;
  const arm = () => {
    clearTimeout(timer);
    if (ms > 0) timer = setTimeout(() => el.remove(), ms);
  };
  el.addEventListener('mouseenter', () => clearTimeout(timer));
  el.addEventListener('focusin', () => clearTimeout(timer));
  el.addEventListener('mouseleave', arm);
  el.addEventListener('focusout', e => !el.contains(e.relatedTarget) && arm());
  $('.toast-close', el).addEventListener('click', () => el.remove());
  if (action) {
    $('.toast-action', el).addEventListener('click', () => {
      el.remove();
      action.onClick();
    });
  }
  arm();
  return el;
}

// แสดง error พร้อมรายละเอียดที่ server ส่งมา (รายชื่อคนที่ตารางชน, การใช้งานห้อง)
export function showError(err) {
  const el = toast(errorHtml(err), 'err');
  if (err.data) peekData.set(el, err.data);
}

// นักศึกษาที่ชน จัดกลุ่มตามสิ่งที่ชน (30 คนชนวิชาเดียวกัน = 1 รายการ กดดูรายชื่อได้) เรียงกลุ่มใหญ่ก่อน
export function conflictGroups(conflicts) {
  const groups = new Map();
  for (const c of conflicts) {
    const when = c.conflictDay ? `ทุกวัน${dayTh(c.conflictDay)} ${c.conflictTime}` : c.conflictTime;
    const key = [c.type, c.conflictCourseId ?? c.conflictCourseName, when].join('|');
    if (!groups.has(key)) groups.set(key, { ...c, when, names: [] });
    groups.get(key).names.push(c.studentName);
  }
  return [...groups.values()].sort((a, b) => b.names.length - a.names.length);
}

// ปุ่ม "ดูตารางของนักศึกษาที่ชน" ในกล่อง error — common.js ลงทะเบียนตัวเปิดไว้ตอนเริ่ม (ui.js ไม่ import หน้า = ไม่ import วนกัน)
// เปิดเป็นหน้าต่างซ้อน (stackDialog) ฟอร์มที่กรอกค้างจึงไม่หาย
let conflictPeek = null;
export function setConflictPeek(fn) {
  conflictPeek = fn;
}
const peekData = new WeakMap(); // กล่อง error / toast -> err.data
const canPeek = d => conflictPeek && Array.isArray(d.conflicts) && d.conflicts.some(c => c.studentId);

// ข้อความ error เป็น HTML (escape แล้ว) — ใช้ทั้ง toast และกล่อง error ในฟอร์ม
export function errorHtml(err) {
  const d = err.data || {};
  // ผู้สอนไม่ว่าง: server ส่งรายชื่อมาครบ แสดงเป็นรายการแทนประโยคยาวต่อกัน
  if (Array.isArray(d.teacherConflicts) && d.teacherConflicts.length) {
    return (
      '<strong>ผู้สอนไม่ว่างในช่วงเวลานี้</strong><ul class="conflicts">' +
      d.teacherConflicts
        .map(
          t => `<li><div><strong>อาจารย์${esc(t.teacherName)}</strong> มี${esc(t.type)}วิชา "${esc(t.conflictCourseName)}"</div>
            <span class="conflict-when">${esc(t.conflictTime)}</span></li>`
        )
        .join('') +
      '</ul><p class="conflict-hint">เลือกวันหรือเวลาอื่นที่ผู้สอนทุกคนว่าง แล้วลองอีกครั้ง</p>'
    );
  }
  let html = esc(err.message);
  if (Array.isArray(d.conflicts) && d.conflicts.length) {
    html +=
      '<ul class="conflicts">' +
      conflictGroups(d.conflicts)
        .map(
          g => `<li>
            <div>ชนกับ${esc(g.type || '')}วิชา <strong>"${esc(g.conflictCourseName)}"</strong>${g.conflictTeacherName ? ` (${esc(g.conflictTeacherName)})` : ''}</div>
            <span class="conflict-when">${esc(g.when)}</span>
            ${
              g.names.length === 1
                ? `<span class="conflict-who">${esc(g.names[0])}</span>`
                : `<details><summary>นักศึกษา ${g.names.length} คน</summary><p>${g.names.map(esc).join(', ')}</p></details>`
            }
          </li>`
        )
        .join('') +
      '</ul><p class="conflict-hint">เลือกวันหรือเวลาอื่น หรือเปิดดูตารางของนักศึกษาที่ชนเพื่อหาช่วงที่ทุกคนว่าง</p>' +
      (canPeek(d)
        ? '<button type="button" class="btn btn-sm btn-soft conflict-peek" data-peek-conflicts><i class="bi bi-calendar-week" aria-hidden="true"></i> ดูตารางของนักศึกษาที่ชน</button>'
        : '');
  }
  if (d.inUse) {
    const labels = { courses: 'วิชา', exams: 'สอบ', makeupClasses: 'คาบชดเชย', bookings: 'การจอง' };
    html +=
      '<ul>' +
      Object.entries(d.inUse)
        .filter(([, n]) => n > 0)
        .map(([k, n]) => `<li>${labels[k] || k}: ${n} รายการ</li>`)
        .join('') +
      '</ul>';
  }
  return html;
}

// id ที่ไม่ซ้ำในหน้า (หัวข้อของหน้าต่างที่สร้างใหม่ทุกครั้ง)
let uidSeq = 0;
const uid = prefix => `${prefix}${++uidSeq}`;

// ---------- หน้าต่างยืนยัน / ถามเหตุผล / ให้เลือก (แทน confirm() / prompt() ของเบราว์เซอร์) ----------
// หน้าตาเหมือนส่วนอื่นของระบบ ปุ่มภาษาไทย ซ้อนบนหน้าต่างอื่นได้ (เช่น ยกเลิกสอบในหน้าต่างรายการสอบ)
// กด Esc / ปิด / คลิกพื้นหลัง = ไม่ยืนยัน · ปุ่มปิดใช้คำว่า "ปิด" ไม่ใช่ "ยกเลิก" (กันสับสนกับปุ่ม "ยกเลิกสอบ" ข้าง ๆ)
// html = เนื้อหา HTML ที่ escape แล้ว · actions = [{ value, label, primary }] ปุ่มให้เลือก (คืน value ที่กด)
function smallDialog({
  title,
  message = '',
  html = '',
  input = null,
  confirmText = 'ยืนยัน',
  danger = false,
  actions = null
}) {
  return new Promise(resolve => {
    const dlg = document.createElement('dialog');
    dlg.className = 'confirm-dialog';
    const titleId = uid('dlgTitle'); // id ไม่ซ้ำ — หน้าต่างซ้อนกันได้หลายชั้น
    dlg.setAttribute('aria-labelledby', titleId);
    dlg.innerHTML = `<form>
      <h3 id="${titleId}">${esc(title)}</h3>
      ${message ? `<p>${esc(message).replace(/\n/g, '<br>')}</p>` : ''}
      ${html}
      ${
        input
          ? field(
              esc(input.label),
              `<textarea name="value" rows="3" maxlength="500" ${input.required ? 'required' : ''} placeholder="${esc(input.placeholder || '')}"></textarea>`
            )
          : ''
      }
      <div class="form-actions">
        <button type="button" class="btn btn-outline-secondary" data-dialog-cancel>ปิด</button>
        ${
          actions
            ? actions
                .map(
                  a =>
                    `<button type="button" class="btn ${a.primary ? 'btn-primary' : 'btn-soft'}" data-dialog-value="${esc(a.value)}">${esc(a.label)}</button>`
                )
                .join('')
            : `<button type="submit" class="btn ${danger ? 'btn-danger' : 'btn-primary'}">${esc(confirmText)}</button>`
        }
      </div>
    </form>`;
    document.body.append(dlg);
    const form = $('form', dlg);
    let result = input || actions ? null : false;
    form.addEventListener('submit', e => {
      e.preventDefault();
      result = input ? form.elements.value.value.trim() : true;
      dlg.close();
    });
    $('[data-dialog-cancel]', dlg).addEventListener('click', () => dlg.close());
    dlg.querySelectorAll('[data-dialog-value]').forEach(b =>
      b.addEventListener('click', () => {
        result = b.dataset.dialogValue;
        dlg.close();
      })
    );
    dlg.addEventListener('click', e => e.target === dlg && dlg.close());
    dlg.addEventListener('close', () => {
      dlg.remove();
      resolve(result);
    });
    dlg.showModal();
    (input ? form.elements.value : $('[type=submit], [data-dialog-value], [data-dialog-cancel]', form)).focus();
  });
}

// await confirmDialog('ลบห้อง A101?', { danger: true, confirmText: 'ลบ' }) -> true / false
export const confirmDialog = (message, { title = 'ยืนยัน', confirmText, danger } = {}) =>
  smallDialog({ title, message, confirmText, danger });

// await promptDialog('เหตุผล (ไม่บังคับ)', { title: 'ปฏิเสธอาจารย์' }) -> ข้อความ ('' ได้) หรือ null ถ้ายกเลิก
export const promptDialog = (label, { title = label, message, placeholder, required, confirmText, danger } = {}) =>
  smallDialog({ title, message, input: { label, placeholder, required }, confirmText, danger });

// await choiceDialog('ชื่อเรื่อง', html, [{ value: 'move', label: 'สอนชดเชย', primary: true }]) -> value หรือ null (ปิด)
export const choiceDialog = (title, html, actions = []) => smallDialog({ title, html, actions });

// หน้าต่างกว้างซ้อนบนหน้าต่างอื่น (ไม่แทนที่ #modal ที่มีฟอร์มกรอกค้าง) — คืน { body, close }
// ปิด: ปุ่มกากบาท / คลิกพื้นหลัง / Esc · ปิดแล้วลบทิ้ง และโฟกัสกลับไปที่ปุ่มที่เปิด
export function stackDialog(title, html) {
  const opener = document.activeElement;
  const dlg = document.createElement('dialog');
  dlg.className = 'stack-dialog';
  const titleId = uid('stackTitle');
  dlg.setAttribute('aria-labelledby', titleId);
  dlg.innerHTML = `<div class="modal-head"><h2 id="${titleId}">${esc(title)}</h2>
    <button type="button" class="btn-close" aria-label="ปิด"></button></div>
    <div class="stack-body">${html}</div>`;
  document.body.append(dlg);
  const close = () => dlg.close();
  $('.btn-close', dlg).addEventListener('click', close);
  dlg.addEventListener('click', e => e.target === dlg && close());
  dlg.addEventListener('close', () => {
    dlg.remove();
    opener?.focus?.();
  });
  dlg.showModal();
  $('.btn-close', dlg).focus();
  return { body: $('.stack-body', dlg), close };
}

export function openModal(title, bodyHtml, { wide = false } = {}) {
  const dlg = $('#modal');
  dlg.classList.toggle('wide', wide);
  dlg.dataset.dirty = ''; // เนื้อหาใหม่ = ยังไม่ได้กรอกอะไร
  $('#modal-title').textContent = title;
  $('#modal-body').innerHTML = bodyHtml;
  if (!dlg.open) dlg.showModal();
  // วาดเนื้อหาใหม่ขณะเปิดอยู่ (เช่น หลังเพิ่มสอบ) ปุ่มที่โฟกัสถูกลบ -> ย้ายโฟกัสไปหัวข้อหน้าต่าง ไม่ให้หลุดไป <body>
  else if (!dlg.contains(document.activeElement)) $('#modal-title').focus();
  return $('#modal-body');
}

// ปิดทันที (หลังบันทึกสำเร็จ) — ผู้ใช้กดปิดเองผ่าน requestCloseModal() ที่ถามก่อนถ้ากรอกค้างไว้
export function closeModal() {
  const dlg = $('#modal');
  dlg.dataset.dirty = '';
  dlg.close();
}

// ผู้ใช้กดปิด (กากบาท / ปุ่มปิด / พื้นหลัง / Esc): กรอกข้อมูลค้างไว้ = ถามก่อน จะได้ไม่หายเพราะกดพลาด
async function requestCloseModal() {
  const dlg = $('#modal');
  if (
    dlg.dataset.dirty &&
    !(await confirmDialog('ข้อมูลที่กรอกไว้ในหน้าต่างนี้จะหายไป', {
      title: 'ปิดโดยไม่บันทึก?',
      confirmText: 'ปิดโดยไม่บันทึก',
      danger: true
    }))
  )
    return;
  closeModal();
}

// ผูก submit ของฟอร์ม: กันกดซ้ำ + วงหมุนในปุ่มระหว่างรอ + error แสดงในฟอร์ม (เหนือปุ่ม ไม่หายเอง)
export function bindForm(form, handler) {
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const btn = form.querySelector('[type=submit]');
    const label = btn?.innerHTML;
    const errorBox = form.querySelector(':scope > .form-error');
    if (errorBox) errorBox.hidden = true;
    if (btn) {
      btn.disabled = true;
      btn.innerHTML = `<span class="spinner-border spinner-border-sm" aria-hidden="true"></span> ${label}`;
    }
    form.setAttribute('aria-busy', 'true');
    try {
      await handler(Object.fromEntries(new FormData(form)), form);
    } catch (err) {
      showFormError(form, err);
    } finally {
      form.removeAttribute('aria-busy');
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = label;
      }
    }
  });
}

// กล่อง error ในฟอร์ม วางเหนือแถวปุ่ม (หรือเหนือปุ่มส่ง เช่น ฟอร์มเข้าสู่ระบบ) · แถบกรองข้อมูล (.toolbar) ใช้ toast
function showFormError(form, err) {
  const actions =
    form.querySelector(':scope > .form-actions') ||
    (!form.classList.contains('toolbar') && form.querySelector(':scope > [type=submit]'));
  if (!actions || !form.isConnected) return showError(err);
  let box = form.querySelector(':scope > .form-error');
  if (!box) {
    box = document.createElement('div');
    box.className = 'form-error';
    box.setAttribute('role', 'alert');
    actions.before(box);
  }
  box.innerHTML = `<i class="bi bi-exclamation-octagon-fill" aria-hidden="true"></i><div>${errorHtml(err)}</div>`;
  if (err.data) peekData.set(box, err.data);
  box.hidden = false;
  box.scrollIntoView({ block: 'nearest' });
}

// ---------- ชิ้นส่วน HTML ----------
export const field = (label, input, hint = '') =>
  `<label class="field"><span>${label}</span>${input}</label>${hint ? `<p class="hint">${hint}</p>` : ''}`;

// ช่องชื่อ-นามสกุล: ภาษาไทย + ต้องมีนามสกุล (เบราว์เซอร์เตือนก่อนส่ง · server ตรวจซ้ำด้วย isThaiName)
// ช่องเดียวกันในฟอร์มสมัครอยู่ที่ index.html — แก้ pattern ต้องแก้ทั้งสองที่
export const THAI_NAME_INPUT =
  '<input name="name" required autocomplete="name" placeholder="เช่น สมชาย ใจดี" pattern="\\s*[ก-ฺเ-๎.]+(\\s+[ก-ฺเ-๎.]+)+\\s*" title="กรอกชื่อและนามสกุลเป็นภาษาไทย เว้นวรรคระหว่างชื่อกับนามสกุล เช่น สมชาย ใจดี">';

// h1 tabindex=-1 = router ย้ายโฟกัสมาที่หัวข้อหลังเปลี่ยนหน้า (โปรแกรมอ่านหน้าจออ่านชื่อหน้าใหม่)
// ไม่มีกล่องไอคอนหน้าหัวข้อ (ซ้ำกับไอคอนในเมนู เป็นแค่ของตกแต่ง ดันเนื้อหาลงบนมือถือ)
export const pageHead = (title, sub = '', actions = '') =>
  `<div class="page-head"><div class="page-title">
     <div><h1 tabindex="-1">${title}</h1>${sub ? `<p>${sub}</p>` : ''}</div>
   </div><div class="actions">${actions}</div></div>`;

// action = ปุ่ม/ลิงก์ทางไปต่อ (เช่น "ไปลงทะเบียนวิชา") — หน้าว่างควรบอกว่าทำอะไรต่อได้
export const empty = (msg, action = '') =>
  `<div class="empty"><i class="bi bi-inbox" aria-hidden="true"></i><div>${msg}</div>${action}</div>`;

// โหลดหน้าไม่สำเร็จ (ต่างจาก "ไม่มีข้อมูล") — ปุ่ม data-retry ให้ router โหลดใหม่
export const errorState = msg =>
  `<div class="empty error" role="alert"><i class="bi bi-exclamation-triangle" aria-hidden="true"></i><div>${msg}</div>
    <button type="button" class="btn btn-sm btn-outline-secondary" data-retry><i class="bi bi-arrow-clockwise" aria-hidden="true"></i> ลองอีกครั้ง</button></div>`;

export const LOADING =
  '<div class="loading"><span class="spinner-border spinner-border-sm text-primary" aria-hidden="true"></span> กำลังโหลด…</div>';

export const submitRow = label =>
  `<div class="form-actions"><button type="button" class="btn btn-outline-secondary" data-close>ปิด</button><button class="btn btn-primary" type="submit">${label}</button></div>`;

// ปุ่ม "เพิ่มเติม" เก็บคำสั่งรอง (ไม่ให้ปุ่มเรียงยาวน้ำหนักเท่ากันหมด) — ปุ่มข้างในมี data-act/data-id หน้าผูก click ได้ตามเดิม
// items: [{ act, id, label, icon?, danger? }]
export const moreMenu = (items, label = 'เพิ่มเติม') =>
  items.length
    ? `<details class="more-menu"><summary class="btn btn-sm btn-outline-secondary">${label} <i class="bi bi-chevron-down" aria-hidden="true"></i></summary>
      <div class="more-list">${items
        .map(
          i =>
            `<button type="button"${i.danger ? ' class="danger"' : ''} data-act="${i.act}" data-id="${i.id}">${i.icon ? `<i class="bi bi-${i.icon}" aria-hidden="true"></i>` : ''}${i.label}</button>`
        )
        .join('')}</div></details>`
    : '';

// จำนวนผู้รับ -> "นักศึกษา 38 คน และผู้สอนอีก 1 คน" (teacherWord: ผู้สอนอีก = ไม่นับคนกด, ผู้สอน = ทุกคน)
// ไม่รู้จำนวน (เช่น ข้อมูลวิชาไม่มีตัวเลข) -> พูดแบบรวม ๆ ดีกว่าบอกตัวเลขผิด
export function recipientsText({ students, teachers = 0, teacherWord = 'ผู้สอนอีก' } = {}) {
  if (students == null) return 'นักศึกษาทุกคนในวิชาและผู้สอนคนอื่นของวิชา';
  const parts = [];
  if (students) parts.push(`นักศึกษา ${students} คน`);
  if (teachers) parts.push(`${teacherWord} ${teachers} คน`);
  return parts.join(' และ') || 'ไม่มีผู้รับ (ยังไม่มีนักศึกษาในวิชานี้)';
}

// จำนวนผู้รับของวิชา (รายการวิชามี student_count / teacher_count) — ไม่มีข้อมูลคืน {} (พูดแบบรวม ๆ แทน)
export const courseRecipients = course =>
  course.student_count == null ? {} : { students: course.student_count, teachers: (course.teacher_count || 1) - 1 };

// กล่องบอกก่อนกดยืนยันว่าจะแจ้งใคร กี่คน ด้วยข้อความอะไร (งานที่แจ้งทั้งวิชาต้องไม่ส่งแบบไม่รู้ตัว)
// preview อัปเดตตามที่กรอกได้ทาง .notify-preview
export const notifySummary = (counts, preview = '') =>
  `<div class="notify-summary"><i class="bi bi-send" aria-hidden="true"></i><div>
    <strong>กดยืนยันแล้วระบบจะแจ้ง${esc(recipientsText(counts))} ทันที (ในระบบและอีเมล)</strong>
    <p class="notify-preview">${preview}</p></div></div>`;

export const daySelect = (value = '') =>
  `<select name="day_of_week" required>${DAYS.map(d => `<option value="${d}" ${d.toLowerCase() === String(value).toLowerCase() ? 'selected' : ''}>${dayTh(d)}</option>`).join('')}</select>`;

export const TIME_OPTIONS = [];
for (let m = 6 * 60; m <= 22 * 60; m += 15) TIME_OPTIONS.push(`${pad2(Math.floor(m / 60))}:${pad2(m % 60)}`);

// 65 ตัวเลือก (06:00–22:00 ทุก 15 นาที) แบ่งกลุ่ม เช้า / บ่าย / เย็น ให้กวาดตาหาเร็วขึ้น
const TIME_GROUPS = [
  ['ช่วงเช้า', '06:00', '11:59'],
  ['ช่วงบ่าย', '12:00', '16:59'],
  ['ช่วงเย็น', '17:00', '22:00']
];

export function timeInput(name, value = '') {
  // เวลาที่ไม่อยู่ในรายการ (เช่น 07:10 จากข้อมูลเดิม) ให้แทรกเข้าไปด้วย จะได้ไม่หาย
  const options = value && !TIME_OPTIONS.includes(value) ? [...TIME_OPTIONS, value].sort() : TIME_OPTIONS;
  const opt = t => `<option value="${t}" ${t === value ? 'selected' : ''}>${t} น.</option>`;
  return `<select name="${name}" required>
    ${value ? '' : '<option value="">-- เลือกเวลา --</option>'}
    ${TIME_GROUPS.map(
      ([label, from, to]) =>
        `<optgroup label="${label}">${options
          .filter(t => t >= from && t <= to)
          .map(opt)
          .join('')}</optgroup>`
    ).join('')}
  </select>`;
}

// ช่องวันที่ของเบราว์เซอร์แสดงปี ค.ศ. แต่ทั้งระบบแสดง พ.ศ. -> บรรทัดเล็กใต้ช่องบอกวันที่แบบไทย (มีชื่อวันด้วย กันเลือกผิดวัน)
// อัปเดตเองเมื่อเปลี่ยนวันที่ (initUi) · ตั้งค่าด้วยโค้ดแล้วเรียก syncDateEcho(input)
export const dateEcho = value =>
  `<small class="date-echo" aria-hidden="true">${value ? esc(fmtDate(value)) : ''}</small>`;
export function syncDateEcho(input) {
  const echo = input?.nextElementSibling;
  if (echo?.classList.contains('date-echo')) echo.textContent = input.value ? fmtDate(input.value) : '';
}

export const dateInput = (name, value = '', required = true, min = '') =>
  `<input type="date" name="${name}" value="${esc(value)}" ${min ? `min="${min}"` : ''} ${required ? 'required' : ''}>${dateEcho(value)}`;

export const upcomingDateInput = (name, value = '') => dateInput(name, value, true, today());

// ตัวเลือกห้องของห้องที่เปิดใช้งาน (ใช้ทั้งใน select ใหม่ และตอนเปลี่ยนรายการห้องว่างตามวัน-เวลา)
export const roomOptions = rooms =>
  rooms
    .filter(r => r.is_active)
    .map(
      r =>
        `<option value="${esc(r.code)}">${esc(r.code)}${r.building ? ' · ' + esc(r.building) : ''}${r.capacity ? ` (${r.capacity} ที่นั่ง)` : ''}</option>`
    )
    .join('');

// dropdown เลือกห้อง (เฉพาะห้องที่เปิดใช้งาน)
export function roomSelect(rooms, emptyLabel = 'ไม่ระบุห้อง') {
  return `<select name="room"><option value="">${esc(emptyLabel)}</option>${roomOptions(rooms)}</select>`;
}

const stripTags = html =>
  String(html)
    .replace(/<[^>]*>/g, '')
    .trim();

// ช่องที่ไม่มีข้อความหรือปุ่มให้เห็น (เช่น ช่องปุ่มจัดการของแถวที่ไม่มีสิทธิ์ทำอะไร)
const isBlank = html => !stripTags(html) && !/<(button|select|input|img|svg|a|i)\b/i.test(String(html));

// ตาราง: headers = หัวคอลัมน์ (HTML ได้), rows = [[ช่อง, ...]] หรือ [{ cls, cells }]
// แต่ละช่องมี data-label = ชื่อคอลัมน์ — จอมือถือจะแสดงแต่ละแถวเป็นการ์ด "ชื่อคอลัมน์: ค่า" (ดู style.css)
// emptyMsg = ข้อความเมื่อไม่มีแถว (บอกให้ชัดว่าว่างเพราะอะไร ดีกว่า "ไม่มีข้อมูล")
export function table(headers, rows, emptyMsg = 'ไม่มีข้อมูล') {
  if (!rows.length) return empty(emptyMsg);
  const labels = headers.map(h => esc(stripTags(h)));
  return `<div class="table-wrap"><table class="table table-hover align-middle mb-0"><thead><tr>${headers.map(h => `<th>${h}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(r => `<tr${r.cls ? ` class="${r.cls}"` : ''}>${(r.cells || r).map((c, i) => `<td data-label="${labels[i] ?? ''}"${isBlank(c) ? ' class="cell-empty"' : ''}>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}

// ผูก event ของหน้าเว็บที่ใช้ร่วมกันทุกหน้า (เรียกครั้งเดียวจาก main.js)
export function initUi() {
  // เลือกเวลาเริ่มแล้ว ถ้าเวลาจบยังไม่ได้เลือกหรือไม่หลังเวลาเริ่ม ให้ตั้งเป็นเวลาเริ่ม + 1 ชั่วโมงอัตโนมัติ
  document.addEventListener('change', e => {
    if (e.target.name !== 'start_time' || !e.target.form) return;
    const end = e.target.form.elements.end_time;
    const start = e.target.value;
    if (!end || !start) return;
    if (!end.value || toMin(end.value) <= toMin(start)) {
      const next = minutesToTime(Math.min(toMin(start) + 60, 22 * 60));
      if ([...end.options].some(o => o.value === next)) {
        end.value = next;
        end.dispatchEvent(new Event('change', { bubbles: true })); // ให้ส่วนที่ฟังเวลาจบ (เช่น รายการห้องว่าง) อัปเดตด้วย
      }
    }
  });

  // วันที่แบบไทยใต้ช่องวันที่ (dateEcho)
  ['input', 'change'].forEach(type =>
    document.addEventListener(type, e => {
      if (e.target.type === 'date') syncDateEcho(e.target);
    })
  );

  // ปิด modal: ปุ่มกากบาท, ปุ่มที่มี data-close, คลิกพื้นหลัง หรือ Esc — กรอกค้างไว้จะถามก่อน
  const modal = $('#modal');
  modal.addEventListener('input', e => {
    if (e.target.closest('form')) modal.dataset.dirty = '1';
  });
  $('#modal-close').addEventListener('click', requestCloseModal);
  modal.addEventListener('click', e => {
    if (e.target.closest('[data-close]') || e.target === modal) requestCloseModal();
  });
  modal.addEventListener('cancel', e => {
    e.preventDefault();
    requestCloseModal();
  });

  // ปุ่ม "ดูตารางของนักศึกษาที่ชน" ในกล่อง error / toast
  document.addEventListener('click', e => {
    const btn = e.target.closest('[data-peek-conflicts]');
    const data = btn && peekData.get(btn.closest('.form-error, .app-toast'));
    // ส่งฟอร์มที่ error อยู่ไปด้วย — ช่วงว่างที่เสนอในหน้าต่างกดแล้วกรอกเวลาในฟอร์มนี้ได้เลย
    if (data && conflictPeek) conflictPeek(data, btn.closest('form'));
  });

  // เมนู "เพิ่มเติม": กดคำสั่ง / คลิกที่อื่น = ปิด · Esc = ปิดแล้วโฟกัสกลับที่ปุ่ม
  document.addEventListener('click', e => {
    document.querySelectorAll('.more-menu[open]').forEach(m => {
      if (!m.contains(e.target) || e.target.closest('.more-list [data-act]')) m.open = false;
    });
  });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    const open = document.querySelector('.more-menu[open]');
    if (!open) return;
    e.preventDefault();
    open.open = false;
    $('summary', open).focus();
  });
}
