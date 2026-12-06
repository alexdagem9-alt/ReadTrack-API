import { classifyOpenLibraryRights } from '../../utils/rightsClassifier.js';
import { ALLOWED_PROVIDER_API_HOSTS, safeHttpsGet, sanitizePlainText } from '../../utils/urlSecurity.js';
import { normalizeCatalogBook, normalizeLanguageCode, toOpenLibraryLanguageCode } from './normalizer.js';

const SEARCH_FIELDS = [
  'key',
  'title',
  'subtitle',
  'author_name',
  'first_publish_year',
  'cover_i',
  'isbn',
  'subject',
  'language',
  'ebook_access',
  'public_scan_b',
  'number_of_pages_median',
].join(',');

function extractIsbns(isbnList = []) {
  if (!Array.isArray(isbnList)) return { isbn_10: null, isbn_13: null };
  let isbn_10 = null;
  let isbn_13 = null;
  for (const raw of isbnList) {
    const clean = String(raw || '').replace(/[^0-9Xx]/g, '');
    if (clean.length === 13 && !isbn_13) isbn_13 = clean;
    if (clean.length === 10 && !isbn_10) isbn_10 = clean;
    if (isbn_10 && isbn_13) break;
  }
  return { isbn_10, isbn_13 };
}

function normalizeWorkId(rawKey) {
  const match = String(rawKey || '').match(/(OL\d+W)/i);
  return match ? match[1].toUpperCase() : null;
}

function normalizeSearchDoc(doc) {
  const workId = normalizeWorkId(doc.key);
  if (!workId || !doc.title) return null;

  const { isbn_10, isbn_13 } = extractIsbns(doc.isbn);
  const coverUrl = Number.isInteger(doc.cover_i)
    ? `https://covers.openlibrary.org/b/id/${doc.cover_i}-M.jpg`
    : null;

  const langCode = Array.isArray(doc.language) && doc.language.length > 0
    ? normalizeLanguageCode(doc.language[0])
    : 'en';

  const rights = classifyOpenLibraryRights({
    workKey: `/works/${workId}`,
    ebookAccess: doc.ebook_access,
    publicScan: doc.public_scan_b === true,
  });

  const subjects = Array.isArray(doc.subject) ? doc.subject.slice(0, 12) : [];

  return normalizeCatalogBook({
    source: 'open_library',
    source_id: workId,
    title: doc.title,
    subtitle: doc.subtitle || null,
    authors: Array.isArray(doc.author_name) ? doc.author_name.map((name) => ({ name })) : [],
    description: null,
    subjects,
    categories: subjects.slice(0, 5),
    language: langCode,
    published_year: Number.isInteger(doc.first_publish_year) ? doc.first_publish_year : null,
    isbn_10,
    isbn_13,
    cover_url: coverUrl,
    page_count: Number.isInteger(doc.number_of_pages_median) ? doc.number_of_pages_median : null,
    formats: {},
    ...rights,
  });
}

