// ตัวเลือกช่วงวันที่ของ Dashboard (จำช่วงล่าสุดไว้ในเครื่อง)
import { $ } from '../core/dom.js';
import { today, addDays } from '../core/format.js';
import { showError, bindForm, field, dateInput } from '../core/ui.js';

// ================= Dashboard: ชิ้นส่วนที่ใช้ร่วมกัน =================
// ช่วงวันที่ล่าสุดที่เลือก (จำไว้ในเครื่องผู้ใช้ — เช่นใช้เป็น "ภาคเรียน")
export const loadRange = key => {
  try {
    return JSON.parse(localStorage.getItem(key)) || {};
  } catch {
    return {};
  }
};

export const saveRange = (key, r) => {
  try {
    localStorage.setItem(key, JSON.stringify(r));
  } catch {
    /* ไม่เป็นไร */
  }
};

export function rangeForm(from, to) {
  const t = today();
  const presets = [
    ['30 วันล่าสุด', addDays(t, -30), t],
    ['เดือนนี้', t.slice(0, 8) + '01', addDays(addDays(t.slice(0, 8) + '01', 32).slice(0, 8) + '01', -1)],
    ['ปีนี้', t.slice(0, 4) + '-01-01', t.slice(0, 4) + '-12-31']
  ];
  return `<form class="toolbar range-form">
    ${field('ตั้งแต่', dateInput('from', from))}
    ${field('ถึง', dateInput('to', to))}
    <button class="btn btn-primary" type="submit"><i class="bi bi-arrow-repeat"></i> แสดง</button>
    <div class="range-presets">${presets
      .map(
        ([label, f, e]) => `<button type="button" class="btn btn-sm btn-soft" data-range="${f}|${e}">${label}</button>`
      )
      .join('')}</div>
  </form>`;
}

// ผูกฟอร์มช่วงวันที่: เปลี่ยนแล้วเรียก onRange({ from, to })
export function bindRangeForm(el, onRange) {
  const form = $('.range-form', el);
  bindForm(form, async data => onRange({ from: data.from, to: data.to }));
  form.querySelectorAll('[data-range]').forEach(b =>
    b.addEventListener('click', () => {
      const [from, to] = b.dataset.range.split('|');
      onRange({ from, to }).catch(showError);
    })
  );
}
