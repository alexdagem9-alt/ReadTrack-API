import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { sessionsApi } from '../api/client.js';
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

  const [digitalSessions, setDigitalSessions] = useState([]);
  const [sessionsLoading, setSessionsLoading] = useState(true);
  const [sourceTab, setSourceTab] = useState('all'); // all | digital | manual
  const [bookFilter, setBookFilter] = useState('all');
  const [showLog, setShowLog] = useState(false);

  useEffect(() => {
    setSessionsLoading(true);
    sessionsApi
      .list()
      .then((res) => setDigitalSessions(Array.isArray(res?.sessions) ? res.sessions : []))
      .catch(() => setDigitalSessions([]))
      .finally(() => setSessionsLoading(false));
  }, []);

  const combinedRows = useMemo(() => {
    const dig = digitalSessions.map((s) => ({
      key: `d-${s.id}`,
      kind: 'digital',
      bookKey: `c-${s.catalog_book_id}`,
      bookId: s.catalog_book_id,
      libraryId: s.user_library_id,
      title: s.title,
      date: s.session_date || s.ended_at,
      sortAt: new Date(s.ended_at || s.session_date || 0).getTime(),
      pages: Number(s.pages_read) || 0,
      format: (s.format || 'epub').toUpperCase(),
      progressPercent: Number(s.progress_percent || 0),
      durationSeconds: Number(s.duration_seconds || 0),
    }));

    const man = progress.map((p) => ({
      key: `m-${p.id}`,
      kind: 'manual',
      bookKey: `b-${p.book_id}`,
      bookId: p.book_id,
      title: p.title || `#${p.book_id}`,
      date: p.reading_date || p.created_at,
      sortAt: new Date(p.created_at || p.reading_date || 0).getTime(),
      pages: Number(p.pages_read) || 0,
      format: 'MANUAL',
      progressPercent: null,
      durationSeconds: 0,
    }));

    return [...dig, ...man].sort((a, b) => b.sortAt - a.sortAt);
  }, [digitalSessions, progress]);

  const filtered = useMemo(() => {
    return combinedRows
      .filter((r) => sourceTab === 'all' || r.kind === sourceTab)
      .filter((r) => bookFilter === 'all' || r.bookKey === bookFilter);
  }, [combinedRows, sourceTab, bookFilter]);

  const totalPages = useMemo(
    () => filtered.reduce((sum, r) => sum + r.pages, 0),
    [filtered]
  );

  const uniqueBooks = useMemo(() => {
    const map = new Map();
    for (const r of combinedRows) {
      if (!map.has(r.bookKey)) map.set(r.bookKey, r.title);
    }
    return Array.from(map.entries());
  }, [combinedRows]);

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
        <div className="filter-tabs">
          {[
            ['all', t('lib.filterAll')],
            ['digital', t('shelf.digitalTab')],
            ['manual', t('shelf.customTab')],
          ].map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={`tab-btn ${sourceTab === key ? 'active' : ''}`}
              onClick={() => setSourceTab(key)}
            >
              {label}
            </button>
          ))}
        </div>

        <select
          className="select"
          style={{ maxWidth: 260 }}
          value={bookFilter}
          onChange={(e) => setBookFilter(e.target.value)}
          aria-label={t('hist.book')}
        >
          <option value="all">{t('hist.allBooks')}</option>
          {uniqueBooks.map(([key, title]) => (
            <option key={key} value={key}>{title}</option>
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
        {(loading || sessionsLoading) && combinedRows.length === 0 ? (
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
                  <th>Format</th>
                  <th style={{ textAlign: 'end' }}>Duration / Progress</th>
                  <th style={{ textAlign: 'end' }}>{t('hist.pages')}</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((row) => (
                  <tr key={row.key}>
                    <td>{formatDate(row.date)}</td>
                    <td>
                      <Link
                        to={row.kind === 'digital' ? `/discover/${row.bookId}` : `/books/${row.bookId}`}
                        style={{ fontWeight: 600, color: 'var(--accent)' }}
                      >
                        {row.title}
                      </Link>
                    </td>
                    <td><span className="badge badge-muted">{row.format}</span></td>
                    <td style={{ textAlign: 'end', color: 'var(--ink-soft)', fontSize: '0.84rem' }} className="tabular">
                      {row.kind === 'digital'
                        ? `${Math.round(row.progressPercent || 0)}% · ${Math.round((row.durationSeconds || 0) / 60)}m`
                        : '—'}
                    </td>
                    <td style={{ textAlign: 'end', fontWeight: 600 }} className="tabular">
                      +{formatNumber(row.pages)}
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
