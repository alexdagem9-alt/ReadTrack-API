import crypto from 'node:crypto';
import pool from '../config/db.js';
import {
  getProvider,
  getProviderHealthSnapshot,
  listProviders,
  recordProviderError,
  recordProviderSuccess,
} from './bookProviders/providerRegistry.js';

const ACCESS_RANK = {
  verified_public_domain: 6,
  openly_licensed: 5,
  authorized_full_text: 4,
  external_preview: 3,
  metadata_only: 2,
  restricted: 1,
};

const SEARCH_CACHE_TTL_MINUTES = 15;
const DETAIL_CACHE_TTL_MINUTES = 360;

/**
 * Deduplicates normalized books across multiple external providers.
 * Always prioritizes verified readable editions (e.g. Gutenberg public-domain EPUB/PDF)
 * while merging missing metadata (covers, ISBNs, publication year, page counts).
 */
export function deduplicateCatalogBooks(books = []) {
  const byKey = new Map();
  const isbnIndex = new Map();

  for (const item of books) {
    if (!item || !item.canonical_key) continue;

    let matchKey = null;
    if (byKey.has(item.canonical_key)) {
      matchKey = item.canonical_key;
    } else if (item.isbn_13 && isbnIndex.has(`13:${item.isbn_13}`)) {
      matchKey = isbnIndex.get(`13:${item.isbn_13}`);
    } else if (item.isbn_10 && isbnIndex.has(`10:${item.isbn_10}`)) {
      matchKey = isbnIndex.get(`10:${item.isbn_10}`);
    }

    if (!matchKey) {
      byKey.set(item.canonical_key, { ...item });
      if (item.isbn_13) isbnIndex.set(`13:${item.isbn_13}`, item.canonical_key);
      if (item.isbn_10) isbnIndex.set(`10:${item.isbn_10}`, item.canonical_key);
      continue;
    }

    const existing = byKey.get(matchKey);
    const existingRank = (ACCESS_RANK[existing.reading_access] || 0) + (existing.rights_verified ? 10 : 0);
    const incomingRank = (ACCESS_RANK[item.reading_access] || 0) + (item.rights_verified ? 10 : 0);

    const primary = incomingRank > existingRank ? { ...item } : { ...existing };
    const secondary = incomingRank > existingRank ? existing : item;

    // Enrich non-rights metadata from secondary record without altering verified rights
    if (!primary.cover_url && secondary.cover_url) primary.cover_url = secondary.cover_url;
    if (!primary.description && secondary.description) primary.description = secondary.description;
    if (!primary.published_year && secondary.published_year) primary.published_year = secondary.published_year;
    if (!primary.page_count && secondary.page_count) primary.page_count = secondary.page_count;
    if (!primary.isbn_10 && secondary.isbn_10) primary.isbn_10 = secondary.isbn_10;
    if (!primary.isbn_13 && secondary.isbn_13) primary.isbn_13 = secondary.isbn_13;
    if ((!primary.subjects || primary.subjects.length === 0) && secondary.subjects?.length) {
      primary.subjects = secondary.subjects;
    }

    byKey.set(matchKey, primary);
  }

  return Array.from(byKey.values());
}

function buildCacheKey(prefix, params) {
  const canonical = JSON.stringify(params, Object.keys(params).sort());
  const hash = crypto.createHash('sha256').update(canonical).digest('hex').slice(0, 32);
  return `${prefix}:${hash}`;
}

async function readCache(cacheKey) {
  try {
    const res = await pool.query(
      `SELECT payload
       FROM book_provider_cache
       WHERE cache_key = $1 AND expires_at > NOW()`,
      [cacheKey]
    );
    if (res.rows.length === 0) return null;
    pool
      .query('UPDATE book_provider_cache SET hit_count = hit_count + 1, updated_at = NOW() WHERE cache_key = $1', [cacheKey])
      .catch(() => {});
    return res.rows[0].payload;
  } catch {
    return null;
  }
}

async function writeCache(cacheKey, provider, queryParams, payload, ttlMinutes) {
  try {
    await pool.query(
      `INSERT INTO book_provider_cache (cache_key, provider, query_params, payload, expires_at)
       VALUES ($1, $2, $3, $4, NOW() + make_interval(mins => $5))
       ON CONFLICT (cache_key) DO UPDATE
       SET payload = EXCLUDED.payload,
           query_params = EXCLUDED.query_params,
           expires_at = EXCLUDED.expires_at,
           updated_at = NOW()`,
      [cacheKey, provider, JSON.stringify(queryParams), JSON.stringify(payload), ttlMinutes]
    );
  } catch {
    // Cache writes are best-effort and must not fail search responses
  }
}