export const openLibraryProvider = {
  id: 'open_library',
  name: 'Open Library',
  supportsFullText: false,

  async search({ q = '', author = '', subject = '', language = '', page = 1, limit = 20 } = {}) {
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (author) params.set('author', author);
    if (subject) params.set('subject', subject);

    const olLang = language ? toOpenLibraryLanguageCode(language) : null;
    if (olLang) params.set('language', olLang);

    // Respect Open Library API guidelines: skip unprompted generic queries when no search terms exist
    if (!q && !author && !subject) {
      return {
        provider: 'open_library',
        mechanism: 'open_library_search_api',
        totalCount: 0,
        items: [],
      };
    }

    params.set('page', String(Math.max(1, page)));
    params.set('limit', String(Math.min(40, Math.max(1, limit))));
    params.set('fields', SEARCH_FIELDS);

    const url = `https://openlibrary.org/search.json?${params.toString()}`;
    const res = await safeHttpsGet(url, {
      allowedHosts: ALLOWED_PROVIDER_API_HOSTS,
      timeoutMs: 15000,
      headers: { Accept: 'application/json' },
    });

    if (res.statusCode !== 200) {
      throw new Error(`Open Library returned HTTP ${res.statusCode}`);
    }

    const data = JSON.parse(res.body.toString('utf8'));
    const docs = Array.isArray(data.docs) ? data.docs : [];
    const items = docs.map(normalizeSearchDoc).filter(Boolean);

    return {
      provider: 'open_library',
      mechanism: 'open_library_search_api',
      totalCount: Number.isInteger(data.numFound) ? data.numFound : items.length,
      items: items.slice(0, limit),
    };
  },

  async getById(sourceId) {
    const workId = normalizeWorkId(sourceId);
    if (!workId) {
      throw new Error('Invalid Open Library Work ID');
    }

    const [workRes, searchRes] = await Promise.all([
      safeHttpsGet(`https://openlibrary.org/works/${workId}.json`, {
        allowedHosts: ALLOWED_PROVIDER_API_HOSTS,
        timeoutMs: 15000,
        headers: { Accept: 'application/json' },
      }),
      safeHttpsGet(
        `https://openlibrary.org/search.json?q=key:/works/${workId}&limit=1&fields=${SEARCH_FIELDS}`,
        {
          allowedHosts: ALLOWED_PROVIDER_API_HOSTS,
          timeoutMs: 15000,
          headers: { Accept: 'application/json' },
        }
      ).catch(() => null),
    ]);

    if (workRes.statusCode !== 200) {
      throw new Error(`Open Library work ${workId} not found (HTTP ${workRes.statusCode})`);
    }

    const work = JSON.parse(workRes.body.toString('utf8'));
    const rawDesc =
      typeof work.description === 'string'
        ? work.description
        : work.description && typeof work.description.value === 'string'
        ? work.description.value
        : null;

    let coverUrl = null;
    if (Array.isArray(work.covers) && work.covers.length > 0 && Number.isInteger(work.covers[0]) && work.covers[0] > 0) {
      coverUrl = `https://covers.openlibrary.org/b/id/${work.covers[0]}-M.jpg`;
    }

    let searchDoc = null;
    if (searchRes && searchRes.statusCode === 200) {
      const sj = JSON.parse(searchRes.body.toString('utf8'));
      searchDoc = Array.isArray(sj.docs) && sj.docs[0] ? sj.docs[0] : null;
    }

    const rights = classifyOpenLibraryRights({
      workKey: `/works/${workId}`,
      ebookAccess: searchDoc?.ebook_access || '',
      publicScan: searchDoc?.public_scan_b === true,
    });

    const { isbn_10, isbn_13 } = extractIsbns(searchDoc?.isbn);

    return normalizeCatalogBook({
      source: 'open_library',
      source_id: workId,
      title: work.title || searchDoc?.title || 'Untitled',
      subtitle: work.subtitle || searchDoc?.subtitle || null,
      authors: Array.isArray(searchDoc?.author_name)
        ? searchDoc.author_name.map((name) => ({ name }))
        : [],
      description: rawDesc ? sanitizePlainText(rawDesc, 4000) : null,
      subjects: Array.isArray(work.subjects) ? work.subjects : searchDoc?.subject || [],
      categories: Array.isArray(work.subjects) ? work.subjects.slice(0, 6) : [],
      language: Array.isArray(searchDoc?.language) && searchDoc.language[0]
        ? normalizeLanguageCode(searchDoc.language[0])
        : 'en',
      published_year: Number.isInteger(searchDoc?.first_publish_year)
        ? searchDoc.first_publish_year
        : null,
      isbn_10,
      isbn_13,
      cover_url: coverUrl || (Number.isInteger(searchDoc?.cover_i)
        ? `https://covers.openlibrary.org/b/id/${searchDoc.cover_i}-M.jpg`
        : null),
      page_count: Number.isInteger(searchDoc?.number_of_pages_median)
        ? searchDoc.number_of_pages_median
        : null,
      formats: {},
      ...rights,
    });
  },

  async healthCheck() {
    const start = Date.now();
    try {
      const res = await safeHttpsGet(
        'https://openlibrary.org/works/OL102749W.json',
        {
          allowedHosts: ALLOWED_PROVIDER_API_HOSTS,
          timeoutMs: 15000,
        }
      );
      return {
        provider: 'open_library',
        ok: res.statusCode === 200,
        statusCode: res.statusCode,
        latencyMs: Date.now() - start,
      };
    } catch (err) {
      return {
        provider: 'open_library',
        ok: false,
        error: err.message,
        latencyMs: Date.now() - start,
      };
    }
  },
};
