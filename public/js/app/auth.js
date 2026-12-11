// หน้าเข้าสู่ระบบ: เข้าสู่ระบบ / สมัครสมาชิก / ยืนยันอีเมล (OTP) และการออกจากระบบ
import { $, esc } from '../core/dom.js';
import { clean } from '../core/format.js';
import { api } from '../core/api.js';
import { toast, showError, closeModal, bindForm, confirmDialog } from '../core/ui.js';
import {
  session,
  saveSession,
  tokenExpiresAt,
  resetActivity,
  lastEmail,
  rememberLastEmail,
  forgetLastEmailOnLogout,
  remembered
} from '../core/session.js';
import { showApp } from './router.js';

export function showAuth(notice = '') {
  $('#app').hidden = true;
  $('#auth').hidden = false;
  $('#authNotice').textContent = notice;
  $('#authNotice').hidden = !notice;
  // อีเมลที่เคยเข้าสู่ระบบ -> กรอกให้ แล้วโฟกัสที่ช่องรหัสผ่านเลย
  const email = $('#loginForm [name=email]');
  if (!email.value && lastEmail()) {
    email.value = lastEmail();
    if (!$('#loginForm').hidden) $('#loginForm [name=password]').focus();
  }
}

// reason = ข้อความบอกผู้ใช้ว่าทำไมถูกออกจากระบบ (ว่าง = กดออกเอง)
// revoke = แจ้ง server ให้ยกเลิก session นี้ (token เดิมใช้ไม่ได้ทันที) — ไม่ต้องทำถ้า server ปฏิเสธ token แล้ว
export function logout(reason = '', { revoke = true } = {}) {
  const token = session?.token;
  if (revoke && token && Date.now() < tokenExpiresAt(token)) {
    // keepalive = ส่งต่อให้เสร็จแม้ผู้ใช้ปิดแท็บทันที · ไม่รอผล ส่งไม่สำเร็จก็ออกจากระบบในเครื่องตามปกติ
    fetch('/auth/logout', { method: 'POST', headers: { Authorization: 'Bearer ' + token }, keepalive: true }).catch(
      () => {}
    );
  }
  const manual = typeof reason !== 'string' || !reason;
  forgetLastEmailOnLogout({ manual, wasRemembered: remembered() });
  saveSession(null);
  // ฟอร์มเข้าสู่ระบบยังมีอีเมล/รหัสผ่านที่คนก่อนพิมพ์ค้างอยู่ (หน้าไม่ได้โหลดใหม่) — เครื่องสาธารณะคนถัดไปเห็นได้ ล้างทิ้งก่อน
  $('#loginForm').reset();
  if ($('#modal').open) closeModal();
  history.replaceState(null, '', location.pathname);
  showAuth(typeof reason === 'string' ? reason : '');
}

// ---------- ยืนยันอีเมล (OTP) ----------
// cooldown = วินาทีที่ต้องรอก่อนกด "ส่งรหัสใหม่" ได้ (server กำหนด 60 วินาทีหลังส่งรหัส)
let resendTimer = null;
function startResendCooldown(seconds) {
  const btn = $('#resendOtp');
  clearInterval(resendTimer);
  let left = Math.max(0, Math.ceil(seconds));
  const tick = () => {
    btn.disabled = left > 0;
    $('span', btn).textContent = left > 0 ? `ส่งรหัสใหม่ได้ใน ${left} วินาที` : 'ส่งรหัสใหม่';
    if (left-- <= 0) clearInterval(resendTimer);
  };
  tick();
  resendTimer = setInterval(tick, 1000);
}

// แท็บเข้าสู่ระบบ/สมัคร: active + aria-selected + tabindex (ลูกศรซ้าย-ขวาเลื่อนแท็บ ตามแบบ tablist มาตรฐาน)
function selectTab(tab) {
  document.querySelectorAll('.tab').forEach(t => {
    const on = t === tab;
    t.classList.toggle('active', on);
    t.setAttribute('aria-selected', String(on));
    t.tabIndex = on || !tab ? 0 : -1;
  });
}

// password = รหัสผ่านที่ผู้ใช้เพิ่งกรอก (ตอนสมัคร/ล็อกอิน) — มีแล้วใส่ให้และซ่อนช่อง ไม่มีให้กรอกเอง
export function showVerify(email, { notice = '', cooldown = 0, password = '' } = {}) {
  selectTab(null);
  $('#loginForm').hidden = true;
  $('#registerForm').hidden = true;
  const form = $('#verifyForm');
  form.hidden = false;
  form.elements.email.value = email;
  form.elements.code.value = '';
  form.elements.password.value = password;
  $('#verifyPasswordField').hidden = !!password;
  $('#verifyEmail').textContent = email;
  $('#verifyNotice').textContent = notice;
  $('#verifyNotice').hidden = !notice;
  startResendCooldown(cooldown);
  form.elements.code.focus();
}

function backToLogin(email = '') {
  clearInterval(resendTimer);
  document.querySelector('.tab[data-tab=login]').click();
  if (email) $('#loginForm [name=email]').value = email;
}

