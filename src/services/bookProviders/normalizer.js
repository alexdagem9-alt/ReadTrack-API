import { ALLOWED_MEDIA_HOSTS, sanitizeExternalUrl, sanitizePlainText } from '../../utils/urlSecurity.js';

const ISO_639_MAP = {
  eng: 'en',
  en: 'en',
  spa: 'es',
  es: 'es',
  fre: 'fr',
  fra: 'fr',
  fr: 'fr',
  ger: 'de',
  deu: 'de',
  de: 'de',
  ara: 'ar',
  ar: 'ar',
  amh: 'am',
  am: 'am',
  ita: 'it',
  it: 'it',
  por: 'pt',
  pt: 'pt',
  rus: 'ru',
  ru: 'ru',
  chi: 'zh',
  zho: 'zh',
  zh: 'zh',
  jpn: 'ja',
  ja: 'ja',
  lat: 'la',
  la: 'la',
  gre: 'el',
  ell: 'el',
  el: 'el',
  dut: 'nl',
  nld: 'nl',
  nl: 'nl',
};

const TWO_TO_THREE_LANG = {
  en: 'eng',
  es: 'spa',
  fr: 'fre',
  de: 'ger',
  ar: 'ara',
  am: 'amh',
  it: 'ita',
  pt: 'por',
  ru: 'rus',
  zh: 'chi',
  ja: 'jpn',
  la: 'lat',
  nl: 'dut',
};

export function normalizeLanguageCode(code) {
  if (typeof code !== 'string') return 'en';
  const cleaned = code.trim().toLowerCase().split(/[-_]/)[0];
  return ISO_639_MAP[cleaned] || (cleaned.length <= 8 ? cleaned : 'en');
}

export function toOpenLibraryLanguageCode(code) {
  if (typeof code !== 'string') return null;
  const two = normalizeLanguageCode(code);
  return TWO_TO_THREE_LANG[two] || (two.length === 3 ? two : null);
}

/**
 * Converts "Austen, Jane" -> "Jane Austen" so author names match consistently across providers.
 */
export function normalizeAuthorName(rawName) {
  const clean = sanitizePlainText(rawName, 160);
  if (!clean) return '';
  if (clean.includes(',')) {
    const parts = clean.split(',').map((p) => p.trim()).filter(Boolean);
    if (parts.length === 2 && parts[0] && parts[1]) {
      return `${parts[1]} ${parts[0]}`.trim();
    }
  }
  return clean;
}

function slugSegment(text) {
  return String(text || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Builds a deterministic cross-provider deduplication key using normalized title + primary author.
 * Strips parenthetical/subtitle noise where helpful while preserving distinct works.
 */
export function buildCanonicalKey({ title, authors = [] }) {
  const rawFirstAuthor = Array.isArray(authors) && authors.length > 0
    ? (authors[0]?.name || authors[0] || '')
    : '';
  const firstAuthor = slugSegment(normalizeAuthorName(rawFirstAuthor));
  let rawBase = String(title || '').split(/[:;]/)[0];
  if (firstAuthor) {
    const escapedAuthor = firstAuthor.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    rawBase = slugSegment(rawBase).replace(new RegExp(`\\s+by\\s+${escapedAuthor}$`), '');
  }
  const baseTitle = slugSegment(rawBase);
  const combined = `${baseTitle}::${firstAuthor}`.slice(0, 250);
  return combined || 'unknown::unknown';
}

export function sanitizeStringList(items, limit = 15, itemMaxLen = 120) {
  if (!Array.isArray(items)) return [];
  const seen = new Set();
  const out = [];
  for (const raw of items) {
    const clean = sanitizePlainText(String(raw || ''), itemMaxLen);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= limit) break;
  }
  return out;
}

export function normalizeCatalogBook(input) {
  const title = sanitizePlainText(input.title, 480) || 'Untitled';
  const subtitle = input.subtitle ? sanitizePlainText(input.subtitle, 480) : null;
  const authors = Array.isArray(input.authors)
    ? input.authors
        .map((a) => {
          if (typeof a === 'string') {
            const name = normalizeAuthorName(a);
            return name ? { name } : null;
          }
          if (a && typeof a.name === 'string') {
            const name = normalizeAuthorName(a.name);
            if (!name) return null;
            return {
              name,
              ...(Number.isInteger(a.birth_year) ? { birth_year: a.birth_year } : {}),
              ...(Number.isInteger(a.death_year) ? { death_year: a.death_year } : {}),
            };
          }
          return null;
        })
        .filter(Boolean)
        .slice(0, 12)
    : [];

  const canonical_key = buildCanonicalKey({ title, authors });
  const cover_url = sanitizeExternalUrl(input.cover_url, ALLOWED_MEDIA_HOSTS);

  const sanitizedFormats = {};
  if (input.formats && typeof input.formats === 'object') {
    for (const [key, val] of Object.entries(input.formats)) {
      const safe = sanitizeExternalUrl(val, ALLOWED_MEDIA_HOSTS);
      if (safe) sanitizedFormats[String(key).slice(0, 80)] = safe;
    }
  }

  return {
    source: String(input.source || '').trim().toLowerCase().slice(0, 40),
    source_id: String(input.source_id || '').trim().slice(0, 120),
    canonical_key,
    title,
    subtitle,
    authors,
    description: input.description ? sanitizePlainText(input.description, 4000) : null,
    subjects: sanitizeStringList(input.subjects, 15, 120),
    categories: sanitizeStringList(input.categories, 10, 100),
    language: normalizeLanguageCode(input.language || 'en'),
    published_year: Number.isInteger(input.published_year) ? input.published_year : null,
    isbn_10: input.isbn_10 ? sanitizePlainText(String(input.isbn_10), 20) : null,
    isbn_13: input.isbn_13 ? sanitizePlainText(String(input.isbn_13), 20) : null,
    cover_url,
    page_count: Number.isInteger(input.page_count) && input.page_count > 0 ? input.page_count : null,
    download_count: Number.isInteger(input.download_count) && input.download_count >= 0 ? input.download_count : 0,
    copyright_status: sanitizePlainText(input.copyright_status || 'unknown', 60) || 'unknown',
    license_type: input.license_type ? sanitizePlainText(input.license_type, 120) : null,
    rights_verified: Boolean(input.rights_verified),
    reading_access: input.reading_access || 'metadata_only',
    reading_url: sanitizeExternalUrl(input.reading_url, ALLOWED_MEDIA_HOSTS),
    epub_url: sanitizeExternalUrl(input.epub_url, ALLOWED_MEDIA_HOSTS),
    pdf_url: sanitizeExternalUrl(input.pdf_url, ALLOWED_MEDIA_HOSTS),
    formats: sanitizedFormats,
    download_allowed: Boolean(input.download_allowed),
    attribution: input.attribution ? sanitizePlainText(input.attribution, 500) : null,
    rights_checked_at: input.rights_checked_at || new Date().toISOString(),
  };
}
