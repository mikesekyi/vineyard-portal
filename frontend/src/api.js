const STORAGE_KEY = 'vineyard_session';
const ACCESS_TOKEN_KEY = 'vy_access_token';
const REFRESH_TOKEN_KEY = 'vy_refresh_token';
const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || 'http://127.0.0.1:8000').replace(
  /\/+$/,
  ''
);

function buildApiUrl(path) {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${API_BASE_URL}${normalizedPath}`;
}

export function getSession() {
  try {
    const accessToken = localStorage.getItem(ACCESS_TOKEN_KEY) || '';
    const refreshToken = localStorage.getItem(REFRESH_TOKEN_KEY) || '';
    if (accessToken || refreshToken) {
      return {
        access_token: accessToken,
        refresh_token: refreshToken,
      };
    }

    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function setSession(session) {
  try {
    if (session) {
      if (session.access_token) {
        localStorage.setItem(ACCESS_TOKEN_KEY, session.access_token);
      } else {
        localStorage.removeItem(ACCESS_TOKEN_KEY);
      }

      if (session.refresh_token) {
        localStorage.setItem(REFRESH_TOKEN_KEY, session.refresh_token);
      } else {
        localStorage.removeItem(REFRESH_TOKEN_KEY);
      }

      localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
    } else {
      localStorage.removeItem(ACCESS_TOKEN_KEY);
      localStorage.removeItem(REFRESH_TOKEN_KEY);
      localStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

async function refreshAccessToken() {
  const session = getSession();
  if (!session?.refresh_token) return null;

  const res = await fetch(buildApiUrl('/api/auth/refresh'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refresh_token: session.refresh_token }),
  });

  if (!res.ok) {
    setSession(null);
    return null;
  }

  const updated = await res.json();
  setSession(updated);
  return updated.access_token;
}

export async function apiFetch(path, options = {}, retry = true) {
  const session = getSession();
  const headers = {
    ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    ...(options.headers || {}),
  };

  if (session?.access_token) {
    headers.Authorization = `Bearer ${session.access_token}`;
  }

  const res = await fetch(buildApiUrl(path), { ...options, headers });

  if (res.status === 401 && retry && session?.refresh_token) {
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
      else if (Array.isArray(err.detail)) message = err.detail.map((d) => d.msg).join(', ');
    } catch {
      // ignore parse failure
    }
    throw new Error(message);
  }

  if (res.status === 204) return null;
  return res.json();
}

export async function downloadCsv(path, fallbackFilename) {
  const session = getSession();
  const res = await fetch(buildApiUrl(path), {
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