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

  updateProfile: ({ username, email, current_password }) =>
    request('/api/users/me', {
      method: 'PATCH',
      body: {
        ...(username !== undefined ? { username: username.trim() } : {}),
        ...(email !== undefined ? { email: email.trim() } : {}),
        ...(current_password ? { current_password } : {}),
      },
    }),

  updatePreferences: (preferences) =>
    request('/api/users/me/preferences', {
      method: 'PATCH',
      body: preferences,
    }),

  changePassword: ({ current_password, new_password }) =>
    request('/api/users/me/password', {
      method: 'PUT',
      body: { current_password, new_password },
    }),

  logoutAll: () =>
    request('/api/users/me/logout-all', {
      method: 'POST',
    }),

  exportData: () => request('/api/users/me/export'),

  deleteAccount: () =>
    request('/api/users/me', {
      method: 'DELETE',
    }),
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

export const catalogApi = {
  search: ({
    q = '',
    author = '',
    subject = '',
    language = '',
    source = 'all',
    access = 'all',
    page = 1,
    limit = 20,
  } = {}) => {
    const qs = new URLSearchParams();
    if (q) qs.set('q', q);
    if (author) qs.set('author', author);
    if (subject) qs.set('subject', subject);
    if (language) qs.set('language', language);
    if (source && source !== 'all') qs.set('source', source);
    if (access && access !== 'all') qs.set('access', access);
    qs.set('page', String(page));
    qs.set('limit', String(limit));
    return request(`/api/catalog/search?${qs.toString()}`);
  },

  book: (id) => request(`/api/catalog/books/${id}`),

  categories: () => request('/api/catalog/categories'),

  featured: (limit = 12) => request(`/api/catalog/featured?limit=${limit}`),

  fetchContentBuffer: async (catalogBookId, format = 'epub') => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 60000);
    const headers = {};
    const token = tokenStore.get();
    if (token) headers.Authorization = `Bearer ${token}`;

    let res;
    try {
      res = await fetch(
        `${BASE_URL}/api/catalog/books/${catalogBookId}/content?format=${encodeURIComponent(format)}`,
        { headers, signal: controller.signal }
      );
    } catch {
      clearTimeout(timer);
      throw new ApiError('Network error while loading book file', 0, 'NETWORK');
    }
    clearTimeout(timer);

    if (res.status === 401) {
      tokenStore.clear();
      window.dispatchEvent(new Event('readtrack:unauthorized'));
      throw new ApiError('Unauthorized', 401, 'UNAUTHORIZED');
    }

    if (!res.ok) {
      const errJson = await res.json().catch(() => null);
      throw new ApiError(
        errJson?.message || `HTTP ${res.status}`,
        res.status,
        errJson?.code || (res.status === 403 ? 'FORBIDDEN' : 'SERVER')
      );
    }

    return res.arrayBuffer();
  },
};

export const sessionsApi = {
  list: (libraryId) => {
    const qs = libraryId ? `?library_id=${encodeURIComponent(libraryId)}` : '';
    return request(`/api/reading-sessions${qs}`);
  },

  sync: (payload) =>
    request('/api/reading-sessions/sync', {
      method: 'POST',
      body: payload,
    }),

  syncKeepalive: (payload) => {
    const token = tokenStore.get();
    if (!token) return;
    fetch(`${BASE_URL}/api/reading-sessions/sync`, {
      method: 'POST',
      keepalive: true,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
    }).catch(() => {});
  },
};

export const bookmarksApi = {
  list: (libraryId) => {
    const qs = libraryId ? `?library_id=${encodeURIComponent(libraryId)}` : '';
    return request(`/api/bookmarks${qs}`);
  },

  create: (payload) =>
    request('/api/bookmarks', {
      method: 'POST',
      body: payload,
    }),

  remove: (id) => request(`/api/bookmarks/${id}`, { method: 'DELETE' }),
};

export const analyticsApi = {
  overview: () => request('/api/analytics/overview'),
};

export const libraryApi = {
  list: async ({ status = '', search = '', sort = 'recent' } = {}) => {
    const qs = new URLSearchParams();
    if (status && status !== 'all') qs.set('status', status);
    if (search) qs.set('search', search);
    if (sort) qs.set('sort', sort);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    const data = await request(`/api/library${suffix}`);
    return Array.isArray(data?.items) ? data.items : [];
  },

  get: (id) => request(`/api/library/${id}`),

  byCatalog: (catalogBookId) => request(`/api/library/by-catalog/${catalogBookId}`),

  save: async ({ catalog_book_id, shelf_status = 'want_to_read', preferred_format } = {}) => {
    const data = await request('/api/library', {
      method: 'POST',
      body: { catalog_book_id, shelf_status, preferred_format },
    });
    return data?.item;
  },

  update: async (id, payload) => {
    const data = await request(`/api/library/${id}`, {
      method: 'PATCH',
      body: payload,
    });
    return data?.item;
  },

  remove: (id) => request(`/api/library/${id}`, { method: 'DELETE' }),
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

  catalog: ({ search = '', source = '', access = '', visibility = '' } = {}) => {
    const qs = new URLSearchParams();
    if (search) qs.set('search', search);
    if (source && source !== 'all') qs.set('source', source);
    if (access && access !== 'all') qs.set('access', access);
    if (visibility && visibility !== 'all') qs.set('visibility', visibility);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request(`/api/admin/catalog${suffix}`);
  },

  moderateCatalog: (id, payload) =>
    request(`/api/admin/catalog/${id}/moderate`, {
      method: 'PATCH',
      body: payload,
    }),

  providerHealth: () => request('/api/admin/providers/health'),
};
