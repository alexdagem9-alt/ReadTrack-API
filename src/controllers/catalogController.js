import { isEligibleForInternalReader } from '../utils/rightsClassifier.js';
import {
  ALLOWED_MEDIA_HOSTS,
  safeHttpsGet,
  sanitizeExternalUrl,
  sanitizePlainText,
} from '../utils/urlSecurity.js';
import {
  getCatalogBookById,
  getCatalogCategoriesAndLanguages,
  getFeaturedCatalogBooks,
  searchCatalog,
} from '../services/catalogService.js';

const ALLOWED_SOURCES = new Set(['all', 'gutenberg', 'open_library']);
const ALLOWED_ACCESS = new Set([
  'all',
  'readable',
  'verified_public_domain',
  'openly_licensed',
  'authorized_full_text',
  'external_preview',
  'metadata_only',
  'restricted',
]);

function enrichCatalogResponse(book) {
  if (!book) return null;
  return {
    ...book,
    eligible_for_reader: isEligibleForInternalReader(book),
  };
}

// GET /api/catalog/search
export const searchCatalogBooks = async (req, res) => {
  try {
    const q = sanitizePlainText(String(req.query.q || ''), 120);
    const author = sanitizePlainText(String(req.query.author || ''), 100);
    const subject = sanitizePlainText(String(req.query.subject || ''), 80);
    const language = sanitizePlainText(String(req.query.language || ''), 10).toLowerCase();
    const rawSource = String(req.query.source || 'all').trim().toLowerCase();
    const rawAccess = String(req.query.access || 'all').trim().toLowerCase();
    const page = Math.max(1, Math.min(50, Number.parseInt(req.query.page, 10) || 1));
    const limit = Math.max(1, Math.min(40, Number.parseInt(req.query.limit, 10) || 20));

    const source = ALLOWED_SOURCES.has(rawSource) ? rawSource : 'all';
    const access = ALLOWED_ACCESS.has(rawAccess) ? rawAccess : 'all';

    const result = await searchCatalog({
      q,
      author,
      subject,
      language,
      source,
      access,
      page,
      limit,
    });

    return res.status(200).json({
      page: result.page,
      limit: result.limit,
      count: result.count,
      from_cache: result.fromCache,
      warnings: result.warnings,
      books: result.books.map(enrichCatalogResponse),
    });
  } catch (error) {
    console.error('Catalog search error:', error);
    return res.status(500).json({ message: 'Failed to search external book catalogs' });
  }
};

// GET /api/catalog/books/:id
export const getCatalogBook = async (req, res) => {
  try {
    const id = Number.parseInt(req.params.id, 10);
    if (!Number.isInteger(id) || id <= 0 || id > 2147483647) {
      return res.status(400).json({ message: 'Invalid catalog book ID' });
    }

    const book = await getCatalogBookById(id);
    if (!book) {
      return res.status(404).json({ message: 'Catalog book not found' });
    }

    return res.status(200).json({
      book: enrichCatalogResponse(book),
    });
  } catch (error) {
    console.error('Get catalog book error:', error);
    return res.status(500).json({ message: 'Internal server error' });
  }
};

// GET /api/catalog/categories
export const getCategories = async (req, res) => {
  try {
    const data = await getCatalogCategoriesAndLanguages();
    return res.status(200).json(data);
  } catch (error) {
    console.error('Get catalog categories error:', error);
    return res.status(500).json({ message: 'Internal server error' });
  }
};

// GET /api/catalog/featured
export const getFeatured = async (req, res) => {
  try {
    const limit = Math.max(1, Math.min(24, Number.parseInt(req.query.limit, 10) || 12));
    const books = await getFeaturedCatalogBooks(limit);
    return res.status(200).json({
      count: books.length,
      books: books.map(enrichCatalogResponse),
    });
  } catch (error) {
    console.error('Get featured catalog books error:', error);
    return res.status(500).json({ message: 'Internal server error' });
  }
};

// GET /api/catalog/books/:id/content?format=epub|pdf
export const streamCatalogBookContent = async (req, res) => {
  try {
    const id = Number.parseInt(req.params.id, 10);
    if (!Number.isInteger(id) || id <= 0 || id > 2147483647) {
      return res.status(400).json({ message: 'Invalid catalog book ID' });
    }

    const book = await getCatalogBookById(id);
    if (!book) {
      return res.status(404).json({ message: 'Catalog book not found' });
    }

    if (!isEligibleForInternalReader(book)) {
      return res.status(403).json({
        message: 'This edition is not authorized for in-app full-text reading.',
        code: 'RIGHTS_RESTRICTED',
        reading_url: book.reading_url || null,
      });
    }

    const requested = String(req.query.format || '').trim().toLowerCase();
    let format = requested === 'pdf' ? 'pdf' : requested === 'epub' ? 'epub' : null;
    if (!format) {
      format = book.epub_url ? 'epub' : book.pdf_url ? 'pdf' : null;
    }

    const rawUrl = format === 'pdf' ? book.pdf_url : book.epub_url;
    const safeUrl = sanitizeExternalUrl(rawUrl, ALLOWED_MEDIA_HOSTS);
    if (!safeUrl) {
      return res.status(404).json({
        message: `Requested format (${format || 'unknown'}) is not available for this book.`,
      });
    }

    let upstream;
    try {
      upstream = await safeHttpsGet(safeUrl, {
        allowedHosts: ALLOWED_MEDIA_HOSTS,
        timeoutMs: 25000,
        maxBytes: 15 * 1024 * 1024,
      });
    } catch (primaryErr) {
      if (book.source === 'gutenberg' && format === 'epub' && /^\d+$/.test(String(book.source_id))) {
        const lightweightUrl = `https://www.gutenberg.org/ebooks/${book.source_id}.epub.noimages`;
        upstream = await safeHttpsGet(lightweightUrl, {
          allowedHosts: ALLOWED_MEDIA_HOSTS,
          timeoutMs: 35000,
          maxBytes: 25 * 1024 * 1024,
        });
      } else {
        throw primaryErr;
      }
    }

    if (upstream.statusCode !== 200 || !Buffer.isBuffer(upstream.body) || upstream.body.length === 0) {
      return res.status(502).json({ message: 'Upstream book file could not be retrieved.' });
    }

    // Validate binary magic header so error HTML pages are never passed to the reader
    if (format === 'epub') {
      const isZip = upstream.body[0] === 0x50 && upstream.body[1] === 0x4b;
      if (!isZip) {
        return res.status(502).json({ message: 'Upstream did not return a valid EPUB archive.' });
      }
    } else if (format === 'pdf') {
      const head = upstream.body.subarray(0, 5).toString('ascii');
      if (head !== '%PDF-') {
        return res.status(502).json({ message: 'Upstream did not return a valid PDF document.' });
      }
    }

    const safeName = (book.title || `readtrack-book-${book.id}`)
      .replace(/[^a-zA-Z0-9._-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || `book-${book.id}`;

    const wantDownload = req.query.download === '1' && book.download_allowed === true;
    res.setHeader('Content-Type', format === 'pdf' ? 'application/pdf' : 'application/epub+zip');
    res.setHeader('Content-Length', String(upstream.body.length));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.setHeader(
      'Content-Disposition',
      `${wantDownload ? 'attachment' : 'inline'}; filename="${safeName}.${format}"`
    );

    return res.status(200).send(upstream.body);
  } catch (error) {
    console.error('Stream book content error:', error.message);
    return res.status(502).json({ message: 'Failed to retrieve authorized book file.' });
  }
};
