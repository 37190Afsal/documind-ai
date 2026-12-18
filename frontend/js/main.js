import { Store, Session } from './storage.js';
import * as api from './api.js';

export { Store, Session };
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const esc = s =>
  String(s ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[c]));

export const ic = n => `<i data-lucide="${n}"></i>`;
export const icons = () => window.lucide && window.lucide.createIcons();
export const fmtSize = b => {
  const n = Number(b) || 0;
  return n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(1) + ' KB' : (n / 1048576).toFixed(1) + ' MB';
};
export const fmtDate = d => {
  const dt = new Date(d);
  return Number.isNaN(dt.getTime()) ? '—' : dt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
};
export const fmtTime = d => {
  const dt = new Date(d);
  return Number.isNaN(dt.getTime()) ? '' : dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
};

export function applyTheme() {
  const t = (Store.get('settings', {}) || {}).theme || 'dark';
  document.documentElement.dataset.theme =
    t === 'system' ? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : t;
}
applyTheme();

export function toast(msg, type = 'info') {
  let c = $('.toasts');
  if (!c) {
    c = document.createElement('div');
    c.className = 'toasts';
    c.setAttribute('aria-live', 'polite');
    document.body.append(c);
  }
  const t = document.createElement('div');
  t.className = 'toast ' + type;
  t.textContent = msg;
  c.append(t);
  setTimeout(() => t.remove(), 3600);
}

export function modal({ title, body, actions = [{ label: 'Close', cls: 'btn-g', value: 'close' }] }) {
  return new Promise(res => {
    const prev = document.activeElement;
    const b = document.createElement('div');
    b.className = 'modal-back';
    b.innerHTML = `<div class="modal glass" role="dialog" aria-modal="true" aria-labelledby="mt"><h2 id="mt">${esc(title)}</h2><div class="modal-body">${body}</div><div class="modal-actions">${actions
      .map((a, i) => `<button type="button" class="btn ${a.cls || 'btn-g'}" data-i="${i}">${esc(a.label)}</button>`)
      .join('')}</div></div>`;
    document.body.append(b);
    const close = action => {
      const data = {};
      $$('input', b).forEach(i => {
        data[i.name || i.id] = i.value;
      });
      b.remove();
      document.removeEventListener('keydown', kd);
      prev && prev.focus && prev.focus();
      res({ action, data });
    };
    const kd = e => {
      if (e.key === 'Escape') return close(null);
      if (e.key === 'Tab') {
        const f = $$('button,input,a[href]', b);
        const a = f[0];
        const z = f[f.length - 1];
        if (e.shiftKey && document.activeElement === a) {
          e.preventDefault();
          z.focus();
        } else if (!e.shiftKey && document.activeElement === z) {
          e.preventDefault();
          a.focus();
        }
      }
    };
    document.addEventListener('keydown', kd);
    b.addEventListener('click', e => {
      if (e.target === b) close(null);
      const btn = e.target.closest('[data-i]');
      if (btn) close(actions[+btn.dataset.i].value);
    });
    (b.querySelector('input') || b.querySelector('.btn-p,.btn-d') || b.querySelector('button')).focus();
  });
}

export const confirmDialog = (title, msg, label = 'Delete') =>
  modal({
    title,
    body: `<p>${esc(msg)}</p>`,
    actions: [
      { label: 'Cancel', value: 'no' },
      { label, cls: 'btn-d', value: 'yes' }
    ]
  }).then(r => r.action === 'yes');

export function statusBadge(status) {
  const s = String(status || '').toLowerCase();
  if (s === 'uploaded') return '<span class="badge ok">Uploaded</span>';
  if (s === 'ready' || s === 'completed') return '<span class="badge ok">Ready</span>';
  if (s === 'pending' || s === 'processing') return '<span class="badge pending">Processing</span>';
  return `<span class="badge">${esc(status || 'Unknown')}</span>`;
}

