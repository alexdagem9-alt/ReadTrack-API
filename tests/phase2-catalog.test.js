import test from 'node:test';
import assert from 'node:assert/strict';
import pool from '../src/config/db.js';
import { runMigrations } from '../src/database/migrate.js';
import {
  isPrivateOrReservedIp,
  sanitizeExternalUrl,
  sanitizePlainText,
} from '../src/utils/urlSecurity.js';
import {
  READING_ACCESS,
  classifyGutenbergRights,
  classifyOpenLibraryRights,
  isEligibleForInternalReader,
} from '../src/utils/rightsClassifier.js';
import {
  buildCanonicalKey,
  normalizeAuthorName,
  normalizeCatalogBook,
  normalizeLanguageCode,
} from '../src/services/bookProviders/normalizer.js';
import {
  deduplicateCatalogBooks,
  getCatalogBookById,
  runProviderHealthChecks,
  searchCatalog,
} from '../src/services/catalogService.js';
import { gutenbergProvider } from '../src/services/bookProviders/gutenbergProvider.js';
import { openLibraryProvider } from '../src/services/bookProviders/openLibraryProvider.js';
import { getProvider, registerProvider } from '../src/services/bookProviders/providerRegistry.js';

test('urlSecurity blocks private/reserved IPs, credentials, non-allowlisted hosts, and XSS', () => {
  assert.equal(isPrivateOrReservedIp('127.0.0.1'), true);
  assert.equal(isPrivateOrReservedIp('10.0.0.1'), true);
  assert.equal(isPrivateOrReservedIp('169.254.169.254'), true);
  assert.equal(isPrivateOrReservedIp('172.16.5.1'), true);
  assert.equal(isPrivateOrReservedIp('192.168.1.1'), true);
  assert.equal(isPrivateOrReservedIp('::1'), true);
  assert.equal(isPrivateOrReservedIp('::ffff:127.0.0.1'), true);
  assert.equal(isPrivateOrReservedIp('207.241.239.14'), false);

  assert.equal(sanitizeExternalUrl('javascript:alert(1)'), null);
  assert.equal(sanitizeExternalUrl('http://localhost:5000/secret'), null);
  assert.equal(sanitizeExternalUrl('https://user:pass@www.gutenberg.org/ebooks/1342'), null);
  assert.equal(sanitizeExternalUrl('https://evil.example.com/file.epub'), null);
  assert.equal(
    sanitizeExternalUrl('http://www.gutenberg.org/ebooks/1342.epub3.images'),
    'https://www.gutenberg.org/ebooks/1342.epub3.images'
  );

  assert.equal(
    sanitizePlainText('<script>alert("x")</script>Hello <b>World</b>'),
    'alert("x") Hello World'
  );
});

test('rightsClassifier strictly enforces copyright & full-text eligibility rules', () => {
  const pdBook = classifyGutenbergRights({
    sourceId: '1342',
    copyrightFlag: false,
    rightsText: 'Public domain in the USA.',
    epubUrl: 'https://www.gutenberg.org/ebooks/1342.epub3.images',
    pdfUrl: null,
  });
  assert.equal(pdBook.rights_verified, true);
  assert.equal(pdBook.reading_access, READING_ACCESS.VERIFIED_PUBLIC_DOMAIN);
  assert.equal(pdBook.download_allowed, true);
  assert.equal(isEligibleForInternalReader(pdBook), true);

  const copyrightedGutenberg = classifyGutenbergRights({
    sourceId: '99999',
    copyrightFlag: true,
    rightsText: 'Copyrighted. Read the copyright notice.',
    epubUrl: 'https://www.gutenberg.org/ebooks/99999.epub3.images',
  });
  assert.equal(copyrightedGutenberg.rights_verified, false);
  assert.equal(copyrightedGutenberg.reading_access, READING_ACCESS.RESTRICTED);
  assert.equal(copyrightedGutenberg.epub_url, null);
  assert.equal(copyrightedGutenberg.download_allowed, false);
  assert.equal(isEligibleForInternalReader(copyrightedGutenberg), false);

  const olBorrowable = classifyOpenLibraryRights({
    workKey: '/works/OL12345W',
    ebookAccess: 'borrowable',
    publicScan: false,
  });
  assert.equal(olBorrowable.rights_verified, false);
  assert.equal(olBorrowable.reading_access, READING_ACCESS.EXTERNAL_PREVIEW);
  assert.equal(olBorrowable.epub_url, null);
  assert.equal(isEligibleForInternalReader(olBorrowable), false);

  const olMetaOnly = classifyOpenLibraryRights({
    workKey: 'OL67890W',
    ebookAccess: 'no_ebook',
    publicScan: false,
  });
  assert.equal(olMetaOnly.reading_access, READING_ACCESS.METADATA_ONLY);
  assert.equal(isEligibleForInternalReader(olMetaOnly), false);
});