export async function upsertCatalogBooks(books = []) {
  const persisted = [];
  for (const book of books) {
    if (!book.source || !book.source_id) continue;
    const res = await pool.query(
      `INSERT INTO catalog_books (
        source, source_id, canonical_key, title, subtitle, authors, description,
        subjects, categories, language, published_year, isbn_10, isbn_13,
        cover_url, page_count, download_count, copyright_status, license_type,
        rights_verified, reading_access, reading_url, epub_url, pdf_url,
        formats, download_allowed, attribution, rights_checked_at
      )
      VALUES (
        $1, $2, $3, $4, $5, $6, $7,
        $8, $9, $10, $11, $12, $13,
        $14, $15, $16, $17, $18,
        $19, $20, $21, $22, $23,
        $24, $25, $26, $27
      )
      ON CONFLICT (source, source_id) DO UPDATE SET
        canonical_key = EXCLUDED.canonical_key,
        title = EXCLUDED.title,
        subtitle = COALESCE(EXCLUDED.subtitle, catalog_books.subtitle),
        authors = EXCLUDED.authors,
        description = COALESCE(EXCLUDED.description, catalog_books.description),
        subjects = CASE WHEN jsonb_array_length(EXCLUDED.subjects) > 0 THEN EXCLUDED.subjects ELSE catalog_books.subjects END,
        categories = CASE WHEN jsonb_array_length(EXCLUDED.categories) > 0 THEN EXCLUDED.categories ELSE catalog_books.categories END,
        language = EXCLUDED.language,
        published_year = COALESCE(EXCLUDED.published_year, catalog_books.published_year),
        isbn_10 = COALESCE(EXCLUDED.isbn_10, catalog_books.isbn_10),
        isbn_13 = COALESCE(EXCLUDED.isbn_13, catalog_books.isbn_13),
        cover_url = COALESCE(EXCLUDED.cover_url, catalog_books.cover_url),
        page_count = COALESCE(EXCLUDED.page_count, catalog_books.page_count),
        download_count = GREATEST(catalog_books.download_count, EXCLUDED.download_count),
        copyright_status = CASE WHEN catalog_books.moderated_by IS NOT NULL THEN catalog_books.copyright_status ELSE EXCLUDED.copyright_status END,
        license_type = CASE WHEN catalog_books.moderated_by IS NOT NULL THEN catalog_books.license_type ELSE EXCLUDED.license_type END,
        rights_verified = CASE WHEN catalog_books.moderated_by IS NOT NULL THEN catalog_books.rights_verified ELSE EXCLUDED.rights_verified END,
        reading_access = CASE WHEN catalog_books.moderated_by IS NOT NULL THEN catalog_books.reading_access ELSE EXCLUDED.reading_access END,
        reading_url = CASE WHEN catalog_books.moderated_by IS NOT NULL THEN catalog_books.reading_url ELSE EXCLUDED.reading_url END,
        epub_url = CASE WHEN catalog_books.moderated_by IS NOT NULL THEN catalog_books.epub_url ELSE EXCLUDED.epub_url END,
        pdf_url = CASE WHEN catalog_books.moderated_by IS NOT NULL THEN catalog_books.pdf_url ELSE EXCLUDED.pdf_url END,
        formats = CASE WHEN catalog_books.moderated_by IS NOT NULL THEN catalog_books.formats ELSE EXCLUDED.formats END,
        download_allowed = CASE WHEN catalog_books.moderated_by IS NOT NULL THEN catalog_books.download_allowed ELSE EXCLUDED.download_allowed END,
        attribution = CASE WHEN catalog_books.moderated_by IS NOT NULL THEN catalog_books.attribution ELSE EXCLUDED.attribution END,
        rights_checked_at = CASE WHEN catalog_books.moderated_by IS NOT NULL THEN catalog_books.rights_checked_at ELSE EXCLUDED.rights_checked_at END,
        updated_at = CURRENT_TIMESTAMP
      RETURNING *`,
      [
        book.source,
        book.source_id,
        book.canonical_key,
        book.title,
        book.subtitle,
        JSON.stringify(book.authors || []),
        book.description,
        JSON.stringify(book.subjects || []),
        JSON.stringify(book.categories || []),
        book.language || 'en',
        book.published_year,
        book.isbn_10,
        book.isbn_13,
        book.cover_url,
        book.page_count,
        book.download_count || 0,
        book.copyright_status,
        book.license_type,
        book.rights_verified,
        book.reading_access,
        book.reading_url,
        book.epub_url,
        book.pdf_url,
        JSON.stringify(book.formats || {}),
        book.download_allowed,
        book.attribution,
        book.rights_checked_at,
      ]
    );

    if (res.rows[0] && !res.rows[0].is_hidden) {
      persisted.push(res.rows[0]);
    }
  }
  return persisted;
}

