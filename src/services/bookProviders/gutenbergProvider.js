import { classifyGutenbergRights } from '../../utils/rightsClassifier.js';
import { ALLOWED_PROVIDER_API_HOSTS, safeHttpsGet, sanitizePlainText } from '../../utils/urlSecurity.js';
import { normalizeCatalogBook, normalizeLanguageCode } from './normalizer.js';

function decodeXmlEntities(str) {
  if (typeof str !== 'string') return '';
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'");
}

function extractXmlTag(block, tagName) {
  const escaped = tagName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = block.match(new RegExp(`<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)</${escaped}>`, 'i'));
  return match ? decodeXmlEntities(match[1]).trim() : '';
}

function parseXmlAttributes(attrString) {
  const attrs = {};
  const re = /([a-zA-Z0-9:_-]+)\s*=\s*"([^"]*)"/g;
  let m;
  while ((m = re.exec(attrString)) !== null) {
    attrs[m[1]] = decodeXmlEntities(m[2]);
  }
  return attrs;
}

function pickBestEpubUrl(formats = {}) {
  return (
    formats['application/epub+zip'] ||
    formats['application/epub3+zip'] ||
    null
  );
}

function pickBestPdfUrl(formats = {}) {
  return formats['application/pdf'] || null;
}

function normalizeGutendexItem(item) {
  const sourceId = String(item.id);
  const formats = item.formats && typeof item.formats === 'object' ? item.formats : {};
  const epubUrl = pickBestEpubUrl(formats);
  const pdfUrl = pickBestPdfUrl(formats);
  const readingUrl = `https://www.gutenberg.org/ebooks/${sourceId}`;

  const rights = classifyGutenbergRights({
    sourceId,
    copyrightFlag: item.copyright,
    rightsText: item.copyright === false ? 'Public domain in the USA.' : item.copyright === true ? 'Copyrighted' : '',
    epubUrl,
    pdfUrl,
    readingUrl,
  });

  const cleanBookshelves = Array.isArray(item.bookshelves)
    ? item.bookshelves.map((b) => String(b).replace(/^Category:\s*/i, '').trim())
    : [];

  return normalizeCatalogBook({
    source: 'gutenberg',
    source_id: sourceId,
    title: item.title,
    authors: item.authors || [],
    description: Array.isArray(item.summaries) && item.summaries.length > 0 ? item.summaries[0] : null,
    subjects: item.subjects || [],
    categories: cleanBookshelves,
    language: Array.isArray(item.languages) && item.languages.length > 0 ? item.languages[0] : 'en',
    cover_url: formats['image/jpeg'] || null,
    download_count: Number.isInteger(item.download_count) ? item.download_count : 0,
    formats: {
      ...(epubUrl ? { epub: epubUrl } : {}),
      ...(pdfUrl ? { pdf: pdfUrl } : {}),
      ...(formats['text/html'] ? { html: formats['text/html'] } : {}),
    },
    ...rights,
  });
}

