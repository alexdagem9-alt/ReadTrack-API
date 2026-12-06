import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { analyticsApi } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useData } from '../context/DataContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { useI18n } from '../i18n/I18nContext.jsx';
import { formatApiError } from '../utils/books.js';
import ActivityChart from '../components/ActivityChart.jsx';
import { BookCover } from '../components/BookCover.jsx';
import BookModal from '../components/BookModal.jsx';
import { BookIcon, BookOpenIcon, CheckIcon, ClockIcon, CompassIcon, HistoryIcon, PlusIcon } from '../components/Icons.jsx';

function formatDuration(seconds, t) {
  const s = Number(seconds) || 0;
  const mins = Math.round(s / 60);
  if (mins < 60) return t('analytics.minutesShort', { m: mins });
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return t('analytics.hoursShort', { h, m });
}

export default function DashboardPage() {
  const { user } = useAuth();
  const { books, loading: dataLoading, error: dataError, reload, addBook, logProgress } = useData();
  const toast = useToast();
  const { t, formatDate, formatNumber } = useI18n();

  const [analytics, setAnalytics] = useState(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(true);
  const [analyticsError, setAnalyticsError] = useState('');

  const [quickBookId, setQuickBookId] = useState('');
  const [quickPages, setQuickPages] = useState('');
  const [quickError, setQuickError] = useState('');
  const [quickBusy, setQuickBusy] = useState(false);
  const [showAddBook, setShowAddBook] = useState(false);

  const loadAnalytics = useCallback(async () => {
    setAnalyticsLoading(true);
    setAnalyticsError('');
    try {
      const data = await analyticsApi.overview();
      setAnalytics(data);
    } catch (err) {
      setAnalyticsError(formatApiError(err, t));
    } finally {
      setAnalyticsLoading(false);
    }
  }, [t]);

  useEffect(() => {
    loadAnalytics();
  }, [loadAnalytics]);

  const hour = new Date().getHours();
  const greetingKey =
    hour < 12 ? 'dash.greetingMorning' : hour < 18 ? 'dash.greetingAfternoon' : 'dash.greetingEvening';

  const series = useMemo(() => {
    const raw = analytics?.daily_activity || [];
    return raw.map((d) => ({
      dateKey: d.date_key,
      dateObj: new Date(`${d.date_key}T12:00:00`),
      pages: Number(d.pages) || 0,
    }));
  }, [analytics]);

  const selectedQuickId = quickBookId || (books[0]?.id ? String(books[0].id) : '');
  const selectedQuickBook = books.find((b) => String(b.id) === String(selectedQuickId));

  async function submitQuickLog(e) {
    e.preventDefault();
    if (!selectedQuickBook) return;
    const num = Number(quickPages);
    if (!Number.isInteger(num) || num <= 0) {
      setQuickError(t('detail.invalidPages'));
      return;
    }
    if (num > selectedQuickBook.total_pages) {
      setQuickError(t('detail.exceedsTotalPages', { total: selectedQuickBook.total_pages }));
      return;
    }

    setQuickError('');
    setQuickBusy(true);
    try {
      await logProgress({ book_id: selectedQuickBook.id, pages_read: num });
      setQuickPages('');
      toast.success(t('detail.recordSuccess', { n: num }));
      loadAnalytics();
    } catch (err) {
      setQuickError(formatApiError(err, t));
    } finally {
      setQuickBusy(false);
    }
  }

  const libStats = analytics?.library || { total: 0, currently_reading: 0, completed: 0 };
  const readStats = analytics?.reading || { total_pages_read: 0, pages_today: 0, total_time_seconds: 0 };
  const continueList = analytics?.continue_reading || [];
  const recentlyOpened = analytics?.recently_opened || [];
  const monthlyStats = analytics?.monthly_stats || [];
  const recentHistory = analytics?.recent_history || [];

  const isBusy = (analyticsLoading || dataLoading) && !analytics;

  return (
    <>
      <div className="page-header">
        <div>
          <p style={{ margin: '0 0 4px', fontSize: '0.85rem', color: 'var(--ink-soft)' }}>
            {formatDate(new Date(), { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}
          </p>
          <h1 className="page-title">
            {t(greetingKey)}, {user?.username || 'Reader'}
          </h1>
          <p className="page-subtitle">{t('dash.subtitle')}</p>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Link to="/discover" className="btn btn-outline">
            <CompassIcon size={16} />
            <span>{t('shelf.browseDiscover')}</span>
          </Link>
          <button type="button" className="btn btn-primary" onClick={() => setShowAddBook(true)}>
            <PlusIcon size={16} />
            <span>{t('lib.addBook')}</span>
          </button>
        </div>
      </div>

      {(dataError || analyticsError) && (
        <div className="alert alert-danger" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
          <span>{analyticsError || formatApiError(dataError, t)}</span>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => {
              reload();
              loadAnalytics();
            }}
          >
            {t('common.retry')}
          </button>
        </div>
      )}

      <div className="stats-grid">
        <div className="stat-card">
          <div className="stat-label"><BookIcon size={15} /> {t('dash.totalBooks')}</div>
          <div className="stat-value tabular">{isBusy ? '—' : formatNumber(libStats.total)}</div>
        </div>
        <div className="stat-card">
          <div className="stat-label"><HistoryIcon size={15} /> {t('dash.inProgress')}</div>
          <div className="stat-value tabular">{isBusy ? '—' : formatNumber(libStats.currently_reading)}</div>
        </div>
        <div className="stat-card">
          <div className="stat-label"><CheckIcon size={15} /> {t('dash.finished')}</div>
          <div className="stat-value tabular">{isBusy ? '—' : formatNumber(libStats.completed)}</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">{t('dash.pagesTotal')}</div>
          <div className="stat-value tabular">{isBusy ? '—' : formatNumber(readStats.total_pages_read)}</div>
        </div>
        <div className="stat-card">
          <div className="stat-label"><ClockIcon size={15} /> {t('analytics.readingTime')}</div>
          <div className="stat-value tabular" style={{ color: 'var(--accent)' }}>
            {isBusy ? '—' : formatDuration(readStats.total_time_seconds, t)}
          </div>
        </div>
      </div>

      <div className="two-col">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <section className="card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <h2 className="section-title" style={{ margin: 0 }}>{t('analytics.continueReading')}</h2>
              <Link to="/books" style={{ fontSize: '0.85rem', color: 'var(--accent)', fontWeight: 600 }}>
                {t('dash.viewAll')}
              </Link>
            </div>

            {continueList.length === 0 ? (
              <div className="empty-state" style={{ padding: '22px 12px' }}>
                <p style={{ margin: '0 0 12px' }}>{t('analytics.noDigitalActivity')}</p>
                <Link to="/discover" className="btn btn-outline btn-sm">
                  {t('shelf.browseDiscover')}
                </Link>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                {continueList.map((entry) => {
                  const author = Array.isArray(entry.authors) && entry.authors[0]?.name ? entry.authors[0].name : '';
                  const pct = Math.min(100, Math.round(entry.completion_percent || 0));
                  return (
                    <div
                      key={entry.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 14,
                        paddingBottom: 12,
                        borderBottom: '1px solid var(--line)',
                      }}
                    >
                      <Link to={`/discover/${entry.catalog_book_id}`}>
                        <BookCover title={entry.title} author={author} coverUrl={entry.cover_url} small />
                      </Link>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <Link to={`/discover/${entry.catalog_book_id}`} style={{ fontWeight: 600, display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {entry.title}
                        </Link>
                        <div style={{ fontSize: '0.8rem', color: 'var(--ink-soft)', marginBottom: 6 }}>
                          {entry.current_chapter ? `${entry.current_chapter} · ` : ''}
                          <span className="tabular">{pct}%</span>
                          {entry.total_time_seconds > 0 ? ` · ${formatDuration(entry.total_time_seconds, t)}` : ''}
                        </div>
                        <div className="progress-track">
                          <div className="progress-fill" style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                      {entry.eligible_for_reader && (
                        <Link to={`/read/${entry.id}`} className="btn btn-primary btn-sm">
                          <BookOpenIcon size={14} />
                          <span>{t('shelf.continueReading')}</span>
                        </Link>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section className="card">
            <h2 className="section-title">{t('dash.activity14Days')}</h2>
            <ActivityChart series={series} />
          </section>

          <section className="card">
            <h2 className="section-title">{t('analytics.monthlyStats')}</h2>
            {monthlyStats.length === 0 ? (
              <p style={{ margin: 0, color: 'var(--ink-soft)', fontSize: '0.9rem' }}>{t('dash.noRecentSessions')}</p>
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Month</th>
                      <th style={{ textAlign: 'end' }}>Sessions</th>
                      <th style={{ textAlign: 'end' }}>{t('hist.pages')}</th>
                      <th style={{ textAlign: 'end' }}>{t('analytics.readingTime')}</th>
                      <th style={{ textAlign: 'end' }}>{t('analytics.completedBooks')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {monthlyStats.map((row) => (
                      <tr key={row.month}>
                        <td className="tabular" style={{ fontWeight: 600 }}>{row.month}</td>
                        <td style={{ textAlign: 'end' }} className="tabular">{formatNumber(row.sessions_count)}</td>
                        <td style={{ textAlign: 'end' }} className="tabular">{formatNumber(row.pages_read)}</td>
                        <td style={{ textAlign: 'end' }} className="tabular">{formatDuration(row.duration_seconds, t)}</td>
                        <td style={{ textAlign: 'end' }} className="tabular">{formatNumber(row.books_completed)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          {recentlyOpened.length > 0 && (
            <section className="card">
              <h2 className="section-title">{t('analytics.recentlyOpened')}</h2>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {recentlyOpened.map((item) => (
                  <div
                    key={item.id}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 10,
                      paddingBottom: 8,
                      borderBottom: '1px solid var(--line)',
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <Link to={`/discover/${item.catalog_book_id}`} style={{ fontWeight: 600, display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {item.title}
                      </Link>
                      <span style={{ fontSize: '0.78rem', color: 'var(--ink-soft)' }}>
                        {formatDate(item.last_read_at)} · {Math.round(item.completion_percent || 0)}%
                      </span>
                    </div>
                    {item.eligible_for_reader && (
                      <Link to={`/read/${item.id}`} className="btn btn-outline btn-sm">
                        <BookOpenIcon size={14} />
                      </Link>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}

          {books.length > 0 && (
            <section className="card">
              <h2 className="section-title">{t('dash.quickLog')}</h2>
              <form onSubmit={submitQuickLog} noValidate>
                {quickError && <div className="alert alert-danger">{quickError}</div>}
                <div className="field">
                  <label className="field-label" htmlFor="ql-book">{t('dash.selectBook')}</label>
                  <select
                    id="ql-book"
                    className="select"
                    value={selectedQuickId}
                    onChange={(e) => {
                      setQuickBookId(e.target.value);
                      setQuickError('');
                    }}
                  >
                    {books.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.title} ({b.pagesRead}/{b.total_pages})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="field">
                  <label className="field-label" htmlFor="ql-pages">{t('dash.pagesReadLabel')}</label>
                  <input
                    id="ql-pages"
                    type="number"
                    min="1"
                    max={selectedQuickBook?.total_pages || undefined}
                    step="1"
                    className="input"
                    placeholder={t('detail.pagesPlaceholder')}
                    value={quickPages}
                    onChange={(e) => setQuickPages(e.target.value)}
                  />
                </div>

                <button type="submit" className="btn btn-primary btn-block" disabled={quickBusy}>
                  {quickBusy && <span className="spinner" />}
                  <span>{t('dash.logSessionBtn')}</span>
                </button>
              </form>
            </section>
          )}

          <section className="card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <h2 className="section-title" style={{ margin: 0 }}>{t('dash.recentSessions')}</h2>
              <Link to="/progress" style={{ fontSize: '0.85rem', color: 'var(--accent)', fontWeight: 600 }}>
                {t('dash.viewAll')}
              </Link>
            </div>

            {recentHistory.length === 0 ? (
              <p style={{ margin: 0, fontSize: '0.9rem', color: 'var(--ink-soft)' }}>{t('dash.noRecentSessions')}</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {recentHistory.slice(0, 6).map((row) => (
                  <div
                    key={`${row.kind}-${row.id}`}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 10,
                      fontSize: '0.88rem',
                      paddingBottom: 8,
                      borderBottom: '1px solid var(--line)',
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <Link
                        to={row.kind === 'digital' ? `/discover/${row.catalog_book_id}` : `/books/${row.target_id}`}
                        style={{ fontWeight: 600, display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                      >
                        {row.title}
                      </Link>
                      <span style={{ fontSize: '0.78rem', color: 'var(--ink-soft)' }}>
                        {formatDate(row.activity_date || row.activity_at)}
                        {row.duration_seconds > 0 ? ` · ${formatDuration(row.duration_seconds, t)}` : ''}
                      </span>
                    </div>
                    <span className="badge badge-accent tabular">
                      {row.pages_read > 0
                        ? `+${formatNumber(row.pages_read)} ${t('common.pagesUnit')}`
                        : row.progress_percent !== null
                        ? `${Math.round(row.progress_percent)}%`
                        : 'Session'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>

      {showAddBook && (
        <BookModal
          onSave={async (fields) => {
            await addBook(fields);
            toast.success(t('bookModal.bookAdded'));
            loadAnalytics();
          }}
          onClose={() => setShowAddBook(false)}
        />
      )}
    </>
  );
}
