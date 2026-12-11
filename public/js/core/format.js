// จัดรูปแบบวันที่ เวลา ตัวเลข (ไม่แตะ DOM)
import { DAYS, DAY_TH } from './constants.js';

export const dayTh = d => DAY_TH[String(d || '').toLowerCase()] || d;

export const toMin = t => {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
};

export const fmtDate = d =>
  d
    ? new Date(d + 'T00:00:00').toLocaleDateString('th-TH', {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        year: 'numeric'
      })
    : '-';

export const fmtDateTime = s =>
  s ? new Date(s.replace(' ', 'T') + 'Z').toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' }) : '';

// "วันนี้" ตามเวลาไทยเสมอ (YYYY-MM-DD) ให้ตรงกับ server (localToday) แม้เครื่องผู้ใช้ตั้งเขตเวลาอื่นไว้
export const APP_TIMEZONE = 'Asia/Bangkok';
export const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: APP_TIMEZONE });
// เวลาตอนนี้ HH:MM (เวลาไทย) — ใช้หา "คาบถัดไป"
export const nowTime = () =>
  new Date().toLocaleTimeString('sv-SE', { timeZone: APP_TIMEZONE, hour: '2-digit', minute: '2-digit' });

// ตัดช่องที่เว้นว่างออก จะได้ไม่ส่ง "" ไปที่ server
export const clean = obj => Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== ''));

// เลือกเวลาแบบ 24 ชั่วโมง (ไม่มี AM/PM) ทุก 15 นาที 06:00–22:00
export const pad2 = n => String(n).padStart(2, '0');

export const minutesToTime = m => `${pad2(Math.floor(m / 60))}:${pad2(m % 60)}`;

// สีของวิชา (c0–c7) จากชื่อ — ใช้เมื่อไม่รู้ลำดับวิชา · ตารางรายสัปดาห์ใช้ courseColors() แทน (สีไม่ซ้ำกันใน 8 วิชาแรก)
export const COURSE_COLORS = 8;
export const colorOf = s => [...String(s)].reduce((a, c) => a + c.charCodeAt(0), 0) % COURSE_COLORS;

// รหัสวิชา -> สี ตามลำดับรหัสวิชา: วิชาที่ผู้ใช้เห็นพร้อมกันได้สีต่างกัน และวิชาเดิมได้สีเดิมทุกหน้า
export function courseColors(courses) {
  const ids = [...new Set(courses.map(c => c.id))].sort((a, b) => a - b);
  return new Map(ids.map((id, i) => [id, i % COURSE_COLORS]));
}

// ---------- วันที่ ----------
export const addDays = (iso, n) => {
  const d = new Date(iso + 'T00:00:00');
  d.setDate(d.getDate() + n);
  return d.toLocaleDateString('sv-SE');
};

export const mondayOf = iso => addDays(iso, -((new Date(iso + 'T00:00:00').getDay() + 6) % 7));

export const dayOfDate = iso => DAYS[(new Date(iso + 'T00:00:00').getDay() + 6) % 7];

export const fmtShort = iso =>
  new Date(iso + 'T00:00:00').toLocaleDateString('th-TH', { day: 'numeric', month: 'short' });

// "พฤ. 22 ต.ค." (ไม่มีปี) — ตัวเลือกวันที่แบบปุ่ม
export const fmtDay = iso =>
  new Date(iso + 'T00:00:00').toLocaleDateString('th-TH', { weekday: 'short', day: 'numeric', month: 'short' });

// "วันนี้" / "พรุ่งนี้" / "พฤ. 22 ต.ค."
export const relDay = iso => (iso === today() ? 'วันนี้' : iso === addDays(today(), 1) ? 'พรุ่งนี้' : fmtDay(iso));

export const courseTime = c => `${dayTh(c.day_of_week)} ${c.start_time}–${c.end_time}`;

export const fmtNum = n => Number(n || 0).toLocaleString('th-TH');

export const pct = (n, d) => (d ? `${Math.round((n / d) * 1000) / 10}%` : '-');