function parseOpdsFeed(xmlText) {
  const entries = [];
  const entryRegex = /<entry>([\s\S]*?)<\/entry>/gi;
  let match;

  while ((match = entryRegex.exec(xmlText)) !== null) {
    const entryXml = match[1];
    const idRaw = extractXmlTag(entryXml, 'id');
    const idMatch = idRaw.match(/(\d+)/);
    if (!idMatch) continue;
    const sourceId = idMatch[1];

    const title = extractXmlTag(entryXml, 'title');
    if (!title) continue;

    const authorBlockMatch = entryXml.match(/<author>([\s\S]*?)<\/author>/i);
    const authorName = authorBlockMatch ? extractXmlTag(authorBlockMatch[1], 'name') : '';
    const rightsText = extractXmlTag(entryXml, 'rights') || 'Public domain in the USA.';
    const language = extractXmlTag(entryXml, 'dcterms:language') || 'en';
    const publishedRaw = extractXmlTag(entryXml, 'published');
    const yearMatch = publishedRaw.match(/^(\d{4})/);

    const subjects = [];
    const categories = [];
    const catRegex = /<category\s+([^>]+)\/?>/gi;
    let catMatch;
    while ((catMatch = catRegex.exec(entryXml)) !== null) {
      const attrs = parseXmlAttributes(catMatch[1]);
      if (attrs.scheme && attrs.scheme.includes('LCSH') && attrs.term) {
        subjects.push(attrs.term);
      } else if (attrs.label) {
        categories.push(attrs.label);
      }
    }

    let epubUrl = null;
    let pdfUrl = null;
    let coverUrl = null;
    const linkRegex = /<link\s+([^>]+)\/?>/gi;
    let linkMatch;
    while ((linkMatch = linkRegex.exec(entryXml)) !== null) {
      const attrs = parseXmlAttributes(linkMatch[1]);
      const href = attrs.href
        ? (attrs.href.startsWith('/') ? `https://www.gutenberg.org${attrs.href}` : attrs.href)
        : '';
      if (!href) continue;

      if (attrs.type === 'application/epub+zip' && !epubUrl) {
        epubUrl = href;
      } else if (attrs.type === 'application/pdf' && !pdfUrl) {
        pdfUrl = href;
      } else if (attrs.type === 'image/jpeg' && attrs.rel === 'http://opds-spec.org/image') {
        coverUrl = href;
      } else if (attrs.type === 'image/jpeg' && !coverUrl) {
        coverUrl = href;
      } else if (attrs.title && attrs.title.startsWith('In Category:') && attrs.title.endsWith('…')) {
        categories.push(attrs.title.replace(/^In Category:\s*/i, '').replace(/…$/, '').trim());
      }
    }

    const contentBlock = extractXmlTag(entryXml, 'content');
    const summaryMatch = contentBlock.match(/Summary:\s*([\s\S]*?)(?:Reading Level:|Author:|EBook No\.:|$)/i);
    const description = summaryMatch ? sanitizePlainText(summaryMatch[1], 2000) : null;

    const rights = classifyGutenbergRights({
      sourceId,
      copyrightFlag: undefined,
      rightsText,
      epubUrl,
      pdfUrl,
      readingUrl: `https://www.gutenberg.org/ebooks/${sourceId}`,
    });

    entries.push(
      normalizeCatalogBook({
        source: 'gutenberg',
        source_id: sourceId,
        title,
        authors: authorName ? [{ name: authorName }] : [],
        description,
        subjects,
        categories,
        language: normalizeLanguageCode(language),
        published_year: yearMatch ? Number.parseInt(yearMatch[1], 10) : null,
        cover_url: coverUrl,
        formats: {
          ...(epubUrl ? { epub: epubUrl } : {}),
          ...(pdfUrl ? { pdf: pdfUrl } : {}),
        },
        ...rights,
      })
    );
  }

  return entries;
}

async function searchViaGutendex({ q = '', subject = '', language = '', page = 1 }) {
  const params = new URLSearchParams();
  if (q) params.set('search', q);
  if (subject) params.set('topic', subject);
  if (language) params.set('languages', normalizeLanguageCode(language));
  if (page > 1) params.set('page', String(page));

  const url = `https://gutendex.com/books/?${params.toString()}`;
  const res = await safeHttpsGet(url, {
    allowedHosts: ALLOWED_PROVIDER_API_HOSTS,
    timeoutMs: 9000,
    headers: { Accept: 'application/json' },
  });

  if (res.statusCode !== 200) {
    throw new Error(`Gutendex returned HTTP ${res.statusCode}`);
  }

  const data = JSON.parse(res.body.toString('utf8'));
  const results = Array.isArray(data.results) ? data.results.map(normalizeGutendexItem) : [];
  return {
    items: results,
    totalCount: Number.isInteger(data.count) ? data.count : results.length,
    mechanism: 'gutendex_api',
  };
}

