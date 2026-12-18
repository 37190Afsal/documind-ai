# DocuMind AI – Phase 1 Frontend

Vanilla HTML, CSS and ES-module JavaScript. No build step.

## Run locally
```
cd documind-ai
python -m http.server 8000
```
Open http://localhost:8000 (ES modules and PDF.js need http, not file://). Internet is needed for fonts, Lucide icons and PDF.js (CDN).

## Demo login
Any valid email and a password of 6+ characters. Auth is mocked: only a session flag is stored, never passwords.

## Structure
- `*.html` pages: login, signup, dashboard, upload, chat, settings
- `css/style.css` tokens and shared components; one file per page plus `responsive.css`
- `js/main.js` shared shell, toasts, modals, theme; `storage.js` localStorage/IndexedDB; `api.js` mock API

## Phase 2 integration map (`js/api.js`)
| Function | Endpoint |
|---|---|
| login / signup | POST /api/auth/login, /api/auth/signup |
| getUser / saveUser | GET, PATCH /api/users/me |
| getSettings / saveSettings | GET, PUT /api/users/me/settings |
| getDocuments / uploadDocument / deleteDocument | GET, POST (multipart), DELETE /api/documents |
| getFile | GET /api/documents/{id}/file |
| getStats | GET /api/stats |
| getConversations / createConversation | GET, POST /api/conversations |
| getMessages / clearMessages | GET, DELETE /api/conversations/{id}/messages |
| sendMessage | POST /api/chat |

Replace each function body with `fetch()`; UI code stays unchanged. All AI replies are labelled "Demo response".