async function searchLocalCatalogFallback({ q = '', subject = '', language = '', page = 1, limit = 20 }) {
  const conditions = ['is_hidden = FALSE'];
  const params = [];

  if (q) {
    params.push(`%${q}%`);
    conditions.push(`(title ILIKE $${params.length} OR authors::text ILIKE $${params.length} OR subjects::text ILIKE $${params.length})`);
  }
  if (subject) {
    params.push(`%${subject}%`);
    conditions.push(`(subjects::text ILIKE $${params.length} OR categories::text ILIKE $${params.length})`);
  }
  if (language) {
    params.push(language.toLowerCase());
    conditions.push(`language = $${params.length}`);
  }

  const offset = (page - 1) * limit;
  params.push(limit, offset);
  const where = conditions.join(' AND ');

  const res = await pool.query(
    `SELECT *
     FROM catalog_books
     WHERE ${where}
     ORDER BY is_featured DESC, rights_verified DESC, download_count DESC, id DESC
     LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  );

  return res.rows;
}

export async function searchCatalog({
  q = '',
  author = '',
  subject = '',
  language = '',
  source = 'all',
  access = 'all',
  page = 1,
  limit = 20,
} = {}) {
  const cleanQ = String(q || '').trim().slice(0, 120);
  const cleanAuthor = String(author || '').trim().slice(0, 100);
  const cleanSubject = String(subject || '').trim().slice(0, 80);
  const cleanLang = String(language || '').trim().toLowerCase().slice(0, 10);
  const safePage = Math.max(1, Math.min(50, Number.parseInt(page, 10) || 1));
  const safeLimit = Math.max(1, Math.min(40, Number.parseInt(limit, 10) || 20));

  const queryParams = {
    q: cleanQ,
    author: cleanAuthor,
    subject: cleanSubject,
    language: cleanLang,
    source,
    page: safePage,
    limit: safeLimit,
  };
  const cacheKey = buildCacheKey('search', queryParams);

  let mergedBooks = null;
  let providerWarnings = [];
  let fromCache = false;

  const cached = await readCache(cacheKey);
  if (cached && Array.isArray(cached.bookIds)) {
    const dbRes = await pool.query(
      `SELECT * FROM catalog_books WHERE id = ANY($1) AND is_hidden = FALSE`,
      [cached.bookIds]
    );
    const byId = new Map(dbRes.rows.map((r) => [r.id, r]));
    mergedBooks = cached.bookIds.map((id) => byId.get(id)).filter(Boolean);
    fromCache = true;
  }

  if (!mergedBooks) {
    const selectedProviders =
      source && source !== 'all'
        ? [getProvider(source)].filter(Boolean)
        : listProviders();

    const effectiveQuery = [cleanQ, cleanAuthor].filter(Boolean).join(' ').trim();
    const settled = await Promise.all(
      selectedProviders.map(async (provider) => {
        const t0 = Date.now();
        try {
          const out = await provider.search({
            q: effectiveQuery,
            author: cleanAuthor,
            subject: cleanSubject,
            language: cleanLang,
            page: safePage,
            limit: safeLimit,
          });
          recordProviderSuccess(provider.id, Date.now() - t0);
          return out.items || [];
        } catch (err) {
          recordProviderError(provider.id, err.message, Date.now() - t0);
          providerWarnings.push({ provider: provider.id, message: err.message });
          return [];
        }
      })
    );

    const combined = settled.flat();
    const deduplicated = deduplicateCatalogBooks(combined);

    if (deduplicated.length > 0) {
      mergedBooks = await upsertCatalogBooks(deduplicated);
      await writeCache(
        cacheKey,
        source || 'all',
        queryParams,
        { bookIds: mergedBooks.map((b) => b.id) },
        SEARCH_CACHE_TTL_MINUTES
      );
    } else {
      mergedBooks = await searchLocalCatalogFallback({
        q: effectiveQuery,
        subject: cleanSubject,
        language: cleanLang,
        page: safePage,
        limit: safeLimit,
      });
    }
  }

  let filtered = mergedBooks;
  if (access === 'readable') {
    filtered = filtered.filter(
      (b) => b.rights_verified && ['verified_public_domain', 'openly_licensed', 'authorized_full_text'].includes(b.reading_access)
    );
  } else if (access && access !== 'all') {
    filtered = filtered.filter((b) => b.reading_access === access);
  }

  return {
    page: safePage,
    limit: safeLimit,
    count: filtered.length,
    fromCache,
    warnings: providerWarnings,
    books: filtered.slice(0, safeLimit),
  };
}

export async function getCatalogBookById(catalogBookId) {
  const id = Number.parseInt(catalogBookId, 10);
  if (!Number.isInteger(id) || id <= 0) return null;

  const res = await pool.query(
    `SELECT * FROM catalog_books WHERE id = $1 AND is_hidden = FALSE`,
    [id]
  );
  if (res.rows.length === 0) return null;

  const row = res.rows[0];
  if (!row.description) {
    const cacheKey = buildCacheKey('detail', { source: row.source, source_id: row.source_id });
    const cachedDetail = await readCache(cacheKey);
    if (!cachedDetail) {
      const provider = getProvider(row.source);
      if (provider) {
        const t0 = Date.now();
        try {
          const fresh = await provider.getById(row.source_id);
          recordProviderSuccess(provider.id, Date.now() - t0);
          const [updated] = await upsertCatalogBooks([fresh]);
          await writeCache(cacheKey, row.source, { id: row.source_id }, { enriched: true }, DETAIL_CACHE_TTL_MINUTES);
          if (updated) return updated;
        } catch (err) {
          recordProviderError(provider.id, err.message, Date.now() - t0);
        }
      }
    }
  }

  return row;
}

export async function getFeaturedCatalogBooks(limit = 12) {
  const safeLimit = Math.max(1, Math.min(24, Number.parseInt(limit, 10) || 12));
  const res = await pool.query(
    `SELECT *
     FROM catalog_books
     WHERE is_hidden = FALSE
       AND (is_featured = TRUE OR rights_verified = TRUE)
     ORDER BY is_featured DESC, rights_verified DESC, download_count DESC, id ASC
     LIMIT $1`,
    [safeLimit]
  );

  if (res.rows.length >= Math.min(6, safeLimit)) {
    return res.rows;
  }

  // Warm a brand-new database with popular public-domain classics from Project Gutenberg
  const seeded = await searchCatalog({ q: '', source: 'gutenberg', page: 1, limit: safeLimit });
  return seeded.books;
}

const CURATED_CATEGORIES = [
  'Fiction',
  'Classics',
  'Science Fiction',
  'History',
  'Philosophy',
  'Biography',
  'Poetry',
  'Adventure',
  'Romance',
  'Drama',
  'Mystery',
  'Science',
];

const SUPPORTED_CATALOG_LANGUAGES = [
  { code: 'en', label: 'English' },
  { code: 'es', label: 'Español' },
  { code: 'fr', label: 'Français' },
  { code: 'de', label: 'Deutsch' },
  { code: 'ar', label: 'العربية' },
  { code: 'am', label: 'አማርኛ' },
  { code: 'it', label: 'Italiano' },
  { code: 'pt', label: 'Português' },
];

export async function getCatalogCategoriesAndLanguages() {
  const [catRes, langRes] = await Promise.all([
    pool.query(`
      SELECT elem AS name, COUNT(*)::int AS count
      FROM catalog_books, jsonb_array_elements_text(categories) AS elem
      WHERE is_hidden = FALSE
      GROUP BY elem
      ORDER BY count DESC, elem ASC
      LIMIT 16
    `).catch(() => ({ rows: [] })),
    pool.query(`
      SELECT language AS code, COUNT(*)::int AS count
      FROM catalog_books
      WHERE is_hidden = FALSE
      GROUP BY language
      ORDER BY count DESC, language ASC
      LIMIT 16
    `).catch(() => ({ rows: [] })),
  ]);

  const seenCats = new Set();
  const categories = [];
  for (const row of catRes.rows) {
    const clean = String(row.name || '').trim();
    if (!clean || seenCats.has(clean.toLowerCase())) continue;
    seenCats.add(clean.toLowerCase());
    categories.push({ name: clean, count: row.count });
  }
  for (const fallback of CURATED_CATEGORIES) {
    if (!seenCats.has(fallback.toLowerCase())) {
      seenCats.add(fallback.toLowerCase());
      categories.push({ name: fallback, count: 0 });
    }
  }

  const langCounts = new Map(langRes.rows.map((r) => [r.code, r.count]));
  const languages = SUPPORTED_CATALOG_LANGUAGES.map((l) => ({
    ...l,
    count: langCounts.get(l.code) || 0,
  }));

  return {
    categories: categories.slice(0, 18),
    languages,
  };
}

export async function runProviderHealthChecks() {
  const providers = listProviders();
  const checks = await Promise.all(
    providers.map(async (p) => {
      const result = await p.healthCheck();
      if (result.ok) {
        recordProviderSuccess(p.id, result.latencyMs);
      } else {
        recordProviderError(p.id, result.error || `HTTP ${result.statusCode}`, result.latencyMs);
      }
      return result;
    })
  );
  return {
    checks,
    snapshots: getProviderHealthSnapshot(),
  };
}