export function docTable(docs) {
  if (!docs.length) {
    return `<div class="empty">${ic('inbox')}<p>No documents found.</p><a class="btn btn-p" href="upload.html">Upload a PDF</a></div>`;
  }
  return `<table><thead><tr><th>Document</th><th>Uploaded</th><th>Size</th><th>Status</th><th><span class="sr">Actions</span></th></tr></thead><tbody>${docs
    .map(d => {
      const id = esc(d.id);
      const name = esc(d.filename);
      return `<tr>
<td class="name" data-label="Document"><div class="nm"><span class="fi">${ic('file-text')}</span><a href="chat.html?doc=${encodeURIComponent(d.id)}">${name}</a></div></td>
<td data-label="Uploaded">${fmtDate(d.created_at)}</td><td data-label="Size">${fmtSize(d.file_size)}</td><td data-label="Status">${statusBadge(d.status)}</td>
<td class="act"><div class="menu-wrap"><button type="button" class="icon-btn" data-menu aria-haspopup="true" aria-expanded="false" aria-label="Actions for ${name}">${ic('more-vertical')}</button>
<div class="menu glass"><a class="menu-item" href="chat.html?doc=${encodeURIComponent(d.id)}">${ic('message-square')} Open and chat</a><button type="button" class="menu-item" data-download="${id}" data-filename="${name}">${ic('download')} Download PDF</button><button type="button" class="menu-item danger" data-del="${id}">${ic('trash-2')} Delete</button></div></div></td></tr>`;
    })
    .join('')}</tbody></table>`;
}

export function onDelete(root, fn) {
  root.addEventListener('click', async e => {
    const b = e.target.closest('[data-del]');
    if (!b) return;
    if (
      await confirmDialog(
        'Delete document',
        'This permanently deletes the PDF and its indexed text chunks from your account.'
      )
    ) {
      try {
        await fn(b.dataset.del);
      } catch (err) {
        toast(err.message || 'Failed to delete document.', 'error');
      }
    }
  });
}

export function onDownload(root) {
  root.addEventListener('click', async e => {
    const b = e.target.closest('[data-download]');
    if (!b) return;
    const id = b.dataset.download;
    const fallbackName = b.dataset.filename || 'document.pdf';
    b.disabled = true;
    try {
      const { blob, filename } = await api.downloadDocument(id);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fallbackName || filename;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      toast(err.message || 'Failed to download PDF.', 'error');
    } finally {
      b.disabled = false;
    }
  });
}

export function setupCommon() {
  applyTheme();
  document.addEventListener('click', e => {
    const pw = e.target.closest('.pw-toggle');
    if (pw) {
      const i = document.getElementById(pw.dataset.target);
      const show = i.type === 'password';
      i.type = show ? 'text' : 'password';
      pw.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
      pw.innerHTML = ic(show ? 'eye-off' : 'eye');
      icons();
      return;
    }
    const mb = e.target.closest('[data-menu]');
    $$('.menu.open').forEach(m => {
      if (!mb || m !== mb.nextElementSibling) {
        m.classList.remove('open');
        m.previousElementSibling?.setAttribute('aria-expanded', 'false');
        m.closest('.card')?.classList.remove('menu-active');
      }
    });
    if (mb) {
      const m = mb.nextElementSibling;
      m.classList.toggle('open');
      const isOpen = m.classList.contains('open');
      mb.setAttribute('aria-expanded', String(isOpen));
      m.closest('.card')?.classList.toggle('menu-active', isOpen);
    }
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      $$('.menu.open').forEach(m => {
        m.classList.remove('open');
        m.previousElementSibling?.setAttribute('aria-expanded', 'false');
        m.closest('.card')?.classList.remove('menu-active');
      });
    }
  });
  icons();
}

function getInitials(name) {
  const parts = String(name || 'U')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  return (parts.map(w => w[0]).slice(0, 2).join('') || 'U').toUpperCase();
}

function renderProfileInShell(user) {
  const name = user?.full_name || 'Account';
  const email = user?.email || '';
  const ini = getInitials(name);
  const nameEl = $('#shellUserName');
  const emailEl = $('#shellUserEmail');
  const avSide = $('#shellAvatar');
  const avTop = $('#topAvatar');
  const notifUser = $('#notifUser');
  if (nameEl) nameEl.textContent = name;
  if (emailEl) emailEl.textContent = email;
  if (avSide) avSide.textContent = ini;
  if (avTop) avTop.textContent = ini;
  if (notifUser) notifUser.textContent = email ? `Signed in as ${email}` : 'Session active';
}

