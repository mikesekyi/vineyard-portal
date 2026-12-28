const STORAGE_KEY = 'vineyard_session';
const ACCESS_TOKEN_KEY = 'vy_access_token';
const LEGACY_REFRESH_TOKEN_KEY = 'vy_refresh_token';
const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || 'http://127.0.0.1:8000').replace(
  /\/+$/,
  ''
);

let refreshPromise = null;

function buildApiUrl(path) {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${API_BASE_URL}${normalizedPath}`;
}

function sanitizeSession(session) {
  if (!session || typeof session !== 'object') return null;
  const { refresh_token: _ignoredRefreshToken, ...safeSession } = session;
  return safeSession;
}

export function getSession() {
  try {
    // Clean up any legacy refresh token left in localStorage from earlier builds.
    localStorage.removeItem(LEGACY_REFRESH_TOKEN_KEY);

    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    const accessToken =
      localStorage.getItem(ACCESS_TOKEN_KEY) || parsed?.access_token || '';

    if (!accessToken && !parsed) return null;

    return {
      ...(parsed && typeof parsed === 'object' ? sanitizeSession(parsed) : {}),
      access_token: accessToken,
    };
  } catch {
    return null;
  }
}

export function setSession(session) {
  try {
    localStorage.removeItem(LEGACY_REFRESH_TOKEN_KEY);

    if (session) {
      const safeSession = sanitizeSession(session);
      if (safeSession?.access_token) {
        localStorage.setItem(ACCESS_TOKEN_KEY, safeSession.access_token);
      } else {
        localStorage.removeItem(ACCESS_TOKEN_KEY);
      }
      localStorage.setItem(STORAGE_KEY, JSON.stringify(safeSession));
    } else {
      localStorage.removeItem(ACCESS_TOKEN_KEY);
      localStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export async function clearSession({ notifyBackend = false } = {}) {
  if (notifyBackend) {
    try {
      await fetch(buildApiUrl('/api/auth/logout'), {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
    } catch {
      // ignore network errors on logout
    }
  }
  setSession(null);
}

async function refreshAccessToken() {
  if (refreshPromise) {
    return refreshPromise;
  }

  refreshPromise = (async () => {
    try {
      const res = await fetch(buildApiUrl('/api/auth/refresh'), {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });

      if (!res.ok) {
        setSession(null);
        return null;
      }

      const updated = await res.json();
      const current = getSession() || {};
      const merged = {
        ...current,
        ...sanitizeSession(updated),
        user: updated?.user ?? current.user ?? null,
      };
      setSession(merged);
      return merged.access_token || null;
    } catch {
      setSession(null);
      return null;
    } finally {
      refreshPromise = null;
    }
  })();

  return refreshPromise;
}

function buildHeaders(options, accessToken) {
  const isFormData =
    typeof FormData !== 'undefined' && options.body instanceof FormData;
  const headers = {
    ...(options.body && !isFormData ? { 'Content-Type': 'application/json' } : {}),
    ...(options.headers || {}),
  };

  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }
  return headers;
}

export async function apiFetch(path, options = {}, retry = true) {
  const session = getSession();
  const headers = buildHeaders(options, session?.access_token || '');

  const res = await fetch(buildApiUrl(path), {
    ...options,
    credentials: 'include',
    headers,
  });

  if (res.status === 401 && retry && !path.startsWith('/api/auth/login')) {
    const newToken = await refreshAccessToken();
    if (newToken) {
      return apiFetch(path, options, false);
    }
  }

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const err = await res.json();
      if (typeof err.detail === 'string') message = err.detail;
      else if (Array.isArray(err.detail)) {
        message = err.detail.map((d) => d.msg).join(', ');
      }
    } catch {
      // ignore parse failure
    }
    const error = new Error(message);
    error.status = res.status;
    throw error;
  }

  if (res.status === 204) return null;
  return res.json();
}

export async function downloadCsv(path, fallbackFilename) {
  const session = getSession();
  const res = await fetch(buildApiUrl(path), {
    credentials: 'include',
    headers: session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {},
  });
  if (!res.ok) throw new Error(`Export failed (${res.status})`);

  const blob = await res.blob();
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fallbackFilename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.URL.revokeObjectURL(url);
}