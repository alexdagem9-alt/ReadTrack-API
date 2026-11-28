// Pure helpers to aggregate books with reading_progress rows and compute cover palettes & dates.

const COVER_PALETTES = [
  { bg: '#1e3a5f', spine: '#132742', accent: '#f59e0b', text: '#f8fafc' },
  { bg: '#2f4f4f', spine: '#1d3434', accent: '#e2a355', text: '#f8fafc' },
  { bg: '#5b2333', spine: '#3d1521', accent: '#f3c68f', text: '#fdf8f6' },
  { bg: '#3b4252', spine: '#282d39', accent: '#88c0d0', text: '#eceff4' },
  { bg: '#4a3728', spine: '#302218', accent: '#eab308', text: '#faf6f0' },
  { bg: '#2b4570', spine: '#1c2e4c', accent: '#a8d0e6', text: '#f8fafc' },
  { bg: '#3f4e3a', spine: '#283324', accent: '#d9b44a', text: '#f7f9f5' },
  { bg: '#483248', spine: '#2e1e2e', accent: '#f0b6d5', text: '#faf6fa' },
];

export function getBookPalette(title = '', author = '') {
  const seed = `${title}:${author}`;
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return COVER_PALETTES[hash % COVER_PALETTES.length];
}

export function localIsoDate(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function extractDateKey(row) {
  const raw = row?.reading_date || row?.created_at;
  if (!raw) return null;
  if (typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}/.test(raw)) {
    return raw.slice(0, 10);
  }
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? null : localIsoDate(d);
}

export function enrichBooks(books = [], progress = []) {
  const byBook = new Map();
  for (const entry of progress) {
    const prev = byBook.get(entry.book_id) || 0;
    byBook.set(entry.book_id, prev + (Number(entry.pages_read) || 0));
  }

  return books.map((book) => {
    const totalPages = Number(book.total_pages) || 0;
    const pagesRead = byBook.get(book.id) || 0;
    const remaining = Math.max(0, totalPages - pagesRead);
    const rawPct = totalPages > 0 ? Math.round((pagesRead / totalPages) * 100) : 0;
    const percent = Math.min(100, rawPct);
    const status =
      totalPages > 0 && pagesRead >= totalPages
        ? 'completed'
        : pagesRead > 0
        ? 'reading'
        : 'unread';

    return {
      ...book,
      total_pages: totalPages,
      pagesRead,
      remaining,
      percent,
      rawPct,
      status,
    };
  });
}

export function build14DaySeries(progress = []) {
  const counts = new Map();
  for (const row of progress) {
    const key = extractDateKey(row);
    if (!key) continue;
    counts.set(key, (counts.get(key) || 0) + (Number(row.pages_read) || 0));
  }

  const days = [];
  const today = new Date();
  for (let i = 13; i >= 0; i -= 1) {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i);
    const key = localIsoDate(d);
    days.push({
      dateKey: key,
      dateObj: d,
      pages: counts.get(key) || 0,
    });
  }
  return days;
}

export function formatApiError(err, t) {
  if (!err) return '';
  if (err.code === 'NETWORK') return t('errors.network');
  if (err.code === 'RATE_LIMITED' || err.status === 429) return t('errors.rateLimit');
  if (err.code === 'UNAUTHORIZED' || err.status === 401) return t('errors.unauthorized');
  if (err.code === 'MAINTENANCE_MODE') return t('errors.maintenanceMode');
  if (err.code === 'SERVICE_DISABLED' || err.status === 503) return t('errors.serviceDisabled');
  if (err.code === 'SERVER' || err.status >= 500) return t('errors.server');

  const msg = String(err.message || '');
  if (msg.includes('Email already exists')) return t('auth.emailExists');
  if (msg.includes('Invalid email or password')) return t('auth.invalidCredentials');
  if (msg.includes('Account is deactivated')) return t('auth.accountDeactivated');
  if (msg.includes('cannot exceed total book pages')) return t('detail.exceedsTotalPages', { total: '' }).replace(' ()', '');
  if (msg.includes('Too many authentication attempts')) return t('auth.rateLimited');
  return msg || t('errors.server');
}
