import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useData } from '../context/DataContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { useI18n } from '../i18n/I18nContext.jsx';
import { formatApiError } from '../utils/books.js';
import LogProgressModal from '../components/LogProgressModal.jsx';
import { PlusIcon } from '../components/Icons.jsx';

export default function HistoryPage() {
  const { books, progress, loading, error, reload, logProgress } = useData();
  const toast = useToast();
  const { t, formatDate, formatNumber } = useI18n();

  const [bookFilter, setBookFilter] = useState('all');
  const [showLog, setShowLog] = useState(false);

  const filtered = useMemo(() => {
    if (bookFilter === 'all') return progress;
    return progress.filter((row) => String(row.book_id) === String(bookFilter));
  }, [progress, bookFilter]);

  const totalPages = useMemo(
    () => filtered.reduce((sum, r) => sum + (Number(r.pages_read) || 0), 0),
    [filtered]
  );

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">{t('hist.title')}</h1>
          <p className="page-subtitle">{t('hist.subtitle')}</p>
        </div>

        {books.length > 0 && (
          <button type="button" className="btn btn-primary" onClick={() => setShowLog(true)}>
            <PlusIcon size={16} />
            <span>{t('dash.logSessionBtn')}</span>
          </button>
        )}
      </div>

      {error && (
        <div className="alert alert-danger" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span>{formatApiError(error, t)}</span>
          <button type="button" className="btn btn-outline btn-sm" onClick={reload}>{t('common.retry')}</button>
        </div>
      )}

      <div className="toolbar">
        <select
          className="select"
          style={{ maxWidth: 280 }}
          value={bookFilter}
          onChange={(e) => setBookFilter(e.target.value)}
          aria-label={t('hist.book')}
        >
          <option value="all">{t('hist.allBooks')}</option>
          {books.map((b) => (
            <option key={b.id} value={b.id}>
              {b.title}
            </option>
          ))}
        </select>

        <span style={{ marginInlineStart: 'auto', fontSize: '0.88rem', color: 'var(--ink-soft)' }} className="tabular">
          {t('hist.totalShown', {
            count: formatNumber(filtered.length),
            pages: formatNumber(totalPages),
          })}
        </span>
      </div>

      <div className="card">
        {loading && progress.length === 0 ? (
          <div style={{ textAlign: 'center', padding: 30 }}>
            <span className="spinner" /> {t('common.loading')}
          </div>
        ) : filtered.length === 0 ? (
          <div className="empty-state">
            <h3>{t('hist.noHistory')}</h3>
            <p>{t('hist.noHistoryHint')}</p>
          </div>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>{t('hist.date')}</th>
                  <th>{t('hist.book')}</th>
                  <th style={{ textAlign: 'end' }}>{t('hist.pages')}</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((row) => (
                  <tr key={row.id}>
                    <td>{formatDate(row.reading_date || row.created_at)}</td>
                    <td>
                      <Link to={`/books/${row.book_id}`} style={{ fontWeight: 600, color: 'var(--accent)' }}>
                        {row.title || `#${row.book_id}`}
                      </Link>
                    </td>
                    <td style={{ textAlign: 'end', fontWeight: 600 }} className="tabular">
                      +{formatNumber(row.pages_read)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {showLog && (
        <LogProgressModal
          books={books}
          initialBookId={bookFilter !== 'all' ? bookFilter : undefined}
          onRecord={async (payload) => {
            await logProgress(payload);
            toast.success(t('detail.recordSuccess', { n: payload.pages_read }));
          }}
          onClose={() => setShowLog(false)}
        />
      )}
    </>
  );
}