async function searchViaOfficialOpds({ q = '', subject = '', page = 1 }) {
  const queryParts = [q, subject].filter(Boolean).join(' ').trim();
  const params = new URLSearchParams();
  if (queryParts) params.set('query', queryParts);
  const startIndex = Math.max(1, (page - 1) * 25 + 1);
  if (startIndex > 1) params.set('start_index', String(startIndex));

  const url = queryParts
    ? `https://www.gutenberg.org/ebooks/search.opds/?${params.toString()}`
    : 'https://www.gutenberg.org/ebooks/search.opds/?sort_order=downloads';

  const res = await safeHttpsGet(url, {
    allowedHosts: ALLOWED_PROVIDER_API_HOSTS,
    timeoutMs: 9000,
    headers: { Accept: 'application/atom+xml, application/xml, text/xml' },
  });

  if (res.statusCode !== 200) {
    throw new Error(`Gutenberg OPDS returned HTTP ${res.statusCode}`);
  }

  const items = parseOpdsFeed(res.body.toString('utf8'));
  return {
    items,
    totalCount: items.length,
    mechanism: 'gutenberg_opds',
  };
}

export const gutenbergProvider = {
  id: 'gutenberg',
  name: 'Project Gutenberg',
  supportsFullText: true,

  async search({ q = '', subject = '', language = '', page = 1, limit = 20 } = {}) {
    let result;
    try {
      result = await searchViaGutendex({ q, subject, language, page });
    } catch (gutendexErr) {
      result = await searchViaOfficialOpds({ q, subject, page });
      result.fallbackFrom = gutendexErr.message;
    }

    const langFilter = language ? normalizeLanguageCode(language) : null;
    const filtered = langFilter
      ? result.items.filter((b) => b.language === langFilter)
      : result.items;

    return {
      provider: 'gutenberg',
      mechanism: result.mechanism,
      totalCount: result.totalCount,
      items: filtered.slice(0, limit),
    };
  },

  async getById(sourceId) {
    const cleanId = String(sourceId || '').trim();
    if (!/^\d+$/.test(cleanId)) {
      throw new Error('Invalid Project Gutenberg eBook ID');
    }

    try {
      const res = await safeHttpsGet(`https://gutendex.com/books/${cleanId}`, {
        allowedHosts: ALLOWED_PROVIDER_API_HOSTS,
        timeoutMs: 9000,
        headers: { Accept: 'application/json' },
      });
      if (res.statusCode === 200) {
        const json = JSON.parse(res.body.toString('utf8'));
        return normalizeGutendexItem(json);
      }
    } catch {
      // Fall back to official OPDS single-book feed
    }

    const opdsRes = await safeHttpsGet(`https://www.gutenberg.org/ebooks/${cleanId}.opds`, {
      allowedHosts: ALLOWED_PROVIDER_API_HOSTS,
      timeoutMs: 9000,
      headers: { Accept: 'application/atom+xml, application/xml, text/xml' },
    });

    if (opdsRes.statusCode !== 200) {
      throw new Error(`Project Gutenberg item ${cleanId} not found (HTTP ${opdsRes.statusCode})`);
    }

    const parsed = parseOpdsFeed(opdsRes.body.toString('utf8'));
    if (parsed.length === 0) {
      throw new Error(`Unable to parse Project Gutenberg OPDS entry ${cleanId}`);
    }
    return parsed[0];
  },

  async healthCheck() {
    const start = Date.now();
    try {
      const res = await safeHttpsGet('https://www.gutenberg.org/ebooks/1342.opds', {
        allowedHosts: ALLOWED_PROVIDER_API_HOSTS,
        timeoutMs: 6000,
      });
      return {
        provider: 'gutenberg',
        ok: res.statusCode === 200,
        statusCode: res.statusCode,
        latencyMs: Date.now() - start,
      };
    } catch (err) {
      return {
        provider: 'gutenberg',
        ok: false,
        error: err.message,
        latencyMs: Date.now() - start,
      };
    }
  },
};
