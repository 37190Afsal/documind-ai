import * as api from './api.js';
import { shell, $, $$, esc, ic, icons, fmtDate, fmtTime, toast, confirmDialog } from './main.js';

const WELCOME = "Hello! I'm your AI document assistant. Ask me anything about your uploaded PDF.";
const TYPING =
  '<div class="msg ai typing" id="typing" aria-label="Assistant is typing"><div class="bub"><span></span><span></span><span></span></div></div>';

if (shell('chat', 'AI Chat')) {
  init();
}

async function init() {
  const lib = window.pdfjsLib;
  if (lib) {
    lib.GlobalWorkerOptions.workerSrc =
      'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
  }

  const params = new URLSearchParams(location.search);
  const inp = $('#inp');
  const msgsEl = $('#msgs');
  const pgIn = $('#pg');
  const cv = $('#cv');
  const scrollEl = $('#pdfScroll');

  let docs = [];
  let sessions = [];
  let activeDoc = null;
  let activeSession = null;
  let activeSessionId = null;
  let messages = []; // Array of { role: 'user'|'ai', text, sources?, ts, isError? }
  let pdf = null;
  let page = 1;
  let scale = 1;
  let fit1 = 1;
  let renderTask = null;
  let busy = false;
  let welcomeTs = Date.now();

  try {
    const [docRes, sessionRes] = await Promise.all([api.getDocuments(), api.getChatSessions()]);
    docs = Array.isArray(docRes) ? docRes : [];
    sessions = Array.isArray(sessionRes) ? sessionRes : [];
  } catch (err) {
    toast(err.message || 'Unable to load chat workspace.', 'error');
    $('#layout').innerHTML = `<div class="empty glass" style="grid-column:1/-1">${ic('alert-circle')}<p>${esc(
      err.message || 'Unable to connect to the server.'
    )}</p><a class="btn btn-p" href="dashboard.html">Back to Dashboard</a></div>`;
    $('.chat-tabs')?.remove();
    icons();
    return;
  }

  if (!docs.length && !sessions.length) {
    $('#layout').innerHTML = `<div class="empty glass" style="grid-column:1/-1">${ic(
      'file-text'
    )}<p>Upload a PDF to start chatting.</p><a class="btn btn-p" href="upload.html">Upload PDF</a></div>`;
    $('.chat-tabs')?.remove();
    icons();
    return;
  }

  function populateDocSelect() {
    if (!docs.length) {
      $('#docSel').innerHTML = '<option value="">No uploaded PDFs available</option>';
      $('#docSel').disabled = true;
      return;
    }
    $('#docSel').disabled = false;
    $('#docSel').innerHTML = docs.map(d => `<option value="${esc(d.id)}">${esc(d.filename)}</option>`).join('');
  }
  populateDocSelect();

  const latestSessionForDoc = docId =>
    sessions
      .filter(s => s.document_id === docId)
      .sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at))[0] || null;

  function renderSources(sources) {
    if (!Array.isArray(sources) || !sources.length) return '';
    const items = sources
      .map(s => {
        const pct = Math.round((Number(s.similarity) || 0) * 100);
        return `<span class="src-chip">Chunk ${esc(s.chunk_index)} – Similarity: ${pct}%</span>`;
      })
      .join('');
    return `<div class="sources"><span class="src-label">Sources:</span><div class="src-list">${items}</div></div>`;
  }

  function bubble(m) {
    const timeIso = new Date(m.ts || Date.now()).toISOString();
    const timeLabel = fmtTime(m.ts || Date.now());
    const errCls = m.isError ? ' err-bub' : '';
    const srcHtml = m.role === 'ai' ? renderSources(m.sources) : '';
    return `<div class="msg ${m.role}"><div class="bub${errCls}">${esc(m.text)}${srcHtml}</div>${
      timeLabel ? `<time datetime="${esc(timeIso)}">${esc(timeLabel)}</time>` : ''
    }</div>`;
  }

  const down = () => {
    msgsEl.scrollTop = msgsEl.scrollHeight;
  };

  const size = () => {
    inp.style.height = 'auto';
    inp.style.height = Math.min(inp.scrollHeight, 120) + 'px';
  };

  function updateComposerAvailability() {
    const canAsk = Boolean(activeDoc) && !busy;
    inp.disabled = !activeDoc;
    $('#send').disabled = !canAsk;
    inp.placeholder = activeDoc
      ? 'Ask about this PDF…'
      : 'Original PDF was deleted. Start a new chat with an uploaded PDF.';
    $$('#chips .chip').forEach(c => {
      c.disabled = !canAsk;
    });
    $('#dlPdf').disabled = !activeDoc;
  }

  function renderChat() {
    $('#convTitle').textContent = activeSession ? activeSession.title : 'New conversation';
    $('#docName').textContent = activeDoc ? activeDoc.filename : 'Deleted document';
    const welcomeMsg = { role: 'ai', text: WELCOME, ts: welcomeTs };
    msgsEl.innerHTML = bubble(welcomeMsg) + messages.map(bubble).join('');
    $('.chat-pane').classList.remove('show-hist');
    updateComposerAvailability();
    down();
  }

  function renderHistoryList() {
    const docMap = Object.fromEntries(docs.map(d => [d.id, d.filename]));
    const sorted = sessions.slice().sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at));
    $('#hist').innerHTML = sorted.length
      ? sorted
          .map(
            s => `<div class="hist-row"><button type="button" class="hist-item${
              s.id === activeSessionId ? ' on' : ''
            }" data-c="${esc(s.id)}"><strong>${esc(s.title)}</strong><small>${esc(
              docMap[s.document_id] || 'Deleted document'
            )} · ${fmtDate(s.updated_at)}</small></button><button type="button" class="icon-btn" data-del-session="${esc(
              s.id
            )}" aria-label="Delete conversation ${esc(s.title)}">${ic('trash-2')}</button></div>`
          )
          .join('')
      : '<p class="mu">No previous conversations yet.</p>';
    icons();
  }

  async function loadPdf(doc) {
    pdf = null;
    cv.style.display = 'none';
    $('#pgN').textContent = '–';
    if (!doc) {
      $('#pdfMsg').textContent = 'The PDF for this conversation was deleted.';
      return;
    }
    $('#pdfMsg').textContent = 'Loading PDF…';
    try {
      if (!lib) throw new Error('PDF viewer library not loaded.');
      const { blob } = await api.downloadDocument(doc.id);
      const buffer = await blob.arrayBuffer();
      pdf = await lib.getDocument({ data: buffer }).promise;
      $('#pgN').textContent = pdf.numPages;
      pgIn.max = pdf.numPages;
      page = 1;
      $('#pdfMsg').textContent = '';
      cv.style.display = '';
      await fit();
    } catch (err) {
      $('#pdfMsg').textContent = err?.message || 'Unable to load PDF preview.';
      $('#pgN').textContent = '–';
    }
  }

  async function fit() {
    if (!pdf) return;
    const viewport = (await pdf.getPage(1)).getViewport({ scale: 1 });
    fit1 = Math.max(0.4, Math.min(2.2, ((scrollEl.clientWidth || 320) - 24) / viewport.width));
    scale = fit1;
    await renderPdfPage();
  }

  async function renderPdfPage() {
    if (!pdf) return;
    const p = await pdf.getPage(page);
    const vp = p.getViewport({ scale });
    const r = window.devicePixelRatio || 1;
    cv.width = vp.width * r;
    cv.height = vp.height * r;
    cv.style.width = vp.width + 'px';
    cv.style.height = vp.height + 'px';
    if (renderTask) {
      try {
        renderTask.cancel();
      } catch {
        /* ignore */
      }
    }
    renderTask = p.render({
      canvasContext: cv.getContext('2d'),
      viewport: vp,
      transform: r !== 1 ? [r, 0, 0, r, 0, 0] : null
    });
    try {
      await renderTask.promise;
    } catch {
      return;
    }
    pgIn.value = page;
    $('#prev').disabled = page <= 1;
    $('#next').disabled = page >= pdf.numPages;
    $('#zoom').textContent = Math.round((scale / fit1) * 100) + '%';
  }

  const go = n => {
    if (pdf) {
      page = Math.max(1, Math.min(pdf.numPages, n || 1));
      renderPdfPage();
    }
  };
  const zoom = k => {
    scale = Math.min(fit1 * 3, Math.max(fit1 * 0.5, scale * k));
    renderPdfPage();
  };

  async function setState(doc, session) {
    const docChanged = (!activeDoc && doc) || (activeDoc && !doc) || activeDoc?.id !== doc?.id;
    activeDoc = doc || null;
    activeSession = session || null;
    activeSessionId = session ? session.id : null;

    if (activeDoc) {
      $('#docSel').value = activeDoc.id;
    }

    if (activeSessionId) {
      try {
        const hist = await api.getChatHistory(activeSessionId);
        const turns = Array.isArray(hist?.messages) ? hist.messages : [];
        messages = [];
        for (const m of turns) {
          messages.push({ role: 'user', text: m.question, ts: m.created_at });
          messages.push({
            role: 'ai',
            text: m.answer,
            sources: m.sources || [],
            ts: m.created_at
          });
        }
      } catch (err) {
        messages = [];
        toast(err.message || 'Unable to load conversation history.', 'error');
      }
    } else {
      welcomeTs = Date.now();
      messages = [];
    }

    renderChat();
    if (docChanged) {
      await loadPdf(activeDoc);
    }
  }

  async function send(text) {
    const clean = (text || '').trim();
    if (!clean || busy || !activeDoc) return;

    busy = true;
    updateComposerAvailability();
    inp.value = '';
    size();

    const userMsg = { role: 'user', text: clean, ts: Date.now() };
    messages.push(userMsg);
    msgsEl.insertAdjacentHTML('beforeend', bubble(userMsg) + TYPING);
    down();

    let streamMsgEl = null;
    let streamTextNode = null;
    let streamBubbleEl = null;

    const ensureStreamBubble = () => {
      if (streamMsgEl) return;
      $('#typing')?.remove();
      streamMsgEl = document.createElement('div');
      streamMsgEl.className = 'msg ai';
      streamBubbleEl = document.createElement('div');
      streamBubbleEl.className = 'bub';
      streamTextNode = document.createTextNode('');
      streamBubbleEl.appendChild(streamTextNode);
      const timeEl = document.createElement('time');
      const nowIso = new Date().toISOString();
      timeEl.setAttribute('datetime', nowIso);
      timeEl.textContent = fmtTime(nowIso);
      streamMsgEl.append(streamBubbleEl, timeEl);
      msgsEl.appendChild(streamMsgEl);
    };

    try {
      const res = await api.askQuestionStream({
        document_id: activeDoc.id,
        question: clean,
        session_id: activeSessionId,
        onMeta: meta => {
          if (meta?.session_id) {
            activeSessionId = meta.session_id;
          }
        },
        onDelta: (_piece, fullText) => {
          ensureStreamBubble();
          streamTextNode.nodeValue = fullText;
          down();
        }
      });

      activeSessionId = res.session_id;
      const sources = res.sources || [];
      ensureStreamBubble();
      streamTextNode.nodeValue = res.answer;
      const srcHtml = renderSources(sources);
      if (srcHtml) {
        streamBubbleEl.insertAdjacentHTML('beforeend', srcHtml);
      }

      messages.push({
        role: 'ai',
        text: res.answer,
        sources,
        ts: Date.now()
      });

      try {
        sessions = await api.getChatSessions();
      } catch {
        /* keep existing list if refresh fails */
      }
      activeSession = sessions.find(s => s.id === activeSessionId) || {
        id: activeSessionId,
        document_id: activeDoc.id,
        title: clean.slice(0, 60)
      };
      $('#convTitle').textContent = activeSession.title;
    } catch (err) {
      $('#typing')?.remove();
      const errText = err.message || 'Failed to generate answer. Please try again.';
      if (streamBubbleEl && streamTextNode?.nodeValue) {
        streamBubbleEl.classList.add('err-bub');
        const note = document.createElement('div');
        note.className = 'sources';
        note.textContent = `[Stream interrupted: ${errText}]`;
        streamBubbleEl.appendChild(note);
        messages.push({
          role: 'ai',
          text: streamTextNode.nodeValue,
          ts: Date.now(),
          isError: true
        });
      } else {
        streamMsgEl?.remove();
        const errMsg = { role: 'ai', text: errText, ts: Date.now(), isError: true };
        messages.push(errMsg);
        msgsEl.insertAdjacentHTML('beforeend', bubble(errMsg));
      }
      toast(errText, 'error');
    } finally {
      busy = false;
      updateComposerAvailability();
      down();
    }
  }

  // Event listeners
  $('#prev').addEventListener('click', () => go(page - 1));
  $('#next').addEventListener('click', () => go(page + 1));
  pgIn.addEventListener('change', () => go(+pgIn.value));
  $('#zin').addEventListener('click', () => zoom(1.2));
  $('#zout').addEventListener('click', () => zoom(1 / 1.2));
  $('#dlPdf').addEventListener('click', async () => {
    if (!activeDoc) return;
    try {
      const { blob, filename } = await api.downloadDocument(activeDoc.id);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = activeDoc.filename || filename;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      toast(err.message || 'Download failed.', 'error');
    }
  });

  $('#docSel').addEventListener('change', e => {
    const selected = docs.find(d => d.id === e.target.value);
    if (!selected) return;
    setState(selected, latestSessionForDoc(selected.id));
  });

  $('#form').addEventListener('submit', e => {
    e.preventDefault();
    send(inp.value);
  });
  inp.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      send(inp.value);
    }
  });
  inp.addEventListener('input', size);

  $('#chips').addEventListener('click', e => {
    const c = e.target.closest('[data-q]');
    if (c && !busy && activeDoc) send(c.dataset.q);
  });

  $('#newBtn').addEventListener('click', () => {
    const targetDoc = activeDoc || docs[0] || null;
    if (!targetDoc) {
      toast('Upload a PDF first to start a new conversation.', 'error');
      return;
    }
    setState(targetDoc, null);
    inp.focus();
  });

  $('#clearBtn').addEventListener('click', async () => {
    if (!activeSessionId) {
      if (messages.length) {
        messages = [];
        renderChat();
      } else {
        toast('No saved conversation to delete.', 'info');
      }
      return;
    }
    if (
      await confirmDialog(
        'Delete conversation',
        'This permanently deletes this conversation and all its messages.'
      )
    ) {
      try {
        await api.deleteChatSession(activeSessionId);
        sessions = sessions.filter(s => s.id !== activeSessionId);
        toast('Conversation deleted', 'success');
        await setState(activeDoc || docs[0] || null, null);
      } catch (err) {
        toast(err.message || 'Failed to delete conversation.', 'error');
      }
    }
  });

  $('#histBtn').addEventListener('click', () => {
    const pane = $('.chat-pane');
    const open = !pane.classList.contains('show-hist');
    pane.classList.toggle('show-hist', open);
    if (!open) return down();
    renderHistoryList();
  });

  $('#hist').addEventListener('click', async e => {
    const delBtn = e.target.closest('[data-del-session]');
    if (delBtn) {
      e.stopPropagation();
      const sessionId = delBtn.dataset.delSession;
      if (
        await confirmDialog(
          'Delete conversation',
          'This permanently deletes this conversation and all its messages.'
        )
      ) {
        try {
          await api.deleteChatSession(sessionId);
          sessions = sessions.filter(s => s.id !== sessionId);
          toast('Conversation deleted', 'success');
          if (sessionId === activeSessionId) {
            await setState(activeDoc || docs[0] || null, null);
            $('.chat-pane').classList.add('show-hist');
          }
          renderHistoryList();
        } catch (err) {
          toast(err.message || 'Failed to delete conversation.', 'error');
        }
      }
      return;
    }

    const itemBtn = e.target.closest('[data-c]');
    if (!itemBtn) return;
    const s = sessions.find(x => x.id === itemBtn.dataset.c);
    if (!s) return;
    const d = docs.find(x => x.id === s.document_id) || null;
    await setState(d, s);
  });

  $$('.chat-tabs button').forEach(b =>
    b.addEventListener('click', () => {
      $('#layout').dataset.pane = b.dataset.pane;
      $$('.chat-tabs button').forEach(x => x.setAttribute('aria-selected', String(x === b)));
      if (b.dataset.pane === 'doc') fit();
    })
  );

  // Initial route resolution
  const cParam = params.get('c');
  const docParam = params.get('doc');
  const isNew = params.get('new') === '1';

  const initialSession = cParam ? sessions.find(s => s.id === cParam) : null;
  const initialDoc = initialSession
    ? docs.find(d => d.id === initialSession.document_id) || null
    : (docParam ? docs.find(d => d.id === docParam) : null) || docs[0] || null;

  const sessionToLoad = initialSession
    ? initialSession
    : isNew || !initialDoc
    ? null
    : latestSessionForDoc(initialDoc.id);

  await setState(initialDoc, sessionToLoad);

  if (params.get('ask') === 'summary' && initialDoc) {
    send('Summarize this PDF.');
  }

  icons();
}
