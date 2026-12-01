// Production builds default to same-origin /api (reverse proxy by default).
// Local development keeps the separate Vite/Express ports unless overridden.
const defaultApiUrl = import.meta.env.PROD ? '/api' : 'http://localhost:4000/api';
export const API_URL = (import.meta.env.VITE_API_URL || defaultApiUrl).replace(/\/$/, '');
const TOKEN_KEY = 'shelfwise.token';

export class ApiError extends Error {
  constructor(message, { status = 0, code = 'UNKNOWN_ERROR', details = null } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const getToken = () => localStorage.getItem(TOKEN_KEY);
export const setToken = (token) => localStorage.setItem(TOKEN_KEY, token);
export const clearToken = () => localStorage.removeItem(TOKEN_KEY);

function buildUrl(path, params) {
  const url = `${API_URL}${path.startsWith('/') ? path : `/${path}`}`;
  if (!params) return url;
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value === undefined || value === null || value === '') return;
    if (Array.isArray(value)) {
      value.forEach((item) => search.append(key, String(item)));
    } else {
      search.set(key, String(value));
    }
  });
  const query = search.toString();
  return query ? `${url}?${query}` : url;
}

function isPublicAuthPath(path) {
  return ['/auth/login', '/auth/register', '/auth/forgot-password', '/auth/reset-password'].some((route) =>
    path.startsWith(route)
  );
}

export async function api(path, { method = 'GET', body, params, headers = {}, signal } = {}) {
  const token = getToken();
  const requestHeaders = { ...headers };
  if (body !== undefined && !(body instanceof FormData)) {
    requestHeaders['Content-Type'] = 'application/json';
  }
  if (token) requestHeaders.Authorization = `Bearer ${token}`;

  let response;
  try {
    response = await fetch(buildUrl(path, params), {
      method,
      headers: requestHeaders,
      body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
      signal
    });
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    throw new ApiError('Cannot reach the server. Check your connection and try again.', { status: 0 });
  }

  const text = await response.text();
  let payload = null;
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = null;
    }
  }

  if (!response.ok) {
    const error = payload?.error || {};
    if (response.status === 401 && !isPublicAuthPath(path)) {
      window.dispatchEvent(new CustomEvent('lms:unauthorized'));
    }
    throw new ApiError(error.message || `Request failed with status ${response.status}`, {
      status: response.status,
      code: error.code || 'REQUEST_FAILED',
      details: error.details || null
    });
  }

  return payload ?? { success: true, data: null };
}

export const unwrap = (payload) => payload?.data ?? payload;

export async function downloadCsv(path, params = {}, fallbackName = 'report.csv') {
  const token = getToken();
  const response = await fetch(buildUrl(path, params), {
    headers: token ? { Authorization: `Bearer ${token}` } : {}
  });
  if (!response.ok) {
    throw new ApiError('Could not download the report.', { status: response.status });
  }

  const disposition = response.headers.get('content-disposition') || '';
  const match = disposition.match(/filename="?([^";]+)"?/i);
  const filename = match?.[1] || fallbackName;
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
