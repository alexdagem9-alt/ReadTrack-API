import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import bcrypt from 'bcrypt';
import pool from '../src/config/db.js';
import { runMigrations } from '../src/database/migrate.js';

const PORT = 5201;
const BASE = `http://127.0.0.1:${PORT}`;
const RUN_TAG = Date.now();

let serverChild = null;
const createdUserIds = [];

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
  const data = contentType.includes('application/json') ? await res.json() : await res.text();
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
  await pool.end();
});

test('Settings, RBAC, session revocation, preferences, export, and account deletion security', async () => {
  const password = 'ReaderPass123!';
  const newPassword = 'UpdatedPass456!';
  const readerEmail = `settings_reader_${RUN_TAG}@example.test`;
  const otherEmail = `settings_other_${RUN_TAG}@example.test`;
  const adminEmail = `settings_admin_${RUN_TAG}@example.test`;

  // Register reader
  const reg = await api('/api/users/register', {
    method: 'POST',
    body: { username: 'ReaderOne', email: readerEmail, password },
  });
  assert.equal(reg.status, 201);
  assert.equal(reg.data.user.role, 'user');
  assert.equal(reg.data.user.password_hash, undefined);
  createdUserIds.push(reg.data.user.id);

  // Register second reader for duplicate email check
  const regOther = await api('/api/users/register', {
    method: 'POST',
    body: { username: 'ReaderTwo', email: otherEmail, password },
  });
  assert.equal(regOther.status, 201);
  createdUserIds.push(regOther.data.user.id);

  // Create admin user directly in DB for RBAC tests
  const adminHash = await bcrypt.hash(password, 10);
  const adminInsert = await pool.query(
    `INSERT INTO users (username, email, password_hash, role, is_active)
     VALUES ($1, $2, $3, 'admin', TRUE)
     RETURNING id`,
    ['AdminTester', adminEmail, adminHash]
  );
  createdUserIds.push(adminInsert.rows[0].id);

  // Login reader & admin
  const loginReader = await api('/api/users/login', {
    method: 'POST',
    body: { email: readerEmail, password },
  });
  assert.equal(loginReader.status, 200);
  let readerToken = loginReader.data.token;

  const loginAdmin = await api('/api/users/login', {
    method: 'POST',
    body: { email: adminEmail, password },
  });
  assert.equal(loginAdmin.status, 200);
  const adminToken = loginAdmin.data.token;

  // 1. Infrastructure protection: /db_test blocked for unauthenticated & ordinary reader, allowed for admin
  const dbUnauth = await api('/db_test');
  assert.equal(dbUnauth.status, 401);

  const dbReader = await api('/db_test', { token: readerToken });
  assert.equal(dbReader.status, 403);

  const dbAdmin = await api('/db_test', { token: adminToken });
  assert.equal(dbAdmin.status, 200);

  // Ordinary reader blocked from admin endpoints
  const adminOverviewReader = await api('/api/admin/overview', { token: readerToken });
  assert.equal(adminOverviewReader.status, 403);

  // 2. Account editing: display name update succeeds; email change requires current password
  const updateName = await api('/api/users/me', {
    method: 'PATCH',
    token: readerToken,
    body: { username: 'ReaderRenamed' },
  });
  assert.equal(updateName.status, 200);
  assert.equal(updateName.data.user.username, 'ReaderRenamed');
  assert.equal(updateName.data.user.password_hash, undefined);

  const emailNoPw = await api('/api/users/me', {
    method: 'PATCH',
    token: readerToken,
    body: { email: `changed_${RUN_TAG}@example.test` },
  });
  assert.equal(emailNoPw.status, 400);

  const emailDup = await api('/api/users/me', {
    method: 'PATCH',
    token: readerToken,
    body: { email: otherEmail, current_password: password },
  });
  assert.equal(emailDup.status, 409);

  // 3. Theme, reading preferences, and notification settings persistence + validation
  const prefBad = await api('/api/users/me/preferences', {
    method: 'PATCH',
    token: readerToken,
    body: { daily_pages_goal: 50000 },
  });
  assert.equal(prefBad.status, 400);

  const prefSave = await api('/api/users/me/preferences', {
    method: 'PATCH',
    token: readerToken,
    body: {
      theme: 'dark',
      language: 'es',
      daily_pages_goal: 35,
      reader_theme: 'sepia',
      reader_font_size: 20,
      reader_width: 'wide',
      preferred_format: 'pdf',
      notifications: { daily_reminder: true, goal_milestones: false, weekly_summary: true },
    },
  });
  assert.equal(prefSave.status, 200);
  assert.equal(prefSave.data.preferences.theme, 'dark');
  assert.equal(prefSave.data.preferences.daily_pages_goal, 35);
  assert.equal(prefSave.data.preferences.reader_theme, 'sepia');
  assert.equal(prefSave.data.preferences.notifications.weekly_summary, true);

  // 4. Password change & old token revocation
  const pwWrong = await api('/api/users/me/password', {
    method: 'PUT',
    token: readerToken,
    body: { current_password: 'WrongPassword!', new_password: newPassword },
  });
  assert.equal(pwWrong.status, 400);

  const pwChange = await api('/api/users/me/password', {
    method: 'PUT',
    token: readerToken,
    body: { current_password: password, new_password: newPassword },
  });
  assert.equal(pwChange.status, 200);
  assert.ok(pwChange.data.token);

  // Old token must be rejected now
  const oldTokenCheck = await api('/api/users/me', { token: readerToken });
  assert.equal(oldTokenCheck.status, 401);

  // New token works
  readerToken = pwChange.data.token;
  const newTokenCheck = await api('/api/users/me', { token: readerToken });
  assert.equal(newTokenCheck.status, 200);
  assert.equal(newTokenCheck.data.user.preferences.theme, 'dark');

  // 5. Data export (scoped to own data, no password_hash)
  const createBook = await api('/api/books', {
    method: 'POST',
    token: readerToken,
    body: { title: 'My Private Reading Book', author: 'Test Author', total_pages: 220 },
  });
  assert.equal(createBook.status, 201);

  const exported = await api('/api/users/me/export', { token: readerToken });
  assert.equal(exported.status, 200);
  assert.equal(exported.data.account.username, 'ReaderRenamed');
  assert.equal(exported.data.account.password_hash, undefined);
  assert.equal(exported.data.account.token_version, undefined);
  assert.equal(exported.data.books.length, 1);
  assert.equal(exported.data.books[0].title, 'My Private Reading Book');

  // 6. Logout all sessions
  const logoutAll = await api('/api/users/me/logout-all', {
    method: 'POST',
    token: readerToken,
  });
  assert.equal(logoutAll.status, 200);

  const afterLogoutAll = await api('/api/users/me', { token: readerToken });
  assert.equal(afterLogoutAll.status, 401);

  // Re-login with new password
  const relogin = await api('/api/users/login', {
    method: 'POST',
    body: { email: readerEmail, password: newPassword },
  });
  assert.equal(relogin.status, 200);
  readerToken = relogin.data.token;

  // 7. Account deletion (authenticated, unauthenticated blocked, token invalidated after deletion)
  const delUnauth = await api('/api/users/me', {
    method: 'DELETE',
  });
  assert.equal(delUnauth.status, 401);

  const delOk = await api('/api/users/me', {
    method: 'DELETE',
    token: readerToken,
  });
  assert.equal(delOk.status, 200);

  // Deleted user's token must no longer work
  const afterDelete = await api('/api/users/me', { token: readerToken });
  assert.equal(afterDelete.status, 401);
});