test('normalizer and deduplication merge cross-provider records accurately', () => {
  assert.equal(normalizeAuthorName('Austen, Jane'), 'Jane Austen');
  assert.equal(normalizeLanguageCode('eng'), 'en');
  assert.equal(normalizeLanguageCode('fre'), 'fr');

  const gutenBook = normalizeCatalogBook({
    source: 'gutenberg',
    source_id: '1342',
    title: 'Pride and Prejudice',
    authors: [{ name: 'Austen, Jane' }],
    language: 'en',
    ...classifyGutenbergRights({
      sourceId: '1342',
      copyrightFlag: false,
      epubUrl: 'https://www.gutenberg.org/ebooks/1342.epub3.images',
    }),
  });

  const olBook = normalizeCatalogBook({
    source: 'open_library',
    source_id: 'OL66554W',
    title: 'Pride and Prejudice',
    authors: [{ name: 'Jane Austen' }],
    published_year: 1813,
    page_count: 344,
    isbn_13: '9780141439518',
    cover_url: 'https://covers.openlibrary.org/b/id/14348537-M.jpg',
    language: 'eng',
    ...classifyOpenLibraryRights({
      workKey: '/works/OL66554W',
      ebookAccess: 'public',
      publicScan: true,
    }),
  });

  assert.equal(
    buildCanonicalKey({ title: gutenBook.title, authors: gutenBook.authors }),
    buildCanonicalKey({ title: olBook.title, authors: olBook.authors })
  );
  assert.equal(
    buildCanonicalKey({ title: 'Moby Dick; Or, The Whale', authors: [{ name: 'Melville, Herman' }] }),
    buildCanonicalKey({ title: 'Moby Dick', authors: [{ name: 'Herman Melville' }] })
  );

  const merged = deduplicateCatalogBooks([olBook, gutenBook]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].source, 'gutenberg');
  assert.equal(merged[0].reading_access, READING_ACCESS.VERIFIED_PUBLIC_DOMAIN);
  assert.equal(merged[0].rights_verified, true);
  assert.equal(merged[0].published_year, 1813);
  assert.equal(merged[0].page_count, 344);
  assert.equal(merged[0].isbn_13, '9780141439518');
  assert.equal(merged[0].cover_url, 'https://covers.openlibrary.org/b/id/14348537-M.jpg');
});

test('Phase 2 migrations preserve existing tables and integrate live external providers + cache', async () => {
  await runMigrations();

  const tablesRes = await pool.query(
    `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'`
  );
  const tableSet = new Set(tablesRes.rows.map((r) => r.table_name));
  for (const name of [
    'users',
    'books',
    'reading_progress',
    'services_config',
    'audit_logs',
    'catalog_books',
    'user_library',
    'reading_sessions',
    'bookmarks',
    'book_provider_cache',
  ]) {
    assert.equal(tableSet.has(name), true, `Expected table ${name} to exist`);
  }

  // Test live Gutenberg provider + Open Library provider individually
  const guten = await gutenbergProvider.search({ q: 'frankenstein', limit: 3 });
  assert.ok(guten.items.length > 0, 'Gutenberg should return results for frankenstein');
  assert.equal(guten.items[0].source, 'gutenberg');

  const ol = await openLibraryProvider.search({ q: 'atomic habits', limit: 3 });
  assert.ok(ol.items.length > 0, 'Open Library should return results for atomic habits');
  assert.equal(ol.items[0].source, 'open_library');
  assert.equal(ol.items[0].rights_verified, false);

  // Test unified catalogService search, DB upsert, and second-call PostgreSQL cache hit
  const firstSearch = await searchCatalog({ q: 'moby dick', page: 1, limit: 6 });
  assert.ok(firstSearch.books.length > 0, 'Unified catalog search should return books');
  assert.ok(firstSearch.books[0].id > 0, 'Returned book must be persisted with internal id');

  const secondSearch = await searchCatalog({ q: 'moby dick', page: 1, limit: 6 });
  assert.equal(secondSearch.fromCache, true, 'Repeated identical search should hit PostgreSQL cache');

  // Test catalog book detail lookup & single-provider getById
  const detail = await getCatalogBookById(firstSearch.books[0].id);
  assert.ok(detail && detail.title, 'Should load catalog book by internal DB id');

  const gutenSingle = await gutenbergProvider.getById('1342');
  assert.equal(gutenSingle.source, 'gutenberg');
  assert.equal(gutenSingle.rights_verified, true);
  assert.ok(gutenSingle.epub_url);

  const olSingle = await openLibraryProvider.getById('OL66554W');
  assert.equal(olSingle.source, 'open_library');
  assert.equal(olSingle.rights_verified, false);

  // Test empty search (featured/default browse via Gutenberg + local catalog)
  const emptyQueryRes = await searchCatalog({ q: '', page: 1, limit: 4 });
  assert.ok(emptyQueryRes.books.length > 0, 'Empty search should gracefully return browseable books');

  // Test resilience when a single provider throws an error (ensure fresh non-cached query)
  await pool.query(`DELETE FROM book_provider_cache WHERE query_params->>'q' = 'jane eyre'`);
  const originalOl = getProvider('open_library');
  registerProvider({
    id: 'open_library',
    name: 'Open Library (Simulated Timeout)',
    supportsFullText: false,
    async search() {
      throw new Error('Simulated provider outage');
    },
  });
  try {
    const resilient = await searchCatalog({ q: 'jane eyre', page: 1, limit: 3 });
    assert.ok(resilient.books.length > 0, 'Should still return Gutenberg results when Open Library fails');
    assert.ok(resilient.warnings.some((w) => w.provider === 'open_library'));
  } finally {
    registerProvider(originalOl);
  }

  // Test provider health check returns valid telemetry for all registered providers
  const health = await runProviderHealthChecks();
  assert.equal(health.checks.length, 2);
  const gutenHealth = health.checks.find((c) => c.provider === 'gutenberg');
  const olHealth = health.checks.find((c) => c.provider === 'open_library');
  assert.ok(gutenHealth && gutenHealth.ok === true && typeof gutenHealth.latencyMs === 'number');
  assert.ok(olHealth && typeof olHealth.ok === 'boolean' && typeof olHealth.latencyMs === 'number');
});

test.after(async () => {
  await pool.end();
});
