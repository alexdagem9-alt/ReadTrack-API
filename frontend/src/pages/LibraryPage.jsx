import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useData } from '../context/DataContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { useI18n } from '../i18n/I18nContext.jsx';
import { formatApiError } from '../utils/books.js';
import { AccessBadge } from '../components/AccessBadge.jsx';
import { BookCover } from '../components/BookCover.jsx';
import BookModal from '../components/BookModal.jsx';
import LogProgressModal from '../components/LogProgressModal.jsx';
import Modal from '../components/Modal.jsx';
import {
  BookOpenIcon,
  CompassIcon,
  EditIcon,
  ExternalLinkIcon,
  GridIcon,
  ListIcon,
  PlusIcon,
  TrashIcon,
} from '../components/Icons.jsx';

export default function LibraryPage() {
  const {
    books,
    shelfItems,
    loading,
    error,
    reload,
    addBook,
    editBook,
    deleteBook,
    logProgress,
    updateShelfItem,
    removeFromShelf,
  } = useData();
  const toast = useToast();
  const { t, formatNumber } = useI18n();

  const [section, setSection] = useState(() => (shelfItems.length > 0 || books.length === 0 ? 'digital' : 'custom'));
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [sortBy, setSortBy] = useState('recent');
  const [viewMode, setViewMode] = useState(() => localStorage.getItem('readtrack.view') || 'grid');

  const [modalBook, setModalBook] = useState(null);
  const [deletingBook, setDeletingBook] = useState(null);
  const [deletingShelf, setDeletingShelf] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [logBookId, setLogBookId] = useState(null);

  const changeView = (mode) => {
    setViewMode(mode);
    localStorage.setItem('readtrack.view', mode);
  };

  // Filtered digital bookshelf (user_library)
  const filteredShelf = useMemo(() => {
    const q = query.trim().toLowerCase();
    return shelfItems
      .filter((item) => statusFilter === 'all' || item.shelf_status === statusFilter)
      .filter((item) => {
        if (!q) return true;
        const title = (item.book?.title || '').toLowerCase();
        const authors = (item.book?.authors || []).map((a) => a.name).join(' ').toLowerCase();
        return title.includes(q) || authors.includes(q);
      })
      .sort((a, b) => {
        if (sortBy === 'title') return (a.book?.title || '').localeCompare(b.book?.title || '');
        if (sortBy === 'progress') return (b.completion_percent || 0) - (a.completion_percent || 0);
        return (
          new Date(b.last_read_at || b.added_at || 0) - new Date(a.last_read_at || a.added_at || 0) ||
          b.id - a.id
        );
      });
  }, [shelfItems, query, statusFilter, sortBy]);

  // Filtered personal custom books (legacy books table)
  const filteredCustom = useMemo(() => {
    const q = query.trim().toLowerCase();
    return books
      .filter((b) => {
        if (statusFilter === 'all') return true;
        if (statusFilter === 'currently_reading' || statusFilter === 'reading') return b.status === 'reading';
        if (statusFilter === 'want_to_read' || statusFilter === 'unread') return b.status === 'unread';
        if (statusFilter === 'completed') return b.status === 'completed';
        return false;
      })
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

  async function confirmDeleteCustom() {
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

  async function confirmDeleteShelf() {
    if (!deletingShelf) return;
    setDeleteBusy(true);
    try {
      await removeFromShelf(deletingShelf.id);
      toast.success(t('shelf.removedToast'));
      setDeletingShelf(null);
    } catch (err) {
      toast.error(formatApiError(err, t));
    } finally {
      setDeleteBusy(false);
    }
  }

  async function handleStatusChange(item, nextStatus) {
    try {
      await updateShelfItem(item.id, { shelf_status: nextStatus });
      toast.success(t('shelf.updatedToast'));
    } catch (err) {
      toast.error(formatApiError(err, t));
    }
  }

  const shelfStatusBadge = (s) => {
    if (s === 'completed') return <span className="badge badge-ok">{t('shelf.statusCompleted')}</span>;
    if (s === 'currently_reading') return <span className="badge badge-accent">{t('shelf.statusCurrentlyReading')}</span>;
    if (s === 'paused') return <span className="badge badge-muted">{t('shelf.statusPaused')}</span>;
    return <span className="badge badge-muted">{t('shelf.statusWantToRead')}</span>;
  };

  const legacyStatusBadge = (status) => {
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
            {section === 'digital'
              ? `${formatNumber(shelfItems.length)} ${t('shelf.digitalTab')}`
              : books.length === 1
              ? t('lib.subtitleOne')
              : t('lib.subtitle', { count: formatNumber(books.length) })}
          </p>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Link to="/discover" className="btn btn-outline">
            <CompassIcon size={16} />
            <span>{t('shelf.browseDiscover')}</span>
          </Link>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              setSection('custom');
              setModalBook('new');
            }}
          >
            <PlusIcon size={16} />
            <span>{t('lib.addBook')}</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="alert alert-danger" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span>{formatApiError(error, t)}</span>
          <button type="button" className="btn btn-outline btn-sm" onClick={reload}>{t('common.retry')}</button>
        </div>
      )}

      <div className="filter-tabs" style={{ marginBottom: 16 }} role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={section === 'digital'}
          className={`tab-btn ${section === 'digital' ? 'active' : ''}`}
          onClick={() => {
            setSection('digital');
            setStatusFilter('all');
          }}
        >
          {t('shelf.digitalTab')} ({shelfItems.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={section === 'custom'}
          className={`tab-btn ${section === 'custom' ? 'active' : ''}`}
          onClick={() => {
            setSection('custom');
            setStatusFilter('all');
          }}
        >
          {t('shelf.customTab')} ({books.length})
        </button>
      </div>

      <div className="toolbar">
        <input
          className="input"
          style={{ maxWidth: 260 }}
          placeholder={t('lib.searchPlaceholder')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />

        <div className="filter-tabs" role="tablist">
          {(section === 'digital'
            ? [
                ['all', t('lib.filterAll')],
                ['currently_reading', t('shelf.statusCurrentlyReading')],
                ['want_to_read', t('shelf.statusWantToRead')],
                ['completed', t('shelf.statusCompleted')],
                ['paused', t('shelf.statusPaused')],
              ]
            : [
                ['all', t('lib.filterAll')],
                ['currently_reading', t('lib.filterReading')],
                ['want_to_read', t('lib.filterUnread')],
                ['completed', t('lib.filterFinished')],
              ]
          ).map(([key, label]) => (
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
            <option value="recent">{t('shelf.sortRecent')}</option>
            <option value="title">{t('shelf.sortTitle')}</option>
            <option value="progress">{t('shelf.sortProgress')}</option>
          </select>

          <button
            type="button"
            className={`btn btn-sm ${viewMode === 'grid' ? 'btn-primary' : 'btn-outline'}`}
            onClick={() => changeView('grid')}
            aria-label={t('lib.gridView')}
          >
            <GridIcon size={15} />
          </button>
          <button
            type="button"
            className={`btn btn-sm ${viewMode === 'list' ? 'btn-primary' : 'btn-outline'}`}
            onClick={() => changeView('list')}
            aria-label={t('lib.listView')}
          >
            <ListIcon size={15} />
          </button>
        </div>
      </div>

      {section === 'digital' ? (
        loading && shelfItems.length === 0 ? (
          <div className="card" style={{ textAlign: 'center', padding: 40 }}>
            <span className="spinner" /> <span style={{ marginInlineStart: 8 }}>{t('common.loading')}</span>
          </div>
        ) : shelfItems.length === 0 ? (
          <div className="card empty-state">
            <h3>{t('shelf.emptyShelf')}</h3>
            <p>{t('shelf.emptyShelfHint')}</p>
            <Link to="/discover" className="btn btn-primary">
              <CompassIcon size={16} />
              <span>{t('shelf.browseDiscover')}</span>
            </Link>
          </div>
        ) : filteredShelf.length === 0 ? (
          <div className="card empty-state">
            <p style={{ margin: 0 }}>{t('lib.emptySearch')}</p>
          </div>
        ) : viewMode === 'grid' ? (
          <div className="books-grid">
            {filteredShelf.map((item) => {
              const b = item.book || {};
              const authorsText =
                Array.isArray(b.authors) && b.authors.length > 0
                  ? b.authors.map((a) => a.name).join(', ')
                  : t('detail.unknownAuthor');
              const pct = Math.min(100, Math.round(item.completion_percent || 0));

              return (
                <article key={item.id} className="book-card">
                  <Link to={`/discover/${b.id}`}>
                    <BookCover title={b.title} author={authorsText} coverUrl={b.cover_url} />
                  </Link>

                  <div style={{ flex: 1 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, marginBottom: 6 }}>
                      {shelfStatusBadge(item.shelf_status)}
                      <span className="tabular" style={{ fontSize: '0.78rem', color: 'var(--ink-soft)' }}>{pct}%</span>
                    </div>

                    <Link to={`/discover/${b.id}`} className="catalog-card-title" style={{ marginBottom: 2 }}>
                      {b.title}
                    </Link>
                    <div style={{ fontSize: '0.84rem', color: 'var(--ink-soft)', marginBottom: 8 }}>
                      {authorsText}
                    </div>

                    <div className="progress-track">
                      <div className={`progress-fill ${item.shelf_status === 'completed' ? 'done' : ''}`} style={{ width: `${pct}%` }} />
                    </div>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingTop: 8, borderTop: '1px solid var(--line)' }}>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <select
                        className="select"
                        style={{ flex: 1, padding: '5px 8px', fontSize: '0.8rem' }}
                        value={item.shelf_status}
                        onChange={(e) => handleStatusChange(item, e.target.value)}
                        aria-label={`Shelf status for ${b.title}`}
                      >
                        <option value="currently_reading">{t('shelf.statusCurrentlyReading')}</option>
                        <option value="want_to_read">{t('shelf.statusWantToRead')}</option>
                        <option value="completed">{t('shelf.statusCompleted')}</option>
                        <option value="paused">{t('shelf.statusPaused')}</option>
                      </select>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        style={{ color: 'var(--danger)' }}
                        onClick={() => setDeletingShelf(item)}
                        aria-label={t('shelf.removeFromShelf')}
                      >
                        <TrashIcon size={14} />
                      </button>
                    </div>

                    {b.eligible_for_reader ? (
                      <Link to={`/read/${item.id}`} className="btn btn-primary btn-sm btn-block">
                        <BookOpenIcon size={14} />
                        <span>{item.current_position ? t('shelf.continueReading') : t('shelf.startReading')}</span>
                      </Link>
                    ) : b.reading_url ? (
                      <a href={b.reading_url} target="_blank" rel="noopener noreferrer" className="btn btn-outline btn-sm btn-block">
                        <ExternalLinkIcon size={14} />
                        <span>{t('discover.openExternal')}</span>
                      </a>
                    ) : (
                      <AccessBadge access={b.reading_access} />
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="book-list">
            {filteredShelf.map((item) => {
              const b = item.book || {};
              const authorsText =
                Array.isArray(b.authors) && b.authors.length > 0
                  ? b.authors.map((a) => a.name).join(', ')
                  : t('detail.unknownAuthor');
              const pct = Math.min(100, Math.round(item.completion_percent || 0));

              return (
                <div key={item.id} className="book-row">
                  <Link to={`/discover/${b.id}`}>
                    <BookCover title={b.title} author={authorsText} coverUrl={b.cover_url} small />
                  </Link>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <Link to={`/discover/${b.id}`} style={{ fontWeight: 700, display: 'block' }}>{b.title}</Link>
                    <div style={{ fontSize: '0.84rem', color: 'var(--ink-soft)' }}>{authorsText}</div>
                  </div>
                  <div style={{ width: 140 }} className="hide-mobile">
                    <div className="progress-track">
                      <div className={`progress-fill ${item.shelf_status === 'completed' ? 'done' : ''}`} style={{ width: `${pct}%` }} />
                    </div>
                    <div style={{ fontSize: '0.76rem', color: 'var(--ink-soft)', marginTop: 4 }} className="tabular">{pct}%</div>
                  </div>
                  {shelfStatusBadge(item.shelf_status)}
                  <div style={{ display: 'flex', gap: 6 }}>
                    {b.eligible_for_reader && (
                      <Link to={`/read/${item.id}`} className="btn btn-primary btn-sm">
                        <BookOpenIcon size={14} />
                        <span>{item.current_position ? t('shelf.continueReading') : t('shelf.startReading')}</span>
                      </Link>
                    )}
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      style={{ color: 'var(--danger)' }}
                      onClick={() => setDeletingShelf(item)}
                      aria-label={t('shelf.removeFromShelf')}
                    >
                      <TrashIcon size={15} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )
      ) : loading && books.length === 0 ? (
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
      ) : filteredCustom.length === 0 ? (
        <div className="card empty-state">
          <p style={{ margin: 0 }}>{t('lib.emptySearch')}</p>
        </div>
      ) : viewMode === 'grid' ? (
        <div className="books-grid">
          {filteredCustom.map((book) => (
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
                {legacyStatusBadge(book.status)}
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
          {filteredCustom.map((book) => (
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
              {legacyStatusBadge(book.status)}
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
            <button type="button" className="btn btn-danger" onClick={confirmDeleteCustom} disabled={deleteBusy}>
              {deleteBusy && <span className="spinner" />}
              {t('bookModal.deleteBtn')}
            </button>
          </div>
        </Modal>
      )}

      {deletingShelf && (
        <Modal title={t('shelf.removeFromShelf')} onClose={() => setDeletingShelf(null)}>
          <p style={{ margin: '0 0 20px', color: 'var(--ink-soft)' }}>
            {t('shelf.removeConfirm', { title: deletingShelf.book?.title || '' })}
          </p>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
            <button type="button" className="btn btn-outline" onClick={() => setDeletingShelf(null)}>
              {t('common.cancel')}
            </button>
            <button type="button" className="btn btn-danger" onClick={confirmDeleteShelf} disabled={deleteBusy}>
              {deleteBusy && <span className="spinner" />}
              {t('lib.delete')}
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
