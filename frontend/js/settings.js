import { shell, $, $$, toast, applyTheme, Store, Session, verifySession } from './main.js';

const DEFAULT_SETTINGS = {
  theme: 'dark',
  notif: {
    email: true,
    processing: true,
    news: false
  }
};

if (shell('settings', 'Settings')) {
  (async () => {
    const saved = Store.get('settings', null);
    const localSettings = {
      theme: saved?.theme || DEFAULT_SETTINGS.theme,
      notif: { ...DEFAULT_SETTINGS.notif, ...(saved?.notif || {}) }
    };

    $$('[data-n]').forEach(c => {
      c.checked = Boolean(localSettings.notif[c.dataset.n]);
    });
    const themeRadio = $(`input[name=theme][value=${localSettings.theme}]`);
    if (themeRadio) themeRadio.checked = true;

    // Load authenticated user info from GET /api/auth/me
    const cached = Session.getUser();
    if (cached) {
      $('#sName').value = cached.full_name || '';
      $('#sEmail').value = cached.email || '';
      $('#sStatus').value = cached.is_active ? 'Active' : 'Inactive';
    }

    try {
      const user = await verifySession();
      $('#sName').value = user.full_name || '';
      $('#sEmail').value = user.email || '';
      $('#sStatus').value = user.is_active ? 'Active' : 'Inactive';
    } catch (err) {
      toast(err.message || 'Unable to load account details from server.', 'error');
    }

    $$('[data-n]').forEach(c =>
      c.addEventListener('change', () => {
        localSettings.notif[c.dataset.n] = c.checked;
        Store.set('settings', localSettings);
        toast('Local notification preference saved', 'success');
      })
    );

    $$('input[name=theme]').forEach(r =>
      r.addEventListener('change', () => {
        localSettings.theme = r.value;
        Store.set('settings', localSettings);
        applyTheme();
        toast('Theme updated', 'success');
      })
    );

    $('#logout').addEventListener('click', () => {
      Session.off();
      location.href = 'login.html';
    });
  })();
}
