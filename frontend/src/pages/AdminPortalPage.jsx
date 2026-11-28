import { useCallback, useEffect, useState } from 'react';
import { adminApi } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { useI18n } from '../i18n/I18nContext.jsx';
import { formatApiError } from '../utils/books.js';
import Modal from '../components/Modal.jsx';
import {
  BookIcon,
  HistoryIcon,
  PlusIcon,
  ServerIcon,
  ShieldIcon,
  TrashIcon,
  UsersIcon,
} from '../components/Icons.jsx';

export default function AdminPortalPage({ mode = 'admin' }) {
  const { user: currentUser, isSuperAdmin } = useAuth();
  const toast = useToast();
  const { t, formatDate, formatNumber } = useI18n();

  const isSuperView = mode === 'super_admin' && isSuperAdmin;

  const [tab, setTab] = useState(isSuperView ? 'services' : 'overview');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [overview, setOverview] = useState(null);
  const [users, setUsers] = useState([]);
  const [books, setBooks] = useState([]);
  const [progress, setProgress] = useState([]);
  const [services, setServices] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [systemStats, setSystemStats] = useState(null);

  // Filters
  const [userSearch, setUserSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [bookSearch, setBookSearch] = useState('');

  // Create user modal (Super Admin)
  const [showCreateUser, setShowCreateUser] = useState(false);
  const [newUser, setNewUser] = useState({ username: '', email: '', password: '', role: 'user' });
  const [createBusy, setCreateBusy] = useState(false);
  const [createErr, setCreateErr] = useState('');

  // Confirm delete user
  const [deletingUser, setDeletingUser] = useState(null);
  const [busyAction, setBusyAction] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const promises = [
        adminApi.overview(),
        adminApi.users({ search: userSearch, role: roleFilter, status: statusFilter }),
        adminApi.books(bookSearch),
        adminApi.progress(),
        adminApi.services(),
        adminApi.auditLogs(60),
      ];
      if (isSuperAdmin) {
        promises.push(adminApi.system());
      }

      const [ov, uRes, bRes, pRes, sRes, aRes, sysRes] = await Promise.all(promises);
      setOverview(ov);
      setUsers(uRes?.users || []);
      setBooks(bRes?.books || []);
      setProgress(pRes?.progress || []);
      setServices(sRes?.services || []);
      setAuditLogs(aRes?.logs || []);
      if (sysRes) setSystemStats(sysRes);
    } catch (err) {
      setError(formatApiError(err, t));
    } finally {
      setLoading(false);
    }
  }, [userSearch, roleFilter, statusFilter, bookSearch, isSuperAdmin, t]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    setTab(isSuperView ? 'services' : 'overview');
  }, [isSuperView]);

  async function handleRoleChange(targetId, nextRole) {
    try {
      await adminApi.updateUserRole(targetId, nextRole);
      toast.success(t('portal.roleUpdated'));
      await loadAll();
    } catch (err) {
      toast.error(formatApiError(err, t));
    }
  }

  async function handleStatusToggle(targetUser) {
    try {
      await adminApi.updateUserStatus(targetUser.id, !targetUser.is_active);
      toast.success(t('portal.statusUpdated'));
      await loadAll();
    } catch (err) {
      toast.error(formatApiError(err, t));
    }
  }

  async function handleDeleteUser() {
    if (!deletingUser) return;
    setBusyAction(true);
    try {
      await adminApi.deleteUser(deletingUser.id);
      toast.success(t('portal.userDeleted'));
      setDeletingUser(null);
      await loadAll();
    } catch (err) {
      toast.error(formatApiError(err, t));
    } finally {
      setBusyAction(false);
    }
  }

  async function handleCreateUser(e) {
    e.preventDefault();
    if (!newUser.username.trim() || !newUser.email.trim() || newUser.password.length < 8) {
      setCreateErr(t('auth.passwordMin'));
      return;
    }
    setCreateErr('');
    setCreateBusy(true);
    try {
      await adminApi.createUser(newUser);
      toast.success(t('portal.userCreated'));
      setNewUser({ username: '', email: '', password: '', role: 'user' });
      setShowCreateUser(false);
      await loadAll();
    } catch (err) {
      setCreateErr(formatApiError(err, t));
    } finally {
      setCreateBusy(false);
    }
  }

  async function handleToggleService(srv) {
    try {
      await adminApi.toggleService(srv.service_key, !srv.is_enabled);
      toast.success(t('portal.serviceUpdated'));
      await loadAll();
    } catch (err) {
      toast.error(formatApiError(err, t));
    }
  }

  async function handleDeleteBook(bookId) {
    try {
      await adminApi.deleteBook(bookId);
      toast.success(t('bookModal.bookDeleted'));
      await loadAll();
    } catch (err) {
      toast.error(formatApiError(err, t));
    }
  }

  async function handleDeleteProgress(progressId) {
    try {
      await adminApi.deleteProgress(progressId);
      toast.success(t('portal.sessionDeleted'));
      await loadAll();
    } catch (err) {
      toast.error(formatApiError(err, t));
    }
  }

  const tabs = [
    { key: 'overview', label: t('portal.tabOverview') },
    { key: 'users', label: `${t('portal.tabUsers')} (${users.length})` },
    { key: 'books', label: `${t('portal.tabBooks')} (${books.length})` },
    { key: 'progress', label: `${t('portal.tabProgress')} (${progress.length})` },
    { key: 'services', label: t('portal.tabServices') },
    { key: 'audit', label: t('portal.tabAudit') },
    ...(isSuperAdmin ? [{ key: 'system', label: t('portal.tabSystem') }] : []),
  ];

  const roleBadge = (r) => {
    const cls = r === 'super_admin' ? 'badge-danger' : r === 'admin' ? 'badge-accent' : 'badge-muted';
    return <span className={`badge ${cls}`}>{t(`roles.${r}`)}</span>;
  };

  return (
    <>
      <div className="page-header">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 4 }}>
            {isSuperView ? <ServerIcon size={20} /> : <ShieldIcon size={20} />}
            <span className={`badge ${isSuperAdmin ? 'badge-danger' : 'badge-accent'}`}>
              {t(`roles.${currentUser?.role || 'admin'}`)}
            </span>
            {overview?.services?.maintenance_mode && (
              <span className="badge badge-danger">{t('portal.maintenanceOn')}</span>
            )}
          </div>
          <h1 className="page-title">
            {isSuperView ? t('portal.superAdminTitle') : t('portal.adminTitle')}
          </h1>
          <p className="page-subtitle">
            {isSuperView ? t('portal.superAdminSubtitle') : t('portal.adminSubtitle')}
          </p>
        </div>

        <div style={{ display: 'flex', gap: 8 }}>
          {isSuperAdmin && (
            <button type="button" className="btn btn-primary" onClick={() => setShowCreateUser(true)}>
              <PlusIcon size={16} />
              <span>{t('portal.createUser')}</span>
            </button>
          )}
          <button type="button" className="btn btn-outline" onClick={loadAll} disabled={loading}>
            {loading && <span className="spinner" />}
            <span>{t('common.retry')}</span>
          </button>
        </div>
      </div>

      {error && <div className="alert alert-danger">{error}</div>}

      <div className="filter-tabs" style={{ marginBottom: 22 }} role="tablist">
        {tabs.map((item) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={tab === item.key}
            className={`tab-btn ${tab === item.key ? 'active' : ''}`}
            onClick={() => setTab(item.key)}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === 'overview' && overview && (
        <>
          <div className="stats-grid">
            <div className="stat-card">
              <div className="stat-label"><UsersIcon size={15} /> {t('portal.totalUsers')}</div>
              <div className="stat-value tabular">{formatNumber(overview.users.total)}</div>
              <div className="field-hint">
                {t('portal.activeUsers')}: {formatNumber(overview.users.active)} · {t('portal.inactiveUsers')}: {formatNumber(overview.users.inactive)}
              </div>
            </div>

            <div className="stat-card">
              <div className="stat-label"><ShieldIcon size={15} /> {t('portal.adminsCount')}</div>
              <div className="stat-value tabular">
                {formatNumber(overview.users.super_admins + overview.users.admins)}
              </div>
              <div className="field-hint">
                {t('roles.super_admin')}: {overview.users.super_admins} · {t('roles.admin')}: {overview.users.admins}
              </div>
            </div>

            <div className="stat-card">
              <div className="stat-label"><BookIcon size={15} /> {t('portal.totalBooks')}</div>
              <div className="stat-value tabular">{formatNumber(overview.books.total_books)}</div>
              <div className="field-hint tabular">
                {formatNumber(overview.books.total_book_pages)} {t('common.pagesUnit')}
              </div>
            </div>

            <div className="stat-card">
              <div className="stat-label"><HistoryIcon size={15} /> {t('portal.totalSessions')}</div>
              <div className="stat-value tabular">{formatNumber(overview.progress.total_sessions)}</div>
              <div className="field-hint tabular">
                {t('portal.pagesToday')}: {formatNumber(overview.progress.pages_today)}
              </div>
            </div>

            <div className="stat-card">
              <div className="stat-label"><ServerIcon size={15} /> {t('portal.servicesOnline')}</div>
              <div className="stat-value tabular" style={{ color: 'var(--ok)' }}>
                {overview.services.enabled_services} / {overview.services.total_services}
              </div>
              <div className="field-hint">
                {overview.services.maintenance_mode ? t('portal.maintenanceOn') : 'Normal operation'}
              </div>
            </div>
          </div>

          <div className="two-col">
            <section className="card">
              <h2 className="section-title">{t('portal.tabServices')}</h2>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {services.map((s) => (
                  <div
                    key={s.service_key}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      paddingBottom: 10,
                      borderBottom: '1px solid var(--line)',
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 600 }}>{s.display_name}</div>
                      <code style={{ fontSize: '0.78rem', color: 'var(--ink-soft)' }}>{s.service_key}</code>
                    </div>
                    <span className={`badge ${s.is_enabled ? (s.service_key === 'maintenance_mode' ? 'badge-danger' : 'badge-ok') : 'badge-muted'}`}>
                      {s.is_enabled ? t('portal.serviceEnabled') : t('portal.serviceDisabled')}
                    </span>
                  </div>
                ))}
              </div>
            </section>

            <section className="card">
              <h2 className="section-title">{t('portal.tabAudit')}</h2>
              {auditLogs.length === 0 ? (
                <p style={{ color: 'var(--ink-soft)', margin: 0 }}>{t('portal.noLogs')}</p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {auditLogs.slice(0, 6).map((log) => (
                    <div key={log.id} style={{ fontSize: '0.85rem', paddingBottom: 8, borderBottom: '1px solid var(--line)' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                        <strong>{log.action}</strong>
                        <span style={{ color: 'var(--ink-soft)', fontSize: '0.76rem' }}>
                          {formatDate(log.created_at, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                        </span>
                      </div>
                      <div style={{ color: 'var(--ink-soft)', fontSize: '0.78rem' }}>
                        {log.actor_username || 'system'} → {log.target_type} #{log.target_id}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </>
      )}

      {tab === 'users' && (
        <section className="card">
          <div className="toolbar">
            <input
              className="input"
              style={{ maxWidth: 250 }}
              placeholder={t('portal.searchUsers')}
              value={userSearch}
              onChange={(e) => setUserSearch(e.target.value)}
            />
            <select className="select" style={{ width: 'auto' }} value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)}>
              <option value="">{t('portal.allRoles')}</option>
              <option value="super_admin">{t('roles.super_admin')}</option>
              <option value="admin">{t('roles.admin')}</option>
              <option value="user">{t('roles.user')}</option>
            </select>
            <select className="select" style={{ width: 'auto' }} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="">{t('portal.allStatuses')}</option>
              <option value="active">{t('portal.statusActive')}</option>
              <option value="inactive">{t('portal.statusInactive')}</option>
            </select>
          </div>

          {!isSuperAdmin && (
            <div className="alert alert-info">{t('portal.superAdminOnlyHint')}</div>
          )}

          {users.length === 0 ? (
            <p style={{ color: 'var(--ink-soft)', margin: 0 }}>{t('portal.noUsers')}</p>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{t('portal.colUser')}</th>
                    <th>{t('portal.colRole')}</th>
                    <th>{t('portal.colStatus')}</th>
                    <th style={{ textAlign: 'end' }}>{t('portal.colBooks')}</th>
                    <th style={{ textAlign: 'end' }}>{t('portal.colPages')}</th>
                    <th style={{ textAlign: 'end' }}>{t('portal.colActions')}</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map((u) => {
                    const isSelf = u.id === currentUser?.id;
                    const canManageStatus =
                      !isSelf && (isSuperAdmin || u.role === 'user');
                    return (
                      <tr key={u.id}>
                        <td>
                          <div style={{ fontWeight: 600 }}>
                            {u.username}{' '}
                            {isSelf && <span className="badge badge-muted">{t('portal.youBadge')}</span>}
                          </div>
                          <div style={{ fontSize: '0.8rem', color: 'var(--ink-soft)' }}>{u.email}</div>
                        </td>
                        <td>
                          {isSuperAdmin && !isSelf ? (
                            <select
                              className="select"
                              style={{ width: 'auto', padding: '5px 8px', fontSize: '0.82rem' }}
                              value={u.role}
                              onChange={(e) => handleRoleChange(u.id, e.target.value)}
                              aria-label={`Role for ${u.username}`}
                            >
                              <option value="user">{t('roles.user')}</option>
                              <option value="admin">{t('roles.admin')}</option>
                              <option value="super_admin">{t('roles.super_admin')}</option>
                            </select>
                          ) : (
                            roleBadge(u.role)
                          )}
                        </td>
                        <td>
                          <span className={`badge ${u.is_active ? 'badge-ok' : 'badge-danger'}`}>
                            {u.is_active ? t('portal.statusActive') : t('portal.statusInactive')}
                          </span>
                        </td>
                        <td style={{ textAlign: 'end' }} className="tabular">{formatNumber(u.books_count)}</td>
                        <td style={{ textAlign: 'end' }} className="tabular">{formatNumber(u.total_pages_read)}</td>
                        <td style={{ textAlign: 'end' }}>
                          <div style={{ display: 'inline-flex', gap: 6 }}>
                            {canManageStatus && (
                              <button
                                type="button"
                                className="btn btn-outline btn-sm"
                                onClick={() => handleStatusToggle(u)}
                              >
                                {u.is_active ? t('portal.suspend') : t('portal.activate')}
                              </button>
                            )}
                            {isSuperAdmin && !isSelf && (
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                style={{ color: 'var(--danger)' }}
                                onClick={() => setDeletingUser(u)}
                                aria-label={t('portal.deleteUser')}
                              >
                                <TrashIcon size={15} />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {tab === 'books' && (
        <section className="card">
          <div className="toolbar">
            <input
              className="input"
              style={{ maxWidth: 300 }}
              placeholder={t('lib.searchPlaceholder')}
              value={bookSearch}
              onChange={(e) => setBookSearch(e.target.value)}
            />
          </div>

          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>{t('bookModal.titleLabel')}</th>
                  <th>{t('portal.colOwner')}</th>
                  <th style={{ textAlign: 'end' }}>{t('portal.colPages')}</th>
                  <th style={{ textAlign: 'end' }}>{t('portal.colActions')}</th>
                </tr>
              </thead>
              <tbody>
                {books.map((b) => (
                  <tr key={b.id}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{b.title}</div>
                      <div style={{ fontSize: '0.8rem', color: 'var(--ink-soft)' }}>
                        {b.author || t('detail.unknownAuthor')}
                      </div>
                    </td>
                    <td>
                      <div>{b.owner_username}</div>
                      <div style={{ fontSize: '0.78rem', color: 'var(--ink-soft)' }}>{b.owner_email}</div>
                    </td>
                    <td style={{ textAlign: 'end' }} className="tabular">
                      {formatNumber(b.pages_read)} / {formatNumber(b.total_pages)}
                    </td>
                    <td style={{ textAlign: 'end' }}>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        style={{ color: 'var(--danger)' }}
                        onClick={() => handleDeleteBook(b.id)}
                        aria-label={t('lib.delete')}
                      >
                        <TrashIcon size={15} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {tab === 'progress' && (
        <section className="card">
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>{t('hist.date')}</th>
                  <th>{t('portal.colOwner')}</th>
                  <th>{t('hist.book')}</th>
                  <th style={{ textAlign: 'end' }}>{t('hist.pages')}</th>
                  <th style={{ textAlign: 'end' }}>{t('portal.colActions')}</th>
                </tr>
              </thead>
              <tbody>
                {progress.map((p) => (
                  <tr key={p.id}>
                    <td>{formatDate(p.reading_date || p.created_at)}</td>
                    <td>
                      <div>{p.owner_username}</div>
                      <div style={{ fontSize: '0.78rem', color: 'var(--ink-soft)' }}>{p.owner_email}</div>
                    </td>
                    <td style={{ fontWeight: 600 }}>{p.book_title}</td>
                    <td style={{ textAlign: 'end', fontWeight: 600 }} className="tabular">
                      +{formatNumber(p.pages_read)}
                    </td>
                    <td style={{ textAlign: 'end' }}>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        style={{ color: 'var(--danger)' }}
                        onClick={() => handleDeleteProgress(p.id)}
                        aria-label={t('lib.delete')}
                      >
                        <TrashIcon size={15} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {tab === 'services' && (
        <section className="card">
          {!isSuperAdmin && (
            <div className="alert alert-info">{t('portal.superAdminOnlyHint')}</div>
          )}
          <div style={{ display: 'grid', gap: 14 }}>
            {services.map((srv) => {
              const isMaintenance = srv.service_key === 'maintenance_mode';
              return (
                <div
                  key={srv.service_key}
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 14,
                    padding: 16,
                    borderRadius: 10,
                    border: '1px solid var(--line)',
                    background: 'var(--bg)',
                  }}
                >
                  <div style={{ flex: 1, minWidth: 220 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                      <strong>{srv.display_name}</strong>
                      <code style={{ fontSize: '0.78rem', color: 'var(--ink-soft)' }}>{srv.service_key}</code>
                      <span className={`badge ${srv.is_enabled ? (isMaintenance ? 'badge-danger' : 'badge-ok') : 'badge-muted'}`}>
                        {srv.is_enabled ? t('portal.serviceEnabled') : t('portal.serviceDisabled')}
                      </span>
                    </div>
                    <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--ink-soft)' }}>
                      {srv.description}
                    </p>
                  </div>

                  {isSuperAdmin && (
                    <button
                      type="button"
                      className={`btn btn-sm ${srv.is_enabled ? (isMaintenance ? 'btn-outline' : 'btn-danger') : 'btn-primary'}`}
                      onClick={() => handleToggleService(srv)}
                    >
                      {srv.is_enabled ? t('portal.disableBtn') : t('portal.enableBtn')}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {tab === 'audit' && (
        <section className="card">
          {auditLogs.length === 0 ? (
            <p style={{ color: 'var(--ink-soft)', margin: 0 }}>{t('portal.noLogs')}</p>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{t('portal.colTime')}</th>
                    <th>{t('portal.colUser')}</th>
                    <th>{t('portal.colAction')}</th>
                    <th>{t('portal.colTarget')}</th>
                  </tr>
                </thead>
                <tbody>
                  {auditLogs.map((log) => (
                    <tr key={log.id}>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        {formatDate(log.created_at, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                      </td>
                      <td>
                        <div style={{ fontWeight: 600 }}>{log.actor_username || 'system'}</div>
                        {log.actor_role && <div style={{ fontSize: '0.75rem', color: 'var(--ink-soft)' }}>{t(`roles.${log.actor_role}`)}</div>}
                      </td>
                      <td><code>{log.action}</code></td>
                      <td style={{ fontSize: '0.84rem', color: 'var(--ink-soft)' }}>
                        {log.target_type} #{log.target_id}
                        {log.details && ` · ${JSON.stringify(log.details)}`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {tab === 'system' && isSuperAdmin && systemStats && (
        <div className="two-col">
          <section className="card">
            <h2 className="section-title">PostgreSQL Telemetry</h2>
            <div className="table-wrap">
              <table className="data-table">
                <tbody>
                  <tr>
                    <td style={{ color: 'var(--ink-soft)' }}>{t('portal.dbName')}</td>
                    <td><code>{systemStats.database.database_name}</code></td>
                  </tr>
                  <tr>
                    <td style={{ color: 'var(--ink-soft)' }}>{t('portal.dbSize')}</td>
                    <td className="tabular">{systemStats.database.database_size}</td>
                  </tr>
                  <tr>
                    <td style={{ color: 'var(--ink-soft)' }}>{t('portal.pgVersion')}</td>
                    <td style={{ fontSize: '0.82rem' }}>{systemStats.database.pg_version}</td>
                  </tr>
                  <tr>
                    <td style={{ color: 'var(--ink-soft)' }}>{t('portal.dbPool')}</td>
                    <td className="tabular">
                      total {systemStats.runtime.pool_total} · idle {systemStats.runtime.pool_idle} · waiting {systemStats.runtime.pool_waiting}
                    </td>
                  </tr>
                  <tr>
                    <td style={{ color: 'var(--ink-soft)' }}>{t('portal.uptime')}</td>
                    <td className="tabular">{systemStats.runtime.uptime_seconds}s ({systemStats.runtime.node_version})</td>
                  </tr>
                  <tr>
                    <td style={{ color: 'var(--ink-soft)' }}>{t('portal.memoryUsed')}</td>
                    <td className="tabular">{systemStats.runtime.heap_used_mb} MB / {systemStats.runtime.rss_mb} MB</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          <section className="card">
            <h2 className="section-title">{t('portal.tableRows')}</h2>
            <div className="table-wrap">
              <table className="data-table">
                <tbody>
                  {Object.entries(systemStats.tables).map(([tbl, count]) => (
                    <tr key={tbl}>
                      <td><code>{tbl.replace(/_rows$/, '')}</code></td>
                      <td style={{ textAlign: 'end', fontWeight: 700 }} className="tabular">
                        {formatNumber(count)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {showCreateUser && (
        <Modal title={t('portal.createUser')} onClose={() => setShowCreateUser(false)}>
          <form onSubmit={handleCreateUser} noValidate>
            {createErr && <div className="alert alert-danger">{createErr}</div>}

            <div className="field">
              <label className="field-label" htmlFor="cu-name">{t('auth.username')}</label>
              <input
                id="cu-name"
                className="input"
                value={newUser.username}
                onChange={(e) => setNewUser((p) => ({ ...p, username: e.target.value }))}
              />
            </div>

            <div className="field">
              <label className="field-label" htmlFor="cu-email">{t('auth.email')}</label>
              <input
                id="cu-email"
                type="email"
                className="input"
                value={newUser.email}
                onChange={(e) => setNewUser((p) => ({ ...p, email: e.target.value }))}
              />
            </div>

            <div className="field">
              <label className="field-label" htmlFor="cu-pass">{t('auth.password')}</label>
              <input
                id="cu-pass"
                type="password"
                className="input"
                value={newUser.password}
                onChange={(e) => setNewUser((p) => ({ ...p, password: e.target.value }))}
              />
              <div className="field-hint">{t('auth.passwordMin')}</div>
            </div>

            <div className="field">
              <label className="field-label" htmlFor="cu-role">{t('portal.colRole')}</label>
              <select
                id="cu-role"
                className="select"
                value={newUser.role}
                onChange={(e) => setNewUser((p) => ({ ...p, role: e.target.value }))}
              >
                <option value="user">{t('roles.user')}</option>
                <option value="admin">{t('roles.admin')}</option>
                <option value="super_admin">{t('roles.super_admin')}</option>
              </select>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20 }}>
              <button type="button" className="btn btn-outline" onClick={() => setShowCreateUser(false)}>
                {t('common.cancel')}
              </button>
              <button type="submit" className="btn btn-primary" disabled={createBusy}>
                {createBusy && <span className="spinner" />}
                <span>{t('portal.createUser')}</span>
              </button>
            </div>
          </form>
        </Modal>
      )}

      {deletingUser && (
        <Modal title={t('portal.deleteUser')} onClose={() => setDeletingUser(null)}>
          <p style={{ margin: '0 0 20px', color: 'var(--ink-soft)' }}>
            {t('portal.confirmDeleteUser', { email: deletingUser.email })}
          </p>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
            <button type="button" className="btn btn-outline" onClick={() => setDeletingUser(null)}>
              {t('common.cancel')}
            </button>
            <button type="button" className="btn btn-danger" onClick={handleDeleteUser} disabled={busyAction}>
              {busyAction && <span className="spinner" />}
              <span>{t('portal.deleteUser')}</span>
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}

