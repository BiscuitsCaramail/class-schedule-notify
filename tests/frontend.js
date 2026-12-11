// โหลดโมดูลหน้าเว็บ (public/js — ES modules) มาทดสอบใน Node
// - ตั้ง document / localStorage / window ปลอมไว้ก่อน (โมดูลไม่แตะ DOM ตอนโหลด แต่บางฟังก์ชันแตะตอนเรียก)
// - คัดลอก public/js ไปโฟลเดอร์ชั่วคราวที่มี package.json {"type":"module"} เพราะโปรเจคนี้เป็น CommonJS
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');

const SRC = path.join(__dirname, '..', 'public', 'js');

// Proxy ที่เรียก/อ่าน property อะไรก็ได้ คืนตัวเองเสมอ (แทน element ที่ไม่ได้สนใจในการทดสอบ)
const anything = new Proxy(function () {}, {
  get: (t, key) => (key === 'forEach' ? () => {} : key === Symbol.toPrimitive ? () => '' : anything),
  apply: () => anything
});

function installBrowserStubs(overrides = {}) {
  const store = new Map();
  Object.assign(globalThis, {
    document: {
      documentElement: { getAttribute: () => 'light', setAttribute() {} },
      querySelector: () => anything,
      querySelectorAll: () => [],
      createElement: () => anything,
      addEventListener() {}
    },
    localStorage: {
      getItem: k => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: k => store.delete(k)
    },
    window: { addEventListener() {} },
    location: { hash: '', pathname: '/' },
    history: { replaceState() {} },
    ...overrides
  });
}

let copied = null;
function copyModules() {
  if (copied) return copied;
  copied = fs.mkdtempSync(path.join(os.tmpdir(), 'class-schedule-js-'));
  fs.cpSync(SRC, copied, { recursive: true });
  fs.writeFileSync(path.join(copied, 'package.json'), '{"type":"module"}');
  process.on('exit', () => fs.rmSync(copied, { recursive: true, force: true }));
  return copied;
}

// importFrontend('components/timetable.js') -> โมดูลนั้น
async function importFrontend(relPath, stubs) {
  installBrowserStubs(stubs);
  return import(pathToFileURL(path.join(copyModules(), relPath)).href);
}

module.exports = { importFrontend };
