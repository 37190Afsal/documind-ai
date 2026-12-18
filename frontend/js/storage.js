// Browser storage helpers for JWT session state and local-only UI preferences.
const PREFIX = 'dm_';
const TOKEN_KEY = PREFIX + 'token';
const USER_KEY = PREFIX + 'user';
const LEGACY_SESSION_KEY = PREFIX + 'session';

function safeParse(raw, fallback) {
  if (raw === null || raw === undefined) return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export const Store = {
  get(key, fallback = null) {
    try {
      return safeParse(localStorage.getItem(PREFIX + key), fallback);
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(PREFIX + key, JSON.stringify(value));
    } catch {
      /* ignore storage quota errors */
    }
  },
  remove(key) {
    try {
      localStorage.removeItem(PREFIX + key);
    } catch {
      /* ignore */
    }
  }
};

export const Session = {
  getToken() {
    try {
      return sessionStorage.getItem(TOKEN_KEY) || localStorage.getItem(TOKEN_KEY) || null;
    } catch {
      return null;
    }
  },
  is() {
    return Boolean(this.getToken());
  },
  isRemembered() {
    try {
      return Boolean(localStorage.getItem(TOKEN_KEY));
    } catch {
      return false;
    }
  },
  setAuth(token, user, remember = false) {
    this.off();
    const target = remember ? localStorage : sessionStorage;
    target.setItem(TOKEN_KEY, token);
    if (user) {
      const safeUser = {
        id: user.id,
        full_name: user.full_name,
        email: user.email,
        is_active: Boolean(user.is_active)
      };
      target.setItem(USER_KEY, JSON.stringify(safeUser));
    }
  },
  getUser() {
    try {
      if (sessionStorage.getItem(TOKEN_KEY)) {
        return safeParse(sessionStorage.getItem(USER_KEY), null);
      }
      if (localStorage.getItem(TOKEN_KEY)) {
        return safeParse(localStorage.getItem(USER_KEY), null);
      }
      return null;
    } catch {
      return null;
    }
  },
  setUser(user) {
    if (!user) return;
    const safeUser = {
      id: user.id,
      full_name: user.full_name,
      email: user.email,
      is_active: Boolean(user.is_active)
    };
    try {
      if (sessionStorage.getItem(TOKEN_KEY)) {
        sessionStorage.setItem(USER_KEY, JSON.stringify(safeUser));
      } else if (localStorage.getItem(TOKEN_KEY)) {
        localStorage.setItem(USER_KEY, JSON.stringify(safeUser));
      }
    } catch {
      /* ignore */
    }
  },
  off() {
    for (const store of [localStorage, sessionStorage]) {
      try {
        store.removeItem(TOKEN_KEY);
        store.removeItem(USER_KEY);
        store.removeItem(LEGACY_SESSION_KEY);
      } catch {
        /* ignore */
      }
    }
  }
};
