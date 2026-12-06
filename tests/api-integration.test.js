import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import bcrypt from 'bcrypt';
import pool from '../src/config/db.js';
import { runMigrations } from '../src/database/migrate.js';

const PORT = 5199;
const BASE = `http://127.0.0.1:${PORT}`;
const RUN_TAG = Date.now();

let serverChild = null;
const createdUserIds = [];
const createdCatalogIds = [];

async function api(path, { method = 'GET', token, body } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : await res.arrayBuffer();
  return { status: res.status, headers: res.headers, data };
}

test.before(async () => {
  await runMigrations();
  serverChild = spawn(process.execPath, ['src/server.js'], {
    env: { ...process.env, PORT: String(PORT), NODE_ENV: 'development' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let output = '';
  serverChild.stdout.on('data', (d) => { output += d.toString(); });
  serverChild.stderr.on('data', (d) => { output += d.toString(); });

  for (let i = 0; i < 40; i += 1) {
    await new Promise((r) => setTimeout(r, 200));
    if (output.includes(`Server running on port ${PORT}`)) break;
  }
});

test.after(async () => {
  if (serverChild) {
    serverChild.kill('SIGTERM');
    await new Promise((r) => setTimeout(r, 300));
  }
  if (createdUserIds.length > 0) {
    await pool.query('DELETE FROM users WHERE id = ANY($1)', [createdUserIds]).catch(() => {});
  }
  if (createdCatalogIds.length > 0) {
    await pool.query('DELETE FROM catalog_books WHERE id = ANY($1)', [createdCatalogIds]).catch(() => {});
  }
  await pool.end();
});

test('End-to-end API regression, auth, catalog, bookshelf, reader proxy, sessions, analytics, and RBAC', async () => {
  // 1. Health & services check
  const health = await api('/health');
  assert.equal(health.status, 200);
  assert.equal(health.data.status, 'healthy');

  // 2. User registration, login, and JWT authentication
  const emailA = `reader_a_${RUN_TAG}@example.test`;
  const emailB = `reader_b_${RUN_TAG}@example.test`;
  const password = 'TestPassword123!';

  const regA = await api('/api/users/register', {
    method: 'POST',
    body: { username: 'ReaderA', email: emailA, password },
  });
  assert.equal(regA.status, 201);
  assert.equal(regA.data.user.role, 'user');
  createdUserIds.push(regA.data.user.id);

  const regB = await api('/api/users/register', {
    method: 'POST',
    body: { username: 'ReaderB', email: emailB, password },
  });
  assert.equal(regB.status, 201);
  createdUserIds.push(regB.data.user.id);

  const loginA = await api('/api/users/login', {
    method: 'POST',
    body: { email: emailA, password },
  });
  assert.equal(loginA.status, 200);
  const tokenA = loginA.data.token;
  assert.ok(tokenA);

  const loginB = await api('/api/users/login', {
    method: 'POST',
    body: { email: emailB, password },
  });
  const tokenB = loginB.data.token;

  const meRes = await api('/api/users/me', { token: tokenA });
  assert.equal(meRes.status, 200);
  assert.equal(meRes.data.user.email, emailA);

  const unauthRes = await api('/api/books');
  assert.equal(unauthRes.status, 401);

  // 3. Legacy books CRUD & legacy reading-progress regression check
  const createBook = await api('/api/books', {
    method: 'POST',
    token: tokenA,
    body: { title: 'Test Legacy Book', author: 'Test Author', total_pages: 100 },
  });
  assert.equal(createBook.status, 201);
  const legacyBookId = createBook.data.book.id;

  const listBooks = await api('/api/books', { token: tokenA });
  assert.equal(listBooks.status, 200);
  assert.ok(listBooks.data.books.some((b) => b.id === legacyBookId));

  // User B cannot update User A's legacy book
  const forbiddenBookEdit = await api(`/api/books/${legacyBookId}`, {
    method: 'PUT',
    token: tokenB,
    body: { title: 'Hijacked', total_pages: 50 },
  });
  assert.equal(forbiddenBookEdit.status, 404);

  const tooManyPages = await api('/api/reading-progress', {
    method: 'POST',
    token: tokenA,
    body: { book_id: legacyBookId, pages_read: 150 },
  });
  assert.equal(tooManyPages.status, 400);

  const logLegacy = await api('/api/reading-progress', {
    method: 'POST',
    token: tokenA,
    body: { book_id: legacyBookId, pages_read: 25 },
  });
  assert.equal(logLegacy.status, 201);

  // 4. Catalog search, categories, featured, and pagination
  const cats = await api('/api/catalog/categories', { token: tokenA });
  assert.equal(cats.status, 200);
  assert.ok(Array.isArray(cats.data.categories) && cats.data.categories.length > 0);

  const featured = await api('/api/catalog/featured?limit=6', { token: tokenA });
  assert.equal(featured.status, 200);
  assert.ok(featured.data.books.length > 0);

  const searchRes = await api('/api/catalog/search?q=frankenstein&limit=5&page=1', { token: tokenA });
  assert.equal(searchRes.status, 200);
  assert.ok(searchRes.data.books.length > 0);

  const emptySearchRes = await api('/api/catalog/search?q=zzzznotabook99999xyz&limit=5&page=1', { token: tokenA });
  assert.equal(emptySearchRes.status, 200);
  assert.equal(emptySearchRes.data.books.length, 0);

  // Find a verified readable Gutenberg book (e.g. Frankenstein #84 or Pride and Prejudice) and a restricted/metadata book
  const readableBook = searchRes.data.books.find((b) => b.eligible_for_reader && b.epub_url);
  assert.ok(readableBook, 'Expected at least one verified readable Gutenberg EPUB book');

  const bookDetail = await api(`/api/catalog/books/${readableBook.id}`, { token: tokenA });
  assert.equal(bookDetail.status, 200);
  assert.equal(bookDetail.data.book.eligible_for_reader, true);

  // Insert an explicit restricted/metadata-only book to verify rights enforcement
  const restrictedInsert = await pool.query(
    `INSERT INTO catalog_books (
      source, source_id, canonical_key, title, authors, language,
      copyright_status, rights_verified, reading_access, reading_url, epub_url, download_allowed
    ) VALUES (
      'open_library', $1, $2, 'Restricted Test Title', '[{"name":"Locked Author"}]', 'en',
      'copyrighted', FALSE, 'restricted', 'https://openlibrary.org/works/OL1W', NULL, FALSE
    ) RETURNING id`,
    [`TEST_LOCKED_${RUN_TAG}`, `restricted test title::locked author_${RUN_TAG}`]
  );
  const restrictedCatalogId = restrictedInsert.rows[0].id;
  createdCatalogIds.push(restrictedCatalogId);

  const blockedContent = await api(`/api/catalog/books/${restrictedCatalogId}/content?format=epub`, { token: tokenA });
  assert.equal(blockedContent.status, 403);
  assert.equal(blockedContent.data.code, 'RIGHTS_RESTRICTED');

  // Stream real authorized Gutenberg EPUB content through safe proxy
  const epubStream = await api(`/api/catalog/books/${readableBook.id}/content?format=epub`, { token: tokenA });
  assert.equal(epubStream.status, 200);
  const bytes = new Uint8Array(epubStream.data);
  assert.equal(bytes[0], 0x50); // 'P'
  assert.equal(bytes[1], 0x4b); // 'K' (ZIP/EPUB archive)

  // 5. Personal Bookshelf (/api/library) & ownership isolation
  const saveShelf = await api('/api/library', {
    method: 'POST',
    token: tokenA,
    body: { catalog_book_id: readableBook.id, shelf_status: 'want_to_read' },
  });
  assert.equal(saveShelf.status, 201);
  const shelfId = saveShelf.data.item.id;

  const listShelfA = await api('/api/library?status=want_to_read&sort=title', { token: tokenA });
  assert.equal(listShelfA.status, 200);
  assert.ok(listShelfA.data.items.some((i) => i.id === shelfId));

  // User B must NOT see or modify User A's bookshelf item
  const forbiddenShelfGet = await api(`/api/library/${shelfId}`, { token: tokenB });
  assert.equal(forbiddenShelfGet.status, 404);
  const forbiddenShelfDelete = await api(`/api/library/${shelfId}`, { method: 'DELETE', token: tokenB });
  assert.equal(forbiddenShelfDelete.status, 404);

  // 6. Automatic reading progress tracking & idempotent session_key upsert + bookmarks
  const sessKey = `sess-${RUN_TAG}`;
  const sync1 = await api('/api/reading-sessions/sync', {
    method: 'POST',
    token: tokenA,
    body: {
      user_library_id: shelfId,
      session_key: sessKey,
      format: 'epub',
      start_position: 'epubcfi(/6/2!/4/2/2)',
      end_position: 'epubcfi(/6/4!/4/2/10)',
      current_chapter: 'Chapter 1',
      current_page: 5,
      total_pages: 120,
      pages_read: 5,
      progress_percent: 12.5,
      duration_seconds: 60,
    },
  });
  assert.equal(sync1.status, 200);
  assert.equal(sync1.data.library_item.shelf_status, 'currently_reading');
  assert.equal(sync1.data.library_item.total_time_seconds, 60);

  // Sync same session_key with updated duration=95 -> total_time_seconds must be 95 (not 155!)
  const sync2 = await api('/api/reading-sessions/sync', {
    method: 'POST',
    token: tokenA,
    body: {
      user_library_id: shelfId,
      session_key: sessKey,
      format: 'epub',
      end_position: 'epubcfi(/6/8!/4/2/20)',
      current_chapter: 'Chapter 3',
      current_page: 12,
      total_pages: 120,
      pages_read: 12,
      progress_percent: 99.5,
      duration_seconds: 95,
    },
  });
  assert.equal(sync2.status, 200);
  assert.equal(sync2.data.library_item.total_time_seconds, 95);
  assert.equal(sync2.data.library_item.shelf_status, 'completed');

  const bmCreate = await api('/api/bookmarks', {
    method: 'POST',
    token: tokenA,
    body: {
      user_library_id: shelfId,
      format: 'epub',
      position: 'epubcfi(/6/4!/4/2/10)',
      page_number: 5,
      chapter_title: 'Chapter 1',
      label: 'Great opening',
    },
  });
  assert.equal(bmCreate.status, 201);
  const bmId = bmCreate.data.bookmark.id;

  const bmForbiddenDel = await api(`/api/bookmarks/${bmId}`, { method: 'DELETE', token: tokenB });
  assert.equal(bmForbiddenDel.status, 404);

  // 7. Analytics overview reflects real DB totals
  const analytics = await api('/api/analytics/overview', { token: tokenA });
  assert.equal(analytics.status, 200);
  assert.equal(analytics.data.library.completed, 1); // catalog completed
  assert.equal(analytics.data.library.total, 2); // 1 catalog + 1 legacy custom
  assert.equal(analytics.data.reading.total_pages_read, 37); // 25 legacy + 12 digital
  assert.equal(analytics.data.reading.total_time_seconds, 95);

  // 8. Admin authorization & catalog moderation
  const userDeniedAdmin = await api('/api/admin/catalog', { token: tokenA });
  assert.equal(userDeniedAdmin.status, 403);

  // Create temp admin & super_admin directly in DB for RBAC tests
  const passHash = await bcrypt.hash(password, 10);
  const adminRes = await pool.query(
    `INSERT INTO users (username, email, password_hash, role, is_active)
     VALUES ($1, $2, $3, 'admin', TRUE) RETURNING id`,
    [`Admin_${RUN_TAG}`, `admin_${RUN_TAG}@example.test`, passHash]
  );
  createdUserIds.push(adminRes.rows[0].id);

  const superRes = await pool.query(
    `INSERT INTO users (username, email, password_hash, role, is_active)
     VALUES ($1, $2, $3, 'super_admin', TRUE) RETURNING id`,
    [`Super_${RUN_TAG}`, `super_${RUN_TAG}@example.test`, passHash]
  );
  createdUserIds.push(superRes.rows[0].id);

  const adminToken = (await api('/api/users/login', {
    method: 'POST',
    body: { email: `admin_${RUN_TAG}@example.test`, password },
  })).data.token;

  const superToken = (await api('/api/users/login', {
    method: 'POST',
    body: { email: `super_${RUN_TAG}@example.test`, password },
  })).data.token;

  const adminCatList = await api('/api/admin/catalog', { token: adminToken });
  assert.equal(adminCatList.status, 200);
  assert.ok(adminCatList.data.books.length > 0);

  // Standard admin can feature/hide, but cannot alter verified rights
  const adminFeature = await api(`/api/admin/catalog/${restrictedCatalogId}/moderate`, {
    method: 'PATCH',
    token: adminToken,
    body: { is_featured: true, is_hidden: true },
  });
  assert.equal(adminFeature.status, 200);
  assert.equal(adminFeature.data.book.is_hidden, true);

  const adminRightsBlocked = await api(`/api/admin/catalog/${restrictedCatalogId}/moderate`, {
    method: 'PATCH',
    token: adminToken,
    body: { rights_verified: true, reading_access: 'openly_licensed' },
  });
  assert.equal(adminRightsBlocked.status, 403);

  // Super Admin can review & update rights + audit log created
  const superRights = await api(`/api/admin/catalog/${restrictedCatalogId}/moderate`, {
    method: 'PATCH',
    token: superToken,
    body: { is_hidden: false, rights_verified: true, reading_access: 'openly_licensed', license_type: 'CC-BY-4.0' },
  });
  assert.equal(superRights.status, 200);
  assert.equal(superRights.data.book.reading_access, 'openly_licensed');

  const adminProviderHealth = await api('/api/admin/providers/health', { token: adminToken });
  assert.equal(adminProviderHealth.status, 200);
  assert.equal(adminProviderHealth.data.checks.length, 2);

  // Cleanup delete shelf item & legacy book
  const delShelf = await api(`/api/library/${shelfId}`, { method: 'DELETE', token: tokenA });
  assert.equal(delShelf.status, 200);
  const delLegacy = await api(`/api/books/${legacyBookId}`, { method: 'DELETE', token: tokenA });
  assert.equal(delLegacy.status, 200);
});