// ผูกฟอร์มและปุ่มทั้งหมดของหน้าเข้าสู่ระบบ (เรียกครั้งเดียวจาก main.js)
export function initAuthForms() {
  const tabs = [...document.querySelectorAll('.tab')];
  tabs.forEach(tab => {
    tab.addEventListener('click', () => {
      selectTab(tab);
      $('#loginForm').hidden = tab.dataset.tab !== 'login';
      $('#registerForm').hidden = tab.dataset.tab !== 'register';
      $('#verifyForm').hidden = true;
    });
    tab.addEventListener('keydown', e => {
      if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
      const next = tabs[(tabs.indexOf(tab) + 1) % tabs.length]; // มี 2 แท็บ: ซ้าย/ขวา = สลับ
      next.click();
      next.focus();
    });
  });

  // ยืนยันอีเมลสำเร็จ -> เข้าสู่ระบบให้เลย (มีรหัสผ่านอยู่ในฟอร์มแล้ว ไม่ต้องให้กรอกซ้ำ)
  // อาจารย์ที่ยังรออนุมัติเข้าไม่ได้ -> กลับหน้าเข้าสู่ระบบพร้อมข้อความจาก server
  bindForm($('#verifyForm'), async data => {
    let r;
    try {
      r = await api('POST', '/register/verify', {
        email: data.email,
        code: data.code.trim(),
        password: data.password
      });
    } catch (err) {
      // รหัสหมดอายุ / ผิดเกินกำหนด -> ให้กดขอรหัสใหม่ได้ทันที
      if (['OTP_EXPIRED', 'OTP_LOCKED'].includes(err.data?.code)) startResendCooldown(0);
      throw err;
    }
    $('#verifyForm').elements.password.value = '';
    const toLogin = notice => {
      backToLogin(data.email);
      showAuth(notice);
      $('#loginForm [name=password]').focus();
    };
    if (r.status !== 'active') {
      toLogin(
        'ยืนยันอีเมลสำเร็จ — บัญชีอาจารย์ต้องรอแอดมินอนุมัติก่อน ระบบจะส่งอีเมลแจ้งเมื่ออนุมัติแล้ว จึงเข้าสู่ระบบได้'
      );
      return;
    }
    try {
      const login = await api('POST', '/login', { email: data.email, password: data.password });
      saveSession({ token: login.token, user: login.user });
      rememberLastEmail(login.user, data.email.trim()); // ไม่ได้ส่ง remember -> ล้างอีเมลที่จำไว้ของคนก่อน (ถ้ามี)
    } catch (err) {
      toLogin(`ยืนยันอีเมลสำเร็จ แต่เข้าสู่ระบบอัตโนมัติไม่ได้ (${err.message}) — กรุณาเข้าสู่ระบบอีกครั้ง`);
      return;
    }
    toast('ยืนยันอีเมลสำเร็จ ยินดีต้อนรับ');
    resetActivity();
    showApp();
  });

  $('#resendOtp').addEventListener('click', async () => {
    const email = $('#verifyForm').elements.email.value;
    try {
      const r = await api('POST', '/register/resend', { email });
      toast(esc(r.message));
      startResendCooldown(60);
    } catch (err) {
      if (err.data?.retryAfter) startResendCooldown(err.data.retryAfter);
      showError(err);
    }
  });
  $('#verifyBack').addEventListener('click', () => backToLogin($('#verifyForm').elements.email.value));

  bindForm($('#loginForm'), async data => {
    try {
      const r = await api('POST', '/login', {
        email: data.email,
        password: data.password,
        remember: data.remember === 'on'
      });
      saveSession({ token: r.token, user: r.user });
      rememberLastEmail(r.user, data.email.trim()); // จำเฉพาะเมื่อ server ยืนยันว่าเป็นเครื่องที่จดจำ (ไม่ใช่แค่ติ๊กมา)
    } catch (err) {
      if (err.data?.code === 'EMAIL_NOT_VERIFIED') {
        showVerify(err.data.email || data.email, {
          notice: 'บัญชีนี้ยังไม่ได้ยืนยันอีเมล กรุณากรอกรหัสที่ได้รับ หรือกด "ส่งรหัสใหม่" ถ้ารหัสหมดอายุ',
          password: data.password
        });
        return;
      }
      throw err;
    }
    resetActivity();
    showApp();
  });

  // สมัครซ้ำด้วยอีเมลที่ยังไม่ยืนยัน = server ให้สมัครทับได้ แล้วพาไปหน้ากรอกรหัสเหมือนสมัครใหม่
  bindForm($('#registerForm'), async (data, form) => {
    const r = await api('POST', '/register', clean(data));
    form.reset();
    showVerify(r.email || data.email, { notice: r.message, cooldown: 60, password: data.password });
  });

  // ปุ่มออกอยู่ติดปุ่มอื่นบนแถบบนของมือถือ — ถามก่อน กันแตะพลาด
  $('#logout').addEventListener('click', async () => {
    if (
      await confirmDialog('ต้องเข้าสู่ระบบใหม่เมื่อจะใช้งานครั้งถัดไป', {
        title: 'ออกจากระบบ?',
        confirmText: 'ออกจากระบบ'
      })
    )
      logout();
  });

  // ปุ่มแสดง/ซ่อนรหัสผ่าน (พิมพ์บนมือถือพลาดง่าย ให้ตรวจก่อนกดได้)
  document.addEventListener('click', e => {
    const btn = e.target.closest('.pw-toggle');
    if (!btn) return;
    const input = btn.parentElement.querySelector('input');
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    btn.setAttribute('aria-pressed', String(show));
    btn.setAttribute('aria-label', show ? 'ซ่อนรหัสผ่าน' : 'แสดงรหัสผ่าน');
    btn.querySelector('i').className = `bi bi-${show ? 'eye-slash' : 'eye'}`;
  });
}
