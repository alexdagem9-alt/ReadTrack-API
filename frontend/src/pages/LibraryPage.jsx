import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useData } from '../context/DataContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { useI18n } from '../i18n/I18nContext.jsx';
import { formatApiError } from '../utils/books.js';
import { BookCover } from '../components/BookCover.jsx';
import BookModal from '../components/BookModal.jsx';
import LogProgressModal from '../components/LogProgressModal.jsx';
import Modal from '../components/Modal.jsx';
import { EditIcon, GridIcon, ListIcon, PlusIcon, TrashIcon } from '../components/Icons.jsx';

export default function LibraryPage() {
  const { books, loading, error, reload, addBook, editBook, deleteBook, logProgress } = useData();
  const toast = useToast();
  const { t, formatNumber } = useI18n();

  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [sortBy, setSortBy] = useState('newest');
  const [viewMode, setViewMode] = useState(() => localStorage.getItem('readtrack.view') || 'grid');

  const [modalBook, setModalBook] = useState(null); // null | 'new' | bookObj
  const [deletingBook, setDeletingBook] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [logBookId, setLogBookId] = useState(null);

  const changeView = (mode) => {
    setViewMode(mode);
    localStorage.setItem('readtrack.view', mode);
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return books
      .filter((b) => statusFilter === 'all' || b.status === statusFilter)
      .filter(
        (b) =>
          !q ||
          b.title.toLowerCase().includes(q) ||
          (b.author && b.author.toLowerCase().includes(q))
      )
      .sort((a, b) => {
        if (sortBy === 'title') return a.title.localeCompare(b.title);
        if (sortBy === 'progress') return b.rawPct - a.rawPct;
        return new Date(b.created_at || 0) - new Date(a.created_at || 0) || b.id - a.id;
      });
  }, [books, query, statusFilter, sortBy]);

  async function confirmDelete() {
    if (!deletingBook) return;
    setDeleteBusy(true);
    try {
      await deleteBook(deletingBook.id);
      toast.success(t('bookModal.bookDeleted'));
      setDeletingBook(null);
    } catch (err) {
      toast.error(formatApiError(err, t));
    } finally {
      setDeleteBusy(false);
    }
  }

  const statusBadge = (status) => {
    if (status === 'completed') return <span className="badge badge-ok">{t('lib.finishedBadge')}</span>;
    if (status === 'reading') return <span className="badge badge-accent">{t('lib.readingBadge')}</span>;
    return <span className="badge badge-muted">{t('lib.unreadBadge')}</span>;
  };

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">{t('lib.title')}</h1>
          <p className="page-subtitle">
            {books.length === 1 ? t('lib.subtitleOne') : t('lib.subtitle', { count: formatNumber(books.length) })}
          </p>
        </div>

        <button type="button" className="btn btn-primary" onClick={() => setModalBook('new')}>
          <PlusIcon size={16} />
          <span>{t('lib.addBook')}</span>
        </button>
      </div>

      {error && (
        <div className="alert alert-danger" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span>{formatApiError(error, t)}</span>
          <button type="button" className="btn btn-outline btn-sm" onClick={reload}>{t('common.retry')}</button>
        </div>
      )}

      <div className="toolbar">
        <input
          className="input"
          style={{ maxWidth: 260 }}
          placeholder={t('lib.searchPlaceholder')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />

        <div className="filter-tabs" role="tablist">
          {[
            ['all', t('lib.filterAll')],
            ['reading', t('lib.filterReading')],
            ['unread', t('lib.filterUnread')],
            ['completed', t('lib.filterFinished')],
          ].map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={statusFilter === key}
              className={`tab-btn ${statusFilter === key ? 'active' : ''}`}
              onClick={() => setStatusFilter(key)}
            >
              {label}
            </button>
          ))}
        </div>

        <div style={{ marginInlineStart: 'auto', display: 'flex', alignItems: 'center', gap: 8 }}>
          <select className="select" style={{ width: 'auto' }} value={sortBy} onChange={(e) => setSortBy(e.target.value)}>
            <option value="newest">{t('lib.sortNewest')}</option>
            <option value="title">{t('lib.sortTitle')}</option>
            <option value="progress">{t('lib.sortProgress')}</option>
          </select>

          <button
            type="button"
            className={`btn btn-sm ${viewMode === 'grid' ? 'btn-primary' : 'btn-outline'}`}
            onClick={() => changeView('grid')}
            aria-label={t('lib.gridView')}
            title={t('lib.gridView')}
          >
            <GridIcon size={15} />
          </button>
          <button
            type="button"
            className={`btn btn-sm ${viewMode === 'list' ? 'btn-primary' : 'btn-outline'}`}
            onClick={() => changeView('list')}
            aria-label={t('lib.listView')}
            title={t('lib.listView')}
          >
            <ListIcon size={15} />
          </button>
        </div>
      </div>

      {loading && books.length === 0 ? (
        <div className="card" style={{ textAlign: 'center', padding: 40 }}>
          <span className="spinner" /> <span style={{ marginInlineStart: 8 }}>{t('common.loading')}</span>
        </div>
      ) : books.length === 0 ? (
        <div className="card empty-state">
          <h3>{t('lib.emptyLibrary')}</h3>
          <p>{t('lib.emptyLibraryHint')}</p>
          <button type="button" className="btn btn-primary" onClick={() => setModalBook('new')}>
            <PlusIcon size={16} />
            <span>{t('lib.addBook')}</span>
          </button>
        </div>
      ) : filtered.length === 0 ? (
        <div className="card empty-state">
          <p style={{ margin: 0 }}>{t('lib.emptySearch')}</p>
        </div>
      ) : viewMode === 'grid' ? (
        <div className="books-grid">
          {filtered.map((book) => (
            <article key={book.id} className="book-card">
              <Link to={`/books/${book.id}`}>
                <BookCover title={book.title} author={book.author} />
              </Link>

              <div style={{ flex: 1 }}>
                <Link to={`/books/${book.id}`} style={{ fontWeight: 700, fontSize: '0.98rem', display: 'block', marginBottom: 2 }}>
                  {book.title}
                </Link>
                <div style={{ fontSize: '0.84rem', color: 'var(--ink-soft)', marginBottom: 8 }}>
                  {book.author || t('detail.unknownAuthor')}
                </div>

                <div className="progress-track">
                  <div
                    className={`progress-fill ${book.status === 'completed' ? 'done' : ''}`}
                    style={{ width: `${book.percent}%` }}
                  />
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.78rem', color: 'var(--ink-soft)', marginTop: 5 }}>
                  <span className="tabular">{t('lib.pagesOf', { read: formatNumber(book.pagesRead), total: formatNumber(book.total_pages) })}</span>
                  <span className="tabular">{book.rawPct}%</span>
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingTop: 8, borderTop: '1px solid var(--line)' }}>
                {statusBadge(book.status)}
                <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setLogBookId(String(book.id))}
                    title={t('lib.logPages')}
                    aria-label={t('lib.logPages')}
                  >
                    +
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setModalBook(book)}
                    title={t('lib.edit')}
                    aria-label={t('lib.edit')}
                  >
                    <EditIcon size={14} />
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setDeletingBook(book)}
                    title={t('lib.delete')}
                    aria-label={t('lib.delete')}
                    style={{ color: 'var(--danger)' }}
                  >
                    <TrashIcon size={14} />
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <div className="book-list">
          {filtered.map((book) => (
            <div key={book.id} className="book-row">
              <Link to={`/books/${book.id}`}>
                <BookCover title={book.title} author={book.author} small />
              </Link>
              <div style={{ flex: 1, minWidth: 0 }}>
                <Link to={`/books/${book.id}`} style={{ fontWeight: 700, display: 'block' }}>
                  {book.title}
                </Link>
                <div style={{ fontSize: '0.84rem', color: 'var(--ink-soft)' }}>
                  {book.author || t('detail.unknownAuthor')} · {t('lib.pagesCount', { total: formatNumber(book.total_pages) })}
                </div>
              </div>
              <div style={{ width: 150 }} className="hide-mobile">
                <div className="progress-track">
                  <div className={`progress-fill ${book.status === 'completed' ? 'done' : ''}`} style={{ width: `${book.percent}%` }} />
                </div>
                <div style={{ fontSize: '0.76rem', color: 'var(--ink-soft)', marginTop: 4 }} className="tabular">
                  {t('lib.pagesOf', { read: formatNumber(book.pagesRead), total: formatNumber(book.total_pages) })} ({book.rawPct}%)
                </div>
              </div>
              {statusBadge(book.status)}
              <div style={{ display: 'flex', gap: 4 }}>
                <button type="button" className="btn btn-outline btn-sm" onClick={() => setLogBookId(String(book.id))}>
                  +{t('lib.logPages')}
                </button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setModalBook(book)} aria-label={t('lib.edit')}>
                  <EditIcon size={15} />
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setDeletingBook(book)}
                  aria-label={t('lib.delete')}
                  style={{ color: 'var(--danger)' }}
                >
                  <TrashIcon size={15} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {modalBook && (
        <BookModal
          book={modalBook === 'new' ? null : modalBook}
          onSave={async (fields) => {
            if (modalBook === 'new') {
              await addBook(fields);
              toast.success(t('bookModal.bookAdded'));
            } else {
              await editBook(modalBook.id, fields);
              toast.success(t('bookModal.bookUpdated'));
            }
          }}
          onClose={() => setModalBook(null)}
        />
      )}

      {logBookId && (
        <LogProgressModal
          books={books}
          initialBookId={logBookId}
          onRecord={async (payload) => {
            await logProgress(payload);
            toast.success(t('detail.recordSuccess', { n: payload.pages_read }));
          }}
          onClose={() => setLogBookId(null)}
        />
      )}

      {deletingBook && (
        <Modal title={t('bookModal.deleteTitle')} onClose={() => setDeletingBook(null)}>
          <p style={{ margin: '0 0 20px', color: 'var(--ink-soft)' }}>
            {t('bookModal.deleteConfirm', { title: deletingBook.title })}
          </p>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
            <button type="button" className="btn btn-outline" onClick={() => setDeletingBook(null)}>
              {t('bookModal.cancel')}
            </button>
            <button type="button" className="btn btn-danger" onClick={confirmDelete} disabled={deleteBusy}>
              {deleteBusy && <span className="spinner" />}
              {t('bookModal.deleteBtn')}
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}

