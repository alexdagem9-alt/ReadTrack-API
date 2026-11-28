import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { useData } from '../context/DataContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { useI18n } from '../i18n/I18nContext.jsx';
import { build14DaySeries, extractDateKey, formatApiError, localIsoDate } from '../utils/books.js';
import ActivityChart from '../components/ActivityChart.jsx';
import { BookCover } from '../components/BookCover.jsx';
import BookModal from '../components/BookModal.jsx';
import LogProgressModal from '../components/LogProgressModal.jsx';
import { BookIcon, CheckIcon, HistoryIcon, PlusIcon } from '../components/Icons.jsx';

export default function DashboardPage() {
  const { user } = useAuth();
  const { books, progress, loading, error, reload, addBook, logProgress } = useData();
  const toast = useToast();
  const { t, formatDate, formatNumber } = useI18n();

  const [quickBookId, setQuickBookId] = useState('');
  const [quickPages, setQuickPages] = useState('');
  const [quickError, setQuickError] = useState('');
  const [quickBusy, setQuickBusy] = useState(false);

  const [showAddBook, setShowAddBook] = useState(false);
  const [logModalBookId, setLogModalBookId] = useState(null);

  const hour = new Date().getHours();
  const greetingKey =
    hour < 12 ? 'dash.greetingMorning' : hour < 18 ? 'dash.greetingAfternoon' : 'dash.greetingEvening';

  const stats = useMemo(() => {
    const todayKey = localIsoDate();
    const totalBooks = books.length;
    const inProgress = books.filter((b) => b.status === 'reading').length;
    const finished = books.filter((b) => b.status === 'completed').length;
    const totalPages = progress.reduce((s, r) => s + (Number(r.pages_read) || 0), 0);
    const pagesToday = progress
      .filter((r) => extractDateKey(r) === todayKey)
      .reduce((s, r) => s + (Number(r.pages_read) || 0), 0);

    return { totalBooks, inProgress, finished, totalPages, pagesToday };
  }, [books, progress]);

  const series = useMemo(() => build14DaySeries(progress), [progress]);
  const activeBooks = useMemo(() => books.filter((b) => b.status === 'reading'), [books]);
  const recentSessions = useMemo(() => progress.slice(0, 6), [progress]);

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
    } catch (err) {
      setQuickError(formatApiError(err, t));
    } finally {
      setQuickBusy(false);
    }
  }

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

        <button type="button" className="btn btn-primary" onClick={() => setShowAddBook(true)}>
          <PlusIcon size={16} />
          <span>{t('lib.addBook')}</span>
        </button>
      </div>

      {error && (
        <div className="alert alert-danger" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
          <span>{formatApiError(error, t)}</span>
          <button type="button" className="btn btn-outline btn-sm" onClick={reload}>
            {t('common.retry')}
          </button>
        </div>
      )}

      <div className="stats-grid">
        <div className="stat-card">
          <div className="stat-label"><BookIcon size={15} /> {t('dash.totalBooks')}</div>
          <div className="stat-value tabular">{loading && books.length === 0 ? '—' : formatNumber(stats.totalBooks)}</div>
        </div>
        <div className="stat-card">
          <div className="stat-label"><HistoryIcon size={15} /> {t('dash.inProgress')}</div>
          <div className="stat-value tabular">{loading && books.length === 0 ? '—' : formatNumber(stats.inProgress)}</div>
        </div>
        <div className="stat-card">
          <div className="stat-label"><CheckIcon size={15} /> {t('dash.finished')}</div>
          <div className="stat-value tabular">{loading && books.length === 0 ? '—' : formatNumber(stats.finished)}</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">{t('dash.pagesTotal')}</div>
          <div className="stat-value tabular">{loading && books.length === 0 ? '—' : formatNumber(stats.totalPages)}</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">{t('dash.pagesToday')}</div>
          <div className="stat-value tabular" style={{ color: 'var(--accent)' }}>
            {loading && books.length === 0 ? '—' : formatNumber(stats.pagesToday)}
          </div>
        </div>
      </div>

      <div className="two-col">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <section className="card">
            <h2 className="section-title">{t('dash.activity14Days')}</h2>
            <ActivityChart series={series} />
          </section>

          <section className="card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <h2 className="section-title" style={{ margin: 0 }}>{t('dash.currentlyReading')}</h2>
              <Link to="/books" style={{ fontSize: '0.85rem', color: 'var(--accent)', fontWeight: 600 }}>
                {t('dash.viewAll')}
              </Link>
            </div>

            {books.length === 0 ? (
              <div className="empty-state">
                <p>{t('dash.noBooksYet')}</p>
                <button type="button" className="btn btn-outline btn-sm" onClick={() => setShowAddBook(true)}>
                  {t('dash.addFirstBook')}
                </button>
              </div>
            ) : activeBooks.length === 0 ? (
              <div className="empty-state" style={{ padding: '20px 12px' }}>
                <p style={{ margin: 0 }}>{t('dash.noCurrentlyReading')}</p>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                {activeBooks.map((book) => (
                  <div
                    key={book.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 14,
                      paddingBottom: 12,
                      borderBottom: '1px solid var(--line)',
                    }}
                  >
                    <Link to={`/books/${book.id}`}>
                      <BookCover title={book.title} author={book.author} small />
                    </Link>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <Link to={`/books/${book.id}`} style={{ fontWeight: 600, display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {book.title}
                      </Link>
                      <div style={{ fontSize: '0.8rem', color: 'var(--ink-soft)', marginBottom: 6 }}>
                        {t('lib.pagesOf', { read: formatNumber(book.pagesRead), total: formatNumber(book.total_pages) })} · <span className="tabular">{book.rawPct}%</span>
                      </div>
                      <div className="progress-track">
                        <div className="progress-fill" style={{ width: `${book.percent}%` }} />
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      onClick={() => setLogModalBookId(String(book.id))}
                    >
                      +{t('lib.logPages')}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <section className="card">
            <h2 className="section-title">{t('dash.quickLog')}</h2>
            {books.length === 0 ? (
              <p style={{ margin: 0, fontSize: '0.9rem', color: 'var(--ink-soft)' }}>{t('dash.noBooksYet')}</p>
            ) : (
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
            )}
          </section>

          <section className="card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <h2 className="section-title" style={{ margin: 0 }}>{t('dash.recentSessions')}</h2>
              <Link to="/progress" style={{ fontSize: '0.85rem', color: 'var(--accent)', fontWeight: 600 }}>
                {t('dash.viewAll')}
              </Link>
            </div>

            {recentSessions.length === 0 ? (
              <p style={{ margin: 0, fontSize: '0.9rem', color: 'var(--ink-soft)' }}>{t('dash.noRecentSessions')}</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {recentSessions.map((row) => (
                  <div
                    key={row.id}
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
                      <Link to={`/books/${row.book_id}`} style={{ fontWeight: 600, display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {row.title || `#${row.book_id}`}
                      </Link>
                      <span style={{ fontSize: '0.78rem', color: 'var(--ink-soft)' }}>
                        {formatDate(row.reading_date || row.created_at)}
                      </span>
                    </div>
                    <span className="badge badge-accent tabular">
                      +{formatNumber(row.pages_read)} {t('common.pagesUnit')}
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
          }}
          onClose={() => setShowAddBook(false)}
        />
      )}

      {logModalBookId && (
        <LogProgressModal
          books={books}
          initialBookId={logModalBookId}
          onRecord={async (payload) => {
            await logProgress(payload);
            toast.success(t('detail.recordSuccess', { n: payload.pages_read }));
          }}
          onClose={() => setLogModalBookId(null)}
        />
      )}
    </>
  );
}

