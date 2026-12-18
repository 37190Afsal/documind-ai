import * as api from './api.js';
import { $, esc, setupCommon, modal, toast, Session } from './main.js';

setupCommon();

const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const setErr = (id, msg) => {
  const input = $('#' + id);
  const errEl = $('#' + id + 'Err');
  if (errEl) errEl.textContent = msg || '';
  if (input) {
    input.classList.toggle('invalid', !!msg);
    input.setAttribute('aria-invalid', String(!!msg));
  }
  return !msg;
};

const busy = (btn, on, label) => {
  btn.disabled = on;
  btn.textContent = on ? 'Please wait…' : label;
};

// Verify existing token before redirecting away from auth pages
(async function checkExistingSession() {
  const params = new URLSearchParams(location.search);
  if (params.get('expired') === '1') {
    toast('Your session has expired. Please log in again.', 'error');
    history.replaceState(null, '', location.pathname);
  }

  if (!Session.is()) return;

  try {
    const user = await api.getMe({ redirectOn401: false });
    Session.setUser(user);
    location.replace('dashboard.html');
  } catch (err) {
    if (err.status === 401 || err.status === 403) {
      Session.off();
    }
  }
})();

$('#google')?.addEventListener('click', () => {
  toast('Google sign-in is currently unavailable. Please log in with email and password.', 'info');
});

$('#forgot')?.addEventListener('click', e => {
  e.preventDefault();
  modal({
    title: 'Password reset unavailable',
    body: `<p>${esc('Self-service password reset is not yet supported by the server. Please contact your administrator if you need help accessing your account.')}</p>`
  });
});

$('#terms')?.addEventListener('click', e => {
  e.preventDefault();
  modal({
    title: 'Terms and conditions',
    body: '<p>By creating a DocuMind AI account, you agree to upload only documents you are authorized to process and store.</p>'
  });
});

$('#loginForm')?.addEventListener('submit', async e => {
  e.preventDefault();
  const email = $('#email').value.trim();
  const pw = $('#password').value;

  const ok = [
    setErr('email', !email ? 'Enter your email.' : !emailRe.test(email) ? 'Enter a valid email address.' : ''),
    setErr('password', !pw ? 'Enter your password.' : '')
  ].every(Boolean);
  if (!ok) return;

  const btn = $('#submit');
  busy(btn, true, 'Log in');
  try {
    const res = await api.login({ email, password: pw });
    const remember = Boolean($('#remember')?.checked);
    Session.setAuth(res.access_token, res.user, remember);
    location.href = 'dashboard.html';
  } catch (err) {
    const msg = err.message || 'Unable to log in. Please try again.';
    if (err.status === 401) {
      setErr('password', msg);
    } else if (err.status === 403) {
      setErr('email', msg);
    }
    toast(msg, 'error');
    busy(btn, false, 'Log in');
  }
});

const score = p =>
  (p.length >= 8 ? 1 : 0) +
  (/[a-z]/.test(p) && /[A-Z]/.test(p) ? 1 : 0) +
  (/\d/.test(p) ? 1 : 0) +
  (/[^A-Za-z0-9]/.test(p) ? 1 : 0);

$('#signupForm')?.addEventListener('input', e => {
  if (e.target.id === 'password') {
    const val = e.target.value;
    const s = score(val);
    const el = $('#strength');
    el.className = 'strength s' + Math.min(3, Math.max(1, s));
    el.textContent = val ? ['Weak', 'Weak', 'Fair', 'Strong', 'Strong'][s] + ' password' : '';
  }
});

$('#signupForm')?.addEventListener('submit', async e => {
  e.preventDefault();
  const name = $('#name').value.trim();
  const email = $('#email').value.trim();
  const pw = $('#password').value;
  const cf = $('#confirm').value;
  const agree = $('#agree');

  const ok = [
    setErr('name', name.length < 2 ? 'Enter your full name (at least 2 characters).' : name.length > 80 ? 'Full name must be 80 characters or fewer.' : ''),
    setErr('email', !emailRe.test(email) ? 'Enter a valid email address.' : ''),
    setErr(
      'password',
      pw.length < 8 || pw.length > 128 || !/[A-Za-z]/.test(pw) || !/\d/.test(pw)
        ? 'Use 8–128 characters with letters and numbers.'
        : ''
    ),
    setErr('confirm', cf !== pw ? 'Passwords do not match.' : '')
  ].every(Boolean);

  $('#agreeErr').textContent = agree.checked ? '' : 'Accept the terms to continue.';
  if (!ok || !agree.checked) return;

  const btn = $('#submit');
  busy(btn, true, 'Create account');
  try {
    await api.signup({ full_name: name, email, password: pw });
    const loginRes = await api.login({ email, password: pw });
    Session.setAuth(loginRes.access_token, loginRes.user, true);
    location.href = 'dashboard.html';
  } catch (err) {
    const msg = err.message || 'Unable to create account. Please try again.';
    if (err.status === 409) {
      setErr('email', msg);
    }
    toast(msg, 'error');
    busy(btn, false, 'Create account');
  }
});
