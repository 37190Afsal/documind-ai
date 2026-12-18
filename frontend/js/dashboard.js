import * as api from './api.js';
import {
  shell,
  $,
  esc,
  ic,
  icons,
  fmtSize,
  fmtDate,
  docTable,
  onDelete,
  onDownload,
  confirmDialog,
  toast,
  Session,
  verifySession
} from './main.js';

if (shell('dashboard', 'Dashboard')) {
  const q0 = new URLSearchParams(location.search).get('q') || '';
  const searchInput = $('#search');
  searchInput.value = q0;

  let docs = [];
  let sessions = [];
  let user = Session.getUser();
  let q = q0.trim().toLowerCase();

  searchInput.addEventListener('input', () => {
    q = searchInput.value.trim().toLowerCase();
    render();
  });

  function renderProfile() {
    if (!user) return;
    const titleEl = $('#welcomeTitle');
    const subEl = $('#welcomeSub');
    if (titleEl) titleEl.textContent = `Welcome back, ${user.full_name}!`;
    if (subEl) subEl.textContent = user.email ? `Signed in as ${user.email}` : 'Your intelligent document assistant.';
  }

  function renderStats() {
    const totalStorage = docs.reduce((sum, d) => sum + (Number(d.file_size) || 0), 0);
    const accountState = user ? (user.is_active ? 'Active' : 'Inactive') : '—';
    const items = [
      ['files', 'Total Documents', docs.length],
      ['messages-square', 'Total Conversations', sessions.length],
      ['hard-drive', 'Storage Used', fmtSize(totalStorage)],
      ['shield-check', 'Account Status', accountState]
    ];
    $('#stats').innerHTML = items
      .map(
        ([iconName, label, value]) =>
          `<div class="glass stat"><span class="fi">${ic(iconName)}</span><div><small>${esc(label)}</small><strong>${esc(value)}</strong></div></div>`
      )
      .join('');
    icons();
  }

  function render() {
    const docMap = Object.fromEntries(docs.map(d => [d.id, d.filename]));

    let docList = docs
      .slice()
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
      .filter(d => (d.filename || '').toLowerCase().includes(q));
    if (!q) docList = docList.slice(0, 5);

    let convList = sessions
      .slice()
      .sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at))
      .filter(c => ((c.title || '') + ' ' + (docMap[c.document_id] || '')).toLowerCase().includes(q));
    if (!q) convList = convList.slice(0, 5);

    $('#docs').innerHTML = docTable(docList);
    $('#convs').innerHTML = convList.length
      ? `<ul class="list">${convList
          .map(
            c =>
              `<li><div><strong>${esc(c.title)}</strong><small>${esc(docMap[c.document_id] || 'Deleted document')} · ${fmtDate(
                c.updated_at
              )}</small></div><div class="row"><a class="btn" href="chat.html?c=${encodeURIComponent(
                c.id
              )}">Open</a><button type="button" class="icon-btn" data-del-conv="${esc(c.id)}" aria-label="Delete conversation ${esc(
                c.title
              )}">${ic('trash-2')}</button></div></li>`
          )
          .join('')}</ul>`
      : `<div class="empty">${ic('message-square')}<p>No conversations found.</p><a class="btn btn-p" href="chat.html?new=1">Start a new chat</a></div>`;
    icons();
  }

  async function load() {
    try {
      const [me, docRes, sessionRes] = await Promise.all([
        verifySession(),
        api.getDocuments(),
        api.getChatSessions()
      ]);
      user = me;
      Session.setUser(me);
      docs = Array.isArray(docRes) ? docRes : [];
      sessions = Array.isArray(sessionRes) ? sessionRes : [];
      renderProfile();
      renderStats();
      render();
    } catch (err) {
      const msg = err.message || 'Unable to load dashboard data.';
      toast(msg, 'error');
      $('#docs').innerHTML = `<div class="empty">${ic('alert-circle')}<p>${esc(msg)}</p></div>`;
      $('#convs').innerHTML = `<div class="empty">${ic('alert-circle')}<p>${esc(msg)}</p></div>`;
      icons();
    }
  }

  onDownload($('#docs'));
  onDelete($('#docs'), async id => {
    await api.deleteDocument(id);
    toast('Document deleted', 'success');
    await load();
  });

  $('#convs').addEventListener('click', async e => {
    const btn = e.target.closest('[data-del-conv]');
    if (!btn) return;
    if (
      await confirmDialog(
        'Delete conversation',
        'This permanently deletes this conversation and all its messages.'
      )
    ) {
      try {
        await api.deleteChatSession(btn.dataset.delConv);
        toast('Conversation deleted', 'success');
        await load();
      } catch (err) {
        toast(err.message || 'Failed to delete conversation.', 'error');
      }
    }
  });

  $('#genSummary').addEventListener('click', () => {
    const doc = docs[0];
    if (!doc) return toast('Upload a PDF first.', 'error');
    location.href = `chat.html?doc=${encodeURIComponent(doc.id)}&new=1&ask=summary`;
  });

  renderProfile();
  load();
}