let sessionMePromise = null;

export function verifySession() {
  if (!sessionMePromise) {
    sessionMePromise = api.getMe().then(user => {
      Session.setUser(user);
      renderProfileInShell(user);
      return user;
    });
  }
  return sessionMePromise;
}

// Builds sidebar + top bar. Returns false (and redirects) when not signed in.
export function shell(active, title) {
  if (!Session.is()) {
    location.replace('login.html');
    return false;
  }

  const u = Session.getUser() || { full_name: 'Account', email: '' };
  const ini = getInitials(u.full_name);
  const nav = [
    ['dashboard', 'Dashboard', 'layout-dashboard', 'dashboard.html'],
    ['docs', 'My Documents', 'file-text', 'upload.html'],
    ['chat', 'AI Chat', 'message-square', 'chat.html'],
    ['recent', 'Recent Conversations', 'history', 'dashboard.html#conversations'],
    ['settings', 'Settings', 'settings', 'settings.html']
  ];

  document.body.insertAdjacentHTML(
    'afterbegin',
    `<div class="backdrop" id="backdrop"></div>
<aside class="sidebar" id="sidebar" aria-label="Main navigation"><div class="brand">${ic('file-search')}<span>DocuMind AI</span></div>
<nav>${nav
      .map(
        ([k, l, i, h]) =>
          `<a href="${h}" class="nav-link${k === active ? ' active' : ''}"${k === active ? ' aria-current="page"' : ''}>${ic(i)}<span>${l}</span></a>`
      )
      .join('')}</nav>
<div><div class="profile"><div class="avatar" id="shellAvatar">${esc(ini)}</div><div><strong id="shellUserName">${esc(u.full_name)}</strong><small id="shellUserEmail">${esc(u.email)}</small></div></div><button type="button" class="btn btn-g block" data-logout>${ic('log-out')} Logout</button></div></aside>`
  );

  $('main').insertAdjacentHTML(
    'afterbegin',
    `<header class="topbar"><button type="button" class="icon-btn menu-toggle" id="menuBtn" aria-label="Open menu" aria-controls="sidebar" aria-expanded="false">${ic('menu')}</button><h1>${esc(title)}</h1>
<form class="search" id="searchForm" role="search">${ic('search')}<input id="search" type="search" placeholder="Search documents and chats" aria-label="Search documents and chats"></form>
<div class="menu-wrap"><button type="button" class="icon-btn" data-menu aria-haspopup="true" aria-expanded="false" aria-label="Notifications">${ic('bell')}<span class="dot"></span></button><div class="menu glass notif"><p>Connected to DocuMind AI API</p><p id="notifUser">${u.email ? `Signed in as ${esc(u.email)}` : 'Session active'}</p></div></div>
<div class="menu-wrap"><button type="button" class="avatar-btn" id="topAvatar" data-menu aria-haspopup="true" aria-expanded="false" aria-label="Profile menu">${esc(ini)}</button><div class="menu glass"><a class="menu-item" href="settings.html">${ic('settings')} Settings</a><button type="button" class="menu-item" data-logout>${ic('log-out')} Logout</button></div></div></header>`
  );

  const sb = $('#sidebar');
  const bd = $('#backdrop');
  const mb = $('#menuBtn');
  const tog = o => {
    sb.classList.toggle('open', o);
    bd.classList.toggle('show', o);
    mb.setAttribute('aria-expanded', String(o));
  };
  mb.addEventListener('click', () => tog(!sb.classList.contains('open')));
  bd.addEventListener('click', () => tog(false));
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') tog(false);
  });
  $$('[data-logout]').forEach(b =>
    b.addEventListener('click', () => {
      Session.off();
      location.href = 'login.html';
    })
  );
  $('#searchForm').addEventListener('submit', e => {
    e.preventDefault();
    if (!/dashboard\.html$/.test(location.pathname)) {
      const v = $('#search').value.trim();
      location.href = 'dashboard.html' + (v ? '?q=' + encodeURIComponent(v) : '');
    }
  });

  setupCommon();

  // Validate session with /api/auth/me in the background
  verifySession().catch(() => {
    /* 401 redirect is handled centrally in api.js; network errors stay non-fatal here */
  });

  return true;
}
