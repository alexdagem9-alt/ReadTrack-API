import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { progressApi } from '../api/client.js';
import { useData } from '../context/DataContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { useI18n } from '../i18n/I18nContext.jsx';
import { formatApiError } from '../utils/books.js';
import { BookCover } from '../components/BookCover.jsx';
import BookModal from '../components/BookModal.jsx';
import Modal from '../components/Modal.jsx';
import { CheckIcon, EditIcon, TrashIcon } from '../components/Icons.jsx';

export default function BookDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { books, loading, editBook, deleteBook, logProgress } = useData();
  const toast = useToast();
  const { t, formatDate, formatNumber } = useI18n();

  const book = books.find((b) => String(b.id) === String(id));

  const [sessions, setSessions] = useState([]);
  const [sessionsLoading, setSessionsLoading] = useState(true);
  const [pagesInput, setPagesInput] = useState('');
  const [logError, setLogError] = useState('');
  const [logBusy, setLogBusy] = useState(false);

  const [showEdit, setShowEdit] = useState(false);
  const [showDelete, setShowDelete] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const fetchBookSessions = useCallback(async () => {
    setSessionsLoading(true);
    try {
      const list = await progressApi.forBook(id);
      setSessions(list);
    } catch {
      setSessions([]);
    } finally {
      setSessionsLoading(false);
    }
  }, [id]);

  useEffect(() => {
    fetchBookSessions();
  }, [fetchBookSessions]);

  if (loading && !book) {
    return (
      <div className="card" style={{ textAlign: 'center', padding: 40 }}>
        <span className="spinner" /> {t('common.loading')}
      </div>
    );
  }

  if (!book) {
    return (
      <div className="card empty-state">
        <h3>{t('detail.bookNotFound')}</h3>
        <Link to="/books" className="btn btn-outline" style={{ marginTop: 10 }}>
          {t('detail.backToLibrary')}
        </Link>
      </div>
    );
  }

  const totalRead =
    sessions.length > 0
      ? sessions.reduce((s, r) => s + (Number(r.pages_read) || 0), 0)
      : book.pagesRead;
  const remaining = Math.max(0, book.total_pages - totalRead);
  const rawPct = book.total_pages > 0 ? Math.round((totalRead / book.total_pages) * 100) : 0;
  const pct = Math.min(100, rawPct);

  async function handleRecord(e) {
    e.preventDefault();
    const num = Number(pagesInput);
    if (!Number.isInteger(num) || num <= 0) {
      setLogError(t('detail.invalidPages'));
      return;
    }
    if (num > book.total_pages) {
      setLogError(t('detail.exceedsTotalPages', { total: book.total_pages }));
      return;
    }

    setLogError('');
    setLogBusy(true);
    try {
      await logProgress({ book_id: book.id, pages_read: num });
      setPagesInput('');
      toast.success(t('detail.recordSuccess', { n: num }));
      await fetchBookSessions();
    } catch (err) {
      setLogError(formatApiError(err, t));
    } finally {
      setLogBusy(false);
    }
  }

  async function handleDelete() {
    setDeleteBusy(true);
    try {
      await deleteBook(book.id);
      toast.success(t('bookModal.bookDeleted'));
      navigate('/books', { replace: true });
    } catch (err) {
      toast.error(formatApiError(err, t));
    } finally {
      setDeleteBusy(false);
    }
  }

  return (
    <>
      <div style={{ marginBottom: 18 }}>
        <Link to="/books" style={{ fontSize: '0.9rem', color: 'var(--ink-soft)', fontWeight: 500 }}>
          ← {t('detail.backToLibrary')}
        </Link>
      </div>

      <div className="card" style={{ marginBottom: 24 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 24, alignItems: 'flex-start' }}>
          <div style={{ width: 170, flexShrink: 0 }}>
            <BookCover title={book.title} author={book.author} />
          </div>

          <div style={{ flex: 1, minWidth: 240 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
              <div>
                <h1 className="page-title">{book.title}</h1>
                <p style={{ margin: '4px 0 8px', fontSize: '1.02rem', color: 'var(--ink-soft)' }}>
                  {book.author || t('detail.unknownAuthor')}
                </p>
                {book.created_at && (
                  <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--ink-soft)' }}>
                    {t('common.addedOn', { date: formatDate(book.created_at) })}
                  </p>
                )}
              </div>

              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" className="btn btn-outline btn-sm" onClick={() => setShowEdit(true)}>
                  <EditIcon size={14} />
                  <span>{t('lib.edit')}</span>
                </button>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  style={{ color: 'var(--danger)' }}
                  onClick={() => setShowDelete(true)}
                >
                  <TrashIcon size={14} />
                  <span>{t('lib.delete')}</span>
                </button>
              </div>
            </div>

            <div style={{ marginTop: 22, maxWidth: 520 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 8 }}>
                <span style={{ fontWeight: 600 }} className="tabular">
                  {t('detail.progressSummary', {
                    read: formatNumber(totalRead),
                    total: formatNumber(book.total_pages),
                    pct: rawPct,
                  })}
                </span>
                {remaining === 0 && (
                  <span className="badge badge-ok">
                    <CheckIcon size={13} /> {t('detail.completedMsg')}
                  </span>
                )}
              </div>

              <div className="progress-track" style={{ height: 10 }}>
                <div className={`progress-fill ${remaining === 0 ? 'done' : ''}`} style={{ width: `${pct}%` }} />
              </div>

              {remaining > 0 && (
                <p style={{ margin: '8px 0 0', fontSize: '0.85rem', color: 'var(--ink-soft)' }}>
                  {t('detail.remainingPages', { remaining: formatNumber(remaining) })}
                </p>
              )}
            </div>

            <form onSubmit={handleRecord} noValidate style={{ marginTop: 24, paddingTop: 18, borderTop: '1px solid var(--line)', maxWidth: 520 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <h2 style={{ margin: 0, fontSize: '1rem', fontWeight: 600 }}>{t('detail.logReadingTitle')}</h2>
                {remaining > 0 && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setPagesInput(String(remaining))}
                  >
                    {t('detail.fillRemaining', { n: remaining })}
                  </button>
                )}
              </div>

              {logError && <div className="alert alert-danger">{logError}</div>}

              <div style={{ display: 'flex', gap: 10 }}>
                <input
                  type="number"
                  min="1"
                  max={book.total_pages}
                  step="1"
                  className="input"
                  placeholder={t('detail.pagesPlaceholder')}
                  value={pagesInput}
                  onChange={(e) => setPagesInput(e.target.value)}
                />
                <button type="submit" className="btn btn-primary" disabled={logBusy} style={{ whiteSpace: 'nowrap' }}>
                  {logBusy && <span className="spinner" />}
                  <span>{t('dash.logSessionBtn')}</span>
                </button>
              </div>
              <div className="field-hint">{t('detail.maxHint', { max: formatNumber(book.total_pages) })}</div>
            </form>
          </div>
        </div>
      </div>

      <section className="card">
        <h2 className="section-title">{t('detail.sessionHistory')}</h2>
        {sessionsLoading ? (
          <div style={{ padding: 20, color: 'var(--ink-soft)' }}>
            <span className="spinner" /> {t('common.loading')}
          </div>
        ) : sessions.length === 0 ? (
          <p style={{ margin: 0, color: 'var(--ink-soft)' }}>{t('detail.noSessionsYet')}</p>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>{t('hist.date')}</th>
                  <th style={{ textAlign: 'end' }}>{t('hist.pages')}</th>
                </tr>
              </thead>
              <tbody>
                {sessions.map((s) => (
                  <tr key={s.id}>
                    <td>{formatDate(s.reading_date || s.created_at)}</td>
                    <td style={{ textAlign: 'end', fontWeight: 600 }} className="tabular">
                      +{formatNumber(s.pages_read)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {showEdit && (
        <BookModal
          book={book}
          onSave={async (fields) => {
            await editBook(book.id, fields);
            toast.success(t('bookModal.bookUpdated'));
          }}
          onClose={() => setShowEdit(false)}
        />
      )}

      {showDelete && (
        <Modal title={t('bookModal.deleteTitle')} onClose={() => setShowDelete(false)}>
          <p style={{ margin: '0 0 20px', color: 'var(--ink-soft)' }}>
            {t('bookModal.deleteConfirm', { title: book.title })}
          </p>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
            <button type="button" className="btn btn-outline" onClick={() => setShowDelete(false)}>
              {t('bookModal.cancel')}
            </button>
            <button type="button" className="btn btn-danger" onClick={handleDelete} disabled={deleteBusy}>
              {deleteBusy && <span className="spinner" />}
              {t('bookModal.deleteBtn')}
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}

