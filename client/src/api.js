const TOKEN_KEY = 'krikbuzz_token';
const USER_KEY = 'krikbuzz_user';
const SESSION_KEY = 'krikbuzz_session_id';
const WORLD_CACHE_KEY = 'krikbuzz_world_matches_cache';
const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

export function getOrCreateSessionId() {
  try {
    let id = sessionStorage.getItem(SESSION_KEY) || localStorage.getItem(SESSION_KEY);
    if (!id) {
      const rand = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID().slice(0, 12)
        : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
      id = `kb_${rand}`;
    }
    sessionStorage.setItem(SESSION_KEY, id);
    localStorage.setItem(SESSION_KEY, id);
    return id;
  } catch {
    return 'kb_session';
  }
}

export function cacheWorldMatches(payload) {
  try {
    localStorage.setItem(
      WORLD_CACHE_KEY,
      JSON.stringify({ sessionId: getOrCreateSessionId(), savedAt: Date.now(), payload })
    );
  } catch {
    // ignore quota errors
  }
}

export function getCachedWorldMatches() {
  try {
    const raw = localStorage.getItem(WORLD_CACHE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function getStoredToken() {
  try {
    return localStorage.getItem(TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

export function getStoredUser() {
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function storeAuth(token, user) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
    if (user) localStorage.setItem(USER_KEY, JSON.stringify(user));
    else localStorage.removeItem(USER_KEY);
  } catch {
    // ignore storage errors
  }
}

export function cacheMatchSnapshot(matchId, payload) {
  try {
    localStorage.setItem(
      `krikbuzz_snapshot_${matchId}`,
      JSON.stringify({ sessionId: getOrCreateSessionId(), savedAt: Date.now(), payload })
    );
  } catch {
    // ignore quota errors
  }
}

export function getCachedMatchSnapshot(matchId) {
  try {
    const raw = localStorage.getItem(`krikbuzz_snapshot_${matchId}`);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export async function apiRequest(path, { method = 'GET', body, token } = {}) {
  const headers = {
    'Content-Type': 'application/json',
    'X-Krikbuzz-Session': getOrCreateSessionId()
  };
  const authToken = token ?? getStoredToken();
  if (authToken) {
    headers.Authorization = `Bearer ${authToken}`;
  }

  const url = path.startsWith('http') ? path : `${API_BASE}${path}`;
  const res = await fetch(url, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined
  });

  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  if (!res.ok) {
    const err = new Error(data?.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.code = data?.code;
    err.data = data;
    throw err;
  }

  return data;
}
