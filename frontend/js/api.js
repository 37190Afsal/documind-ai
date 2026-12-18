// Centralized FastAPI client for DocuMind AI.
import { Session } from './storage.js';

export const API_BASE =
  (typeof window !== 'undefined' && window.DOCUMIND_API_BASE) ||
  'https://documind-ai-api-1f4k.onrender.com';

const API_PREFIX = '/api';

// Build complete API URL.
function buildApiUrl(path) {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${API_BASE}${API_PREFIX}${normalizedPath}`;
}

export class ApiError extends Error {
  constructor(message, status = 0, data = null, isNetworkError = false) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.data = data;
    this.isNetworkError = isNetworkError;
  }
}

function defaultStatusMessage(status) {
  switch (status) {
    case 400:
      return 'Invalid request. Please check your input.';
    case 401:
      return 'Your session has expired. Please log in again.';
    case 403:
      return 'You do not have permission to perform this action.';
    case 404:
      return 'The requested resource was not found.';
    case 409:
      return 'This resource already exists.';
    case 413:
      return 'File exceeds the maximum allowed upload size.';
    case 422:
      return 'Please check your input and try again.';
    case 429:
      return 'Too many requests. Please wait a moment and try again.';
    case 500:
    case 502:
    case 503:
      return 'Server error occurred. Please try again shortly.';
    default:
      return 'Request failed. Please try again.';
  }
}

function extractErrorMessage(data, status) {
  if (data && typeof data === 'object') {
    if (typeof data.message === 'string' && data.message.trim()) {
      return data.message.trim();
    }

    if (typeof data.detail === 'string' && data.detail.trim()) {
      return data.detail.trim();
    }

    if (Array.isArray(data.errors) && data.errors.length && data.errors[0]?.message) {
      return String(data.errors[0].message);
    }
  }

  return defaultStatusMessage(status);
}

function handleUnauthorized(isAuthenticatedCall) {
  if (!isAuthenticatedCall) return;

  Session.off();

  const path = location.pathname || '';

  if (!/(login|signup)\.html$/i.test(path)) {
    location.replace('login.html?expired=1');
  }
}

async function parseJsonSafe(response) {
  const text = await response.text();

  if (!text) return null;

  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function parseDownloadFilename(
  contentDisposition,
  fallback = 'document.pdf'
) {
  if (!contentDisposition) return fallback;

  const utfMatch = /filename\*=UTF-8''([^;]+)/i.exec(contentDisposition);

  if (utfMatch && utfMatch[1]) {
    try {
      return decodeURIComponent(utfMatch[1].trim());
    } catch {
      // Ignore decoding errors.
    }
  }

  const plainMatch = /filename="?([^";]+)"?/i.exec(contentDisposition);

  if (plainMatch && plainMatch[1]) {
    return plainMatch[1].trim();
  }

  return fallback;
}

// =========================
// GENERAL API REQUEST
// =========================

export async function request(path, options = {}) {
  const {
    method = 'GET',
    body = null,
    auth = true,
    headers = {},
    responseType = 'json',
    redirectOn401 = true
  } = options;

  const finalHeaders = { ...headers };

  if (auth) {
    const token = Session.getToken();

    if (!token) {
      if (redirectOn401) handleUnauthorized(true);

      throw new ApiError(
        'Authentication required. Please log in.',
        401
      );
    }

    finalHeaders.Authorization = `Bearer ${token}`;
  }

  let finalBody = body;

  if (
    body !== null &&
    body !== undefined &&
    !(body instanceof FormData) &&
    typeof body === 'object'
  ) {
    finalHeaders['Content-Type'] = 'application/json';
    finalBody = JSON.stringify(body);
  }

  let response;

  try {
    response = await fetch(buildApiUrl(path), {
      method,
      headers: finalHeaders,
      body: finalBody
    });
  } catch {
    throw new ApiError(
      'Unable to connect to the server. Please try again.',
      0,
      null,
      true
    );
  }

  if (!response.ok) {
    const errorData = await parseJsonSafe(response);

    if (response.status === 401 && auth && redirectOn401) {
      handleUnauthorized(true);
    }

    throw new ApiError(
      extractErrorMessage(errorData, response.status),
      response.status,
      errorData
    );
  }

  if (responseType === 'blob') {
    const blob = await response.blob();

    const filename = parseDownloadFilename(
      response.headers.get('Content-Disposition')
    );

    return { blob, filename };
  }

  if (response.status === 204) {
    return null;
  }

  const data = await parseJsonSafe(response);

  if (data === null) {
    throw new ApiError(
      'Received an invalid response from the server.',
      response.status
    );
  }

  return data;
}

// =========================
// AUTHENTICATION API
// =========================

export async function signup({ full_name, email, password }) {
  return request('/auth/signup', {
    method: 'POST',
    auth: false,
    body: { full_name, email, password }
  });
}

export async function login({ email, password }) {
  return request('/auth/login', {
    method: 'POST',
    auth: false,
    body: { email, password }
  });
}

export async function getMe(options = {}) {
  return request('/auth/me', {
    method: 'GET',
    auth: true,
    redirectOn401: options.redirectOn401 ?? true
  });
}

// =========================
// DOCUMENTS API
// =========================

export async function getDocuments() {
  return request('/documents/', {
    method: 'GET'
  });
}

export async function getDocument(documentId) {
  return request(
    `/documents/${encodeURIComponent(documentId)}`,
    { method: 'GET' }
  );
}

export function uploadDocument(file, onProgress, ctl = {}) {
  return new Promise((resolve, reject) => {
    const token = Session.getToken();

    if (!token) {
      handleUnauthorized(true);

      reject(
        new ApiError(
          'Authentication required. Please log in.',
          401
        )
      );

      return;
    }

    const xhr = new XMLHttpRequest();

    ctl.abort = () => xhr.abort();

    xhr.open('POST', buildApiUrl('/documents/upload'), true);

    xhr.setRequestHeader(
      'Authorization',
      `Bearer ${token}`
    );

    xhr.upload.onprogress = evt => {
      if (
        evt.lengthComputable &&
        typeof onProgress === 'function'
      ) {
        const percent = Math.round(
          (evt.loaded / evt.total) * 100
        );

        onProgress(percent, evt.loaded === evt.total);
      }
    };

    xhr.onload = () => {
      let data = null;

      if (xhr.responseText) {
        try {
          data = JSON.parse(xhr.responseText);
        } catch {
          data = null;
        }
      }

      if (xhr.status >= 200 && xhr.status < 300) {
        if (!data) {
          reject(
            new ApiError(
              'Received an invalid response from the server.',
              xhr.status
            )
          );

          return;
        }

        resolve(data);
        return;
      }

      if (xhr.status === 401) {
        handleUnauthorized(true);
      }

      reject(
        new ApiError(
          extractErrorMessage(data, xhr.status),
          xhr.status,
          data
        )
      );
    };

    xhr.onerror = () => {
      reject(
        new ApiError(
          'Unable to connect to the server. Please try again.',
          0,
          null,
          true
        )
      );
    };

    xhr.onabort = () => {
      reject(
        new ApiError(
          'Upload cancelled.',
          0,
          { cancelled: true }
        )
      );
    };

    const formData = new FormData();

    formData.append('file', file);

    xhr.send(formData);
  });
}

export async function downloadDocument(documentId) {
  return request(
    `/documents/${encodeURIComponent(documentId)}/download`,
    {
      method: 'GET',
      responseType: 'blob'
    }
  );
}

export async function deleteDocument(documentId) {
  return request(
    `/documents/${encodeURIComponent(documentId)}`,
    {
      method: 'DELETE'
    }
  );
}

// =========================
// CHAT & RAG API
// =========================

export async function askQuestion({
  document_id,
  question,
  session_id = null
}) {
  const payload = {
    document_id,
    question
  };

  if (session_id) {
    payload.session_id = session_id;
  }

  return request('/chat/ask', {
    method: 'POST',
    body: payload
  });
}

// =========================
// STREAMING CHAT API
// =========================

export async function askQuestionStream({
  document_id,
  question,
  session_id = null,
  onMeta,
  onDelta,
  onDone,
  signal
}) {
  const token = Session.getToken();

  if (!token) {
    handleUnauthorized(true);

    throw new ApiError(
      'Authentication required. Please log in.',
      401
    );
  }

  const payload = {
    document_id,
    question
  };

  if (session_id) {
    payload.session_id = session_id;
  }

  let response;

  try {
    response = await fetch(
      buildApiUrl('/chat/ask/stream'),
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          Accept: 'text/event-stream'
        },
        body: JSON.stringify(payload),
        signal
      }
    );
  } catch (err) {
    if (err?.name === 'AbortError') {
      throw err;
    }

    throw new ApiError(
      'Unable to connect to the server. Please try again.',
      0,
      null,
      true
    );
  }

  if (!response.ok) {
    const errorData = await parseJsonSafe(response);

    if (response.status === 401) {
      handleUnauthorized(true);
    }

    throw new ApiError(
      extractErrorMessage(errorData, response.status),
      response.status,
      errorData
    );
  }

  if (!response.body) {
    throw new ApiError(
      'Streaming response is not supported by this browser.',
      0
    );
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();

  let buffer = '';
  let donePayload = null;
  let fullText = '';

  const processBlock = block => {
    const lines = block.split(/\r?\n/);

    let eventName = 'message';
    const dataLines = [];

    for (const line of lines) {
      if (line.startsWith('event:')) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trimStart());
      }
    }

    if (!dataLines.length) return;

    let parsed;

    try {
      parsed = JSON.parse(dataLines.join('\n'));
    } catch {
      return;
    }

    if (eventName === 'meta') {
      if (typeof onMeta === 'function') {
        onMeta(parsed);
      }
    } else if (eventName === 'delta') {
      const piece =
        typeof parsed.text === 'string' ? parsed.text : '';

      if (piece) {
        fullText += piece;

        if (typeof onDelta === 'function') {
          onDelta(piece, fullText);
        }
      }
    } else if (eventName === 'done') {
      donePayload = parsed;

      if (typeof onDone === 'function') {
        onDone(parsed);
      }
    } else if (eventName === 'error') {
      throw new ApiError(
        parsed.message || 'AI answer generation failed.',
        502,
        parsed
      );
    }
  };

  while (true) {
    const { done, value } = await reader.read();

    if (done) break;

    buffer += decoder.decode(value, { stream: true });

    let sepIndex;

    while ((sepIndex = buffer.indexOf('\n\n')) !== -1) {
      const block = buffer.slice(0, sepIndex);

      buffer = buffer.slice(sepIndex + 2);

      if (block.trim()) {
        processBlock(block);
      }
    }
  }

  buffer += decoder.decode();

  if (buffer.trim()) {
    processBlock(buffer);
  }

  if (!donePayload) {
    throw new ApiError(
      'Connection closed before the answer finished streaming.',
      0,
      { partialText: fullText }
    );
  }

  return {
    session_id: donePayload.session_id,
    answer: fullText,
    sources: donePayload.sources || []
  };
}

// =========================
// CHAT HISTORY API
// =========================

export async function getChatSessions() {
  return request('/chat/sessions', {
    method: 'GET'
  });
}

export async function getChatHistory(sessionId) {
  return request(
    `/chat/history/${encodeURIComponent(sessionId)}`,
    { method: 'GET' }
  );
}

export async function deleteChatSession(sessionId) {
  return request(
    `/chat/sessions/${encodeURIComponent(sessionId)}`,
    { method: 'DELETE' }
  );
}

// =========================
// HEALTH API
// =========================

export async function getHealth() {
  return request('/health', {
    method: 'GET',
    auth: false
  });
}