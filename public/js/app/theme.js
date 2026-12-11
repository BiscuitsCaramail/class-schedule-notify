// ธีมมืด / สว่าง
// ธีมตั้งไว้แล้วตั้งแต่ <head> (js/theme-init.js) กันหน้าจอกะพริบ — ตรงนี้แค่สลับ + จำค่า + เปลี่ยนไอคอนปุ่ม
const currentTheme = () => (document.documentElement.getAttribute('data-bs-theme') === 'dark' ? 'dark' : 'light');

function applyTheme(theme, remember = false) {
  document.documentElement.setAttribute('data-bs-theme', theme);
  if (remember) {
    try {
      localStorage.setItem('theme', theme);
    } catch {
      /* ไม่เป็นไร */
    }
  }
  document.querySelectorAll('[data-theme-toggle]').forEach(btn => {
    btn.innerHTML = `<i class="bi bi-${theme === 'dark' ? 'sun' : 'moon-stars'}"></i>`;
    btn.title = theme === 'dark' ? 'เปลี่ยนเป็นธีมสว่าง' : 'เปลี่ยนเป็นธีมมืด';
  });
}

// เรียกครั้งเดียวจาก main.js
export function initTheme() {
  document
    .querySelectorAll('[data-theme-toggle]')
    .forEach(btn =>
      btn.addEventListener('click', () => applyTheme(currentTheme() === 'dark' ? 'light' : 'dark', true))
    );
  // ยังไม่เคยเลือกเอง -> เปลี่ยนตามเครื่องเมื่อเครื่องเปลี่ยนโหมด
  window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', e => {
    let saved = null;
    try {
      saved = localStorage.getItem('theme');
    } catch {
      /* ไม่เป็นไร */
    }
    if (!saved) applyTheme(e.matches ? 'dark' : 'light');
  });
  applyTheme(currentTheme());
}
