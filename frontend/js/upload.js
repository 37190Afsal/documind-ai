import * as api from './api.js';
import { shell, $, esc, ic, icons, fmtSize, docTable, onDelete, onDownload, toast } from './main.js';

if (shell('docs', 'My Documents')) {
  const MAX_BYTES = 20 * 1024 * 1024;
  const drop = $('#drop');
  const input = $('#file');
  const queue = $('#queue');
  const activeUploads = new Set();

  async function refresh() {
    try {
      const docs = await api.getDocuments();
      $('#docs').innerHTML = docTable(docs);
      icons();
    } catch (err) {
      $('#docs').innerHTML = `<div class="empty">${ic('alert-circle')}<p>${esc(err.message || 'Unable to load documents.')}</p></div>`;
      icons();
      toast(err.message || 'Unable to load documents.', 'error');
    }
  }

  function validatePdf(file) {
    const hasPdfExt = /\.pdf$/i.test(file.name || '');
    const validMime = !file.type || file.type === 'application/pdf' || file.type === 'application/x-pdf';
    if (!hasPdfExt || !validMime) return 'Only PDF files are allowed.';
    if (file.size === 0) return 'This PDF file is empty.';
    if (file.size > MAX_BYTES) return 'PDF exceeds the maximum upload size of 20 MB.';
    return '';
  }

  function add(files) {
    [...files].forEach(file => {
      const fileKey = `${file.name}:${file.size}:${file.lastModified}`;
      if (activeUploads.has(fileKey)) {
        toast(`"${file.name}" is already uploading.`, 'info');
        return;
      }

      const err = validatePdf(file);
      const el = document.createElement('div');
      el.className = 'glass qitem';
      el.innerHTML = `<span class="fi">${ic('file-text')}</span><div class="qmain"><strong>${esc(file.name)}</strong><small>${fmtSize(file.size)}</small>${
        err ? '' : '<div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><span></span></div>'
      }<p class="qmsg ${err ? 'err' : ''}" role="status">${err || 'Uploading PDF…'}</p></div><button type="button" class="icon-btn" aria-label="Remove ${esc(file.name)}">${ic('x')}</button>`;
      queue.prepend(el);
      icons();

      const ctl = {};
      let uploadedDoc = null;
      let finished = false;

      el.querySelector('button').addEventListener('click', async () => {
        if (!finished && typeof ctl.abort === 'function') {
          ctl.abort();
        }
        el.remove();
        if (uploadedDoc) {
          try {
            await api.deleteDocument(uploadedDoc.id);
            toast('Document removed', 'success');
            refresh();
          } catch (delErr) {
            toast(delErr.message || 'Failed to delete document.', 'error');
          }
        }
      });

      if (err) {
        toast(err, 'error');
        return;
      }

      activeUploads.add(fileKey);

      api
        .uploadDocument(
          file,
          (percent, transferDone) => {
            const bar = el.querySelector('.bar');
            const msg = el.querySelector('.qmsg');
            if (bar) {
              bar.firstElementChild.style.width = percent + '%';
              bar.setAttribute('aria-valuenow', String(percent));
            }
            if (msg) {
              msg.textContent = transferDone
                ? 'Extracting text and generating Gemini embeddings…'
                : `Uploading PDF… ${percent}%`;
            }
          },
          ctl
        )
        .then(doc => {
          finished = true;
          uploadedDoc = doc;
          const msg = el.querySelector('.qmsg');
          if (msg) {
            msg.className = 'qmsg ok';
            msg.textContent = 'Uploaded and indexed successfully.';
          }
          toast(`"${doc.filename}" uploaded successfully.`, 'success');
          refresh();
        })
        .catch(uploadErr => {
          finished = true;
          if (uploadErr?.data?.cancelled) return;
          const msg = el.querySelector('.qmsg');
          const text = uploadErr?.message || 'Upload failed. Please try again.';
          if (msg) {
            msg.className = 'qmsg err';
            msg.textContent = text;
          }
          toast(text, 'error');
        })
        .finally(() => {
          activeUploads.delete(fileKey);
        });
    });
  }

  $('#browse').addEventListener('click', e => {
    e.stopPropagation();
    input.click();
  });
  drop.addEventListener('click', () => input.click());
  drop.addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      input.click();
    }
  });
  input.addEventListener('change', () => {
    add(input.files);
    input.value = '';
  });
  ['dragenter', 'dragover'].forEach(t =>
    drop.addEventListener(t, e => {
      e.preventDefault();
      drop.classList.add('over');
    })
  );
  ['dragleave', 'drop'].forEach(t =>
    drop.addEventListener(t, e => {
      e.preventDefault();
      drop.classList.remove('over');
    })
  );
  drop.addEventListener('drop', e => add(e.dataTransfer.files));
  ['dragover', 'drop'].forEach(t => window.addEventListener(t, e => e.preventDefault()));

  onDownload($('#docs'));
  onDelete($('#docs'), async id => {
    await api.deleteDocument(id);
    toast('Document deleted', 'success');
    await refresh();
  });

  refresh();
}
