// ตัวช่วย DOM: เลือก element และ escape ข้อความก่อนใส่ HTML

// ================= helpers =================
export const $ = (sel, root = document) => root.querySelector(sel);

export const esc = s =>
  String(s ?? '').replace(
    /[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  );
