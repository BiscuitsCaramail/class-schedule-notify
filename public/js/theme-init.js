// ตั้งธีมก่อนหน้าเว็บแสดงผล (กันจอกระพริบสีขาว): ที่เลือกไว้ หรือตามเครื่อง
// เป็นสคริปต์ธรรมดา (ไม่ใช่ module) โหลดใน <head> ให้ทำงานทันที — แยกไฟล์เพราะ CSP ไม่อนุญาตสคริปต์ในหน้า HTML
(function () {
  let t = null;
  try {
    t = localStorage.getItem('theme');
  } catch {
    /* ไม่เป็นไร */
  }
  if (t !== 'light' && t !== 'dark') t = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  document.documentElement.setAttribute('data-bs-theme', t);
})();
