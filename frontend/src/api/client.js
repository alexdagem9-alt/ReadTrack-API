// API client strictly aligned with ReadTrack API endpoints, payloads, RBAC, and status codes.

const rawBaseUrl = (import.meta.env.VITE_API_BASE_URL || '').trim();
if (import.meta.env.PROD && !rawBaseUrl) {
  console.warn('VITE_API_BASE_URL is not configured; falling back to http://localhost:3000');
}

function normalizeApiBase(value) {
  if (!value) return 'http://localhost:3000';
  let url = value.trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(url)) {
    const scheme = /^(localhost|127\.0\.0\.1)(:|\/|$)/i.test(url) ? 'http://' : 'https://';
    url = `${scheme}${url}`;
  }
  return url.replace(/\/api$/i, '');
}

const BASE_URL = normalizeApiBase(rawBaseUrl);
const REQUEST_TIMEOUT_MS = 45000;
const TOKEN_KEY = 'readtrack.jwt';
const USER_KEY = 'readtrack.user';

export const API_ORIGIN = BASE_URL;

export const tokenStore = {
  get() {
    return localStorage.getItem(TOKEN_KEY) || sessionStorage.getItem(TOKEN_KEY);
  },
  getUser() {
    try {
      const raw = localStorage.getItem(USER_KEY) || sessionStorage.getItem(USER_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  },
  set(token, user, remember = true) {
    this.clear();
    const store = remember ? localStorage : sessionStorage;
    store.setItem(TOKEN_KEY, token);
    if (user) store.setItem(USER_KEY, JSON.stringify(user));
  },
  updateUser(user) {
    if (!user) return;
    const store = localStorage.getItem(TOKEN_KEY) ? localStorage : sessionStorage;
    store.setItem(USER_KEY, JSON.stringify(user));
  },
  clear() {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    sessionStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(USER_KEY);
  },
};

export class ApiError extends Error {
  constructor(message, status = 0, code = 'UNKNOWN') {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

async function request(path, { method = 'GET', body, auth = true, emptyOn404 = false } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  const headers = { 'Content-Type': 'application/json' };
  const token = tokenStore.get();
  if (auth && token) {
    headers.Authorization = `Bearer ${token}`;
  }

  let res;
  try {
    res = await fetch(`${BASE_URL}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
  } catch {
    clearTimeout(timer);
    throw new ApiError('Network error', 0, 'NETWORK');
  }
  clearTimeout(timer);

  const data = await res.json().catch(() => null);

  if (emptyOn404 && res.status === 404) {
    return { count: 0, progress: [] };
  }

  if (res.status === 401 && auth) {
    tokenStore.clear();
    window.dispatchEvent(new Event('readtrack:unauthorized'));
    throw new ApiError(data?.message || 'Unauthorized', 401, 'UNAUTHORIZED');
  }

  if (res.status === 429) {
    throw new ApiError(data?.message || 'Too many requests', 429, 'RATE_LIMITED');
  }

  if (!res.ok) {
    const msg = data?.message || data?.error || `HTTP ${res.status}`;
    const code =
      data?.code ||
      (res.status === 409
        ? 'CONFLICT'
        : res.status === 403
        ? 'FORBIDDEN'
        : res.status === 404
        ? 'NOT_FOUND'
        : res.status === 503
        ? 'SERVICE_UNAVAILABLE'
        : res.status >= 500
        ? 'SERVER'
        : 'CLIENT');
    throw new ApiError(msg, res.status, code);
  }

  return data;
}

export const systemApi = {
  health: () => request('/health', { auth: false }),
  dbTest: () => request('/db_test', { auth: false }),
  servicesStatus: () => request('/api/services/status', { auth: false }),
};

export const authApi = {
  register: ({ username, email, password }) =>
    request('/api/users/register', {
      method: 'POST',
      body: { username: username.trim(), email: email.trim(), password },
      auth: false,
    }),

  login: ({ email, password }) =>
    request('/api/users/login', {
      method: 'POST',
      body: { email: email.trim(), password },
      auth: false,
    }),

  me: () => request('/api/users/me'),
};

export const bookApi = {
  list: async () => {
    const data = await request('/api/books');
    return Array.isArray(data?.books) ? data.books : [];
  },

  create: async ({ title, author, total_pages }) => {
    const data = await request('/api/books', {
      method: 'POST',
      body: {
        title: title.trim(),
        author: author?.trim() || null,
        total_pages: Number.parseInt(total_pages, 10),
      },
    });
    return data?.book;
  },

  update: async (id, { title, author, total_pages }) => {
    const data = await request(`/api/books/${id}`, {
      method: 'PUT',
      body: {
        title: title.trim(),
        author: author?.trim() || null,
        total_pages: Number.parseInt(total_pages, 10),
      },
    });
    return data?.book;
  },

  remove: (id) => request(`/api/books/${id}`, { method: 'DELETE' }),
};

export const progressApi = {
  list: async () => {
    const data = await request('/api/reading-progress');
    return Array.isArray(data?.progress) ? data.progress : [];
  },

  forBook: async (bookId) => {
    const data = await request(`/api/reading-progress/book/${bookId}`, { emptyOn404: true });
    return Array.isArray(data?.progress) ? data.progress : [];
  },

  create: async ({ book_id, pages_read }) => {
    const data = await request('/api/reading-progress', {
      method: 'POST',
      body: {
        book_id: Number.parseInt(book_id, 10),
        pages_read: Number.parseInt(pages_read, 10),
      },
    });
    return data?.progress;
  },
};

export const adminApi = {
  overview: () => request('/api/admin/overview'),

  users: ({ search = '', role = '', status = '' } = {}) => {
    const qs = new URLSearchParams();
    if (search) qs.set('search', search);
    if (role) qs.set('role', role);
    if (status) qs.set('status', status);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request(`/api/admin/users${suffix}`);
  },

  createUser: (payload) =>
    request('/api/admin/users', {
      method: 'POST',
      body: payload,
    }),

  updateUserRole: (id, role) =>
    request(`/api/admin/users/${id}/role`, {
      method: 'PATCH',
      body: { role },
    }),

  updateUserStatus: (id, is_active) =>
    request(`/api/admin/users/${id}/status`, {
      method: 'PATCH',
      body: { is_active },
    }),

  deleteUser: (id) =>
    request(`/api/admin/users/${id}`, { method: 'DELETE' }),

  books: (search = '') => {
    const suffix = search ? `?search=${encodeURIComponent(search)}` : '';
    return request(`/api/admin/books${suffix}`);
  },

  deleteBook: (id) =>
    request(`/api/admin/books/${id}`, { method: 'DELETE' }),

  progress: () => request('/api/admin/progress'),

  deleteProgress: (id) =>
    request(`/api/admin/progress/${id}`, { method: 'DELETE' }),

  services: () => request('/api/admin/services'),

  toggleService: (key, is_enabled) =>
    request(`/api/admin/services/${encodeURIComponent(key)}`, {
      method: 'PATCH',
      body: { is_enabled },
    }),

  auditLogs: (limit = 50) => request(`/api/admin/audit-logs?limit=${limit}`),

  system: () => request('/api/admin/system'),
};
