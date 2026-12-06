import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { catalogApi, libraryApi } from '../api/client.js';
import { useData } from '../context/DataContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { useI18n } from '../i18n/I18nContext.jsx';
import { formatApiError } from '../utils/books.js';
import { AccessBadge, SourceLabel } from '../components/AccessBadge.jsx';
import { BookCover } from '../components/BookCover.jsx';
import { BookOpenIcon, CheckIcon, ExternalLinkIcon, PlusIcon, TrashIcon } from '../components/Icons.jsx';

export default function CatalogBookDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { saveToShelf, updateShelfItem, removeFromShelf } = useData();
  const toast = useToast();
  const { t, formatDate, formatNumber } = useI18n();

  const [book, setBook] = useState(null);
  const [shelfItem, setShelfItem] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selectedStatus, setSelectedStatus] = useState('want_to_read');
  const [busy, setBusy] = useState(false);

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [bookRes, shelfRes] = await Promise.all([
        catalogApi.book(id),
        libraryApi.byCatalog(id).catch(() => ({ item: null })),
      ]);
      setBook(bookRes?.book || null);
      setShelfItem(shelfRes?.item || null);
      if (shelfRes?.item?.shelf_status) {
        setSelectedStatus(shelfRes.item.shelf_status);
      }
    } catch (err) {
      setError(formatApiError(err, t));
    } finally {
      setLoading(false);
    }
  }, [id, t]);

  useEffect(() => {
    loadDetail();
  }, [loadDetail]);

  async function handleAdd(status = selectedStatus) {
    if (!book) return;
    setBusy(true);
    try {
      const saved = await saveToShelf({
        catalog_book_id: book.id,
        shelf_status: status,
      });
      setShelfItem(saved);
      setSelectedStatus(saved.shelf_status);
      toast.success(t('shelf.savedToast'));
      return saved;
    } catch (err) {
      toast.error(formatApiError(err, t));
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function handleStatusChange(nextStatus) {
    if (!shelfItem) return;
    setBusy(true);
    try {
      const updated = await updateShelfItem(shelfItem.id, { shelf_status: nextStatus });
      setShelfItem(updated);
      setSelectedStatus(updated.shelf_status);
      toast.success(t('shelf.updatedToast'));
    } catch (err) {
      toast.error(formatApiError(err, t));
    } finally {
      setBusy(false);
    }
  }

  async function handleRemove() {
    if (!shelfItem) return;
    setBusy(true);
    try {
      await removeFromShelf(shelfItem.id);
      setShelfItem(null);
      toast.success(t('shelf.removedToast'));
    } catch (err) {
      toast.error(formatApiError(err, t));
    } finally {
      setBusy(false);
    }
  }

  async function handleOpenReader(preferredFormat) {
    if (!book) return;
    let targetItem = shelfItem;
    if (!targetItem) {
      targetItem = await saveToShelf({
        catalog_book_id: book.id,
        shelf_status: 'currently_reading',
        preferred_format: preferredFormat,
      }).catch((err) => {
        toast.error(formatApiError(err, t));
        return null;
      });
    } else if (preferredFormat && targetItem.preferred_format !== preferredFormat) {
      targetItem = await updateShelfItem(targetItem.id, { preferred_format: preferredFormat }).catch(() => targetItem);
    }
    if (targetItem) {
      navigate(`/read/${targetItem.id}`);
    }
  }

  if (loading) {
    return (
      <div className="card" style={{ textAlign: 'center', padding: 48 }}>
        <span className="spinner" /> <span style={{ marginInlineStart: 8 }}>{t('common.loading')}</span>
      </div>
    );
  }

  if (error || !book) {
    return (
      <div className="card empty-state">
        <h3>{error || t('detail.bookNotFound')}</h3>
        <Link to="/discover" className="btn btn-outline" style={{ marginTop: 12 }}>
          {t('shelf.backToDiscover')}
        </Link>
      </div>
    );
  }

  const authorsText =
    Array.isArray(book.authors) && book.authors.length > 0
      ? book.authors.map((a) => a.name).join(', ')
      : t('discover.unknownAuthor');
  const canRead = Boolean(book.eligible_for_reader);
  const subjects = Array.isArray(book.subjects) ? book.subjects : [];

  return (
    <>
      <div style={{ marginBottom: 18 }}>
        <Link to="/discover" style={{ fontSize: '0.9rem', color: 'var(--ink-soft)', fontWeight: 500 }}>
          ← {t('shelf.backToDiscover')}
        </Link>
      </div>

      <div className="card" style={{ marginBottom: 22 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 28, alignItems: 'flex-start' }}>
          <div style={{ width: 190, flexShrink: 0 }}>
            <BookCover title={book.title} author={authorsText} coverUrl={book.cover_url} />
          </div>

          <div style={{ flex: 1, minWidth: 260 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
              <AccessBadge access={book.reading_access} />
              <span className="badge badge-muted"><SourceLabel source={book.source} /></span>
              {book.language && <span className="badge badge-muted">{book.language.toUpperCase()}</span>}
            </div>

            <h1 className="page-title">{book.title}</h1>
            {book.subtitle && (
              <p style={{ margin: '4px 0 0', fontSize: '1.05rem', color: 'var(--ink-soft)' }}>
                {book.subtitle}
              </p>
            )}
            <p style={{ margin: '8px 0 14px', fontSize: '1.02rem', fontWeight: 500 }}>
              {authorsText}
            </p>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 18, fontSize: '0.86rem', color: 'var(--ink-soft)', marginBottom: 18 }}>
              {book.published_year && (
                <span>{t('shelf.pubYear')}: <strong style={{ color: 'var(--ink)' }}>{book.published_year}</strong></span>
              )}
              {book.page_count && (
                <span>{t('shelf.pages')}: <strong style={{ color: 'var(--ink)' }}>{formatNumber(book.page_count)}</strong></span>
              )}
              {(book.isbn_13 || book.isbn_10) && (
                <span>{t('shelf.identifiers')}: <code style={{ color: 'var(--ink)' }}>{book.isbn_13 || book.isbn_10}</code></span>
              )}
            </div>

            {shelfItem && (
              <div style={{ marginBottom: 18, padding: '12px 14px', borderRadius: 8, background: 'var(--surface-muted)', maxWidth: 480 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.84rem', marginBottom: 6 }}>
                  <span style={{ fontWeight: 600 }}>{t('shelf.onShelf')}</span>
                  <span className="tabular">{Math.round(shelfItem.completion_percent || 0)}%</span>
                </div>
                <div className="progress-track">
                  <div
                    className={`progress-fill ${shelfItem.shelf_status === 'completed' ? 'done' : ''}`}
                    style={{ width: `${Math.min(100, shelfItem.completion_percent || 0)}%` }}
                  />
                </div>
              </div>
            )}

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
              {canRead && book.epub_url && (
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={busy}
                  onClick={() => handleOpenReader('epub')}
                >
                  <BookOpenIcon size={16} />
                  <span>{shelfItem?.current_position ? t('shelf.continueReading') : t('shelf.readEpub')}</span>
                </button>
              )}

              {canRead && book.pdf_url && (
                <button
                  type="button"
                  className={`btn ${book.epub_url ? 'btn-outline' : 'btn-primary'}`}
                  disabled={busy}
                  onClick={() => handleOpenReader('pdf')}
                >
                  <BookOpenIcon size={16} />
                  <span>{t('shelf.readPdf')}</span>
                </button>
              )}

              {!canRead && book.reading_url && (
                <a
                  href={book.reading_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-primary"
                >
                  <ExternalLinkIcon size={16} />
                  <span>{t('shelf.openExternalProvider')}</span>
                </a>
              )}

              {!shelfItem ? (
                <div style={{ display: 'inline-flex', gap: 8, alignItems: 'center' }}>
                  <select
                    className="select"
                    style={{ width: 'auto' }}
                    value={selectedStatus}
                    onChange={(e) => setSelectedStatus(e.target.value)}
                    aria-label="Reading status"
                  >
                    <option value="want_to_read">{t('shelf.statusWantToRead')}</option>
                    <option value="currently_reading">{t('shelf.statusCurrentlyReading')}</option>
                    <option value="completed">{t('shelf.statusCompleted')}</option>
                    <option value="paused">{t('shelf.statusPaused')}</option>
                  </select>
                  <button type="button" className="btn btn-outline" disabled={busy} onClick={() => handleAdd(selectedStatus)}>
                    <PlusIcon size={15} />
                    <span>{t('shelf.addToShelf')}</span>
                  </button>
                </div>
              ) : (
                <div style={{ display: 'inline-flex', gap: 8, alignItems: 'center' }}>
                  <select
                    className="select"
                    style={{ width: 'auto' }}
                    value={shelfItem.shelf_status}
                    disabled={busy}
                    onChange={(e) => handleStatusChange(e.target.value)}
                    aria-label="Update bookshelf status"
                  >
                    <option value="currently_reading">{t('shelf.statusCurrentlyReading')}</option>
                    <option value="want_to_read">{t('shelf.statusWantToRead')}</option>
                    <option value="completed">{t('shelf.statusCompleted')}</option>
                    <option value="paused">{t('shelf.statusPaused')}</option>
                  </select>
                  <button
                    type="button"
                    className="btn btn-outline"
                    style={{ color: 'var(--danger)' }}
                    disabled={busy}
                    onClick={handleRemove}
                    title={t('shelf.removeFromShelf')}
                    aria-label={t('shelf.removeFromShelf')}
                  >
                    <TrashIcon size={15} />
                  </button>
                </div>
              )}
            </div>

            {!canRead && (
              <div className="alert alert-info" style={{ marginTop: 16, marginBottom: 0 }}>
                {book.reading_access === 'external_preview'
                  ? t('shelf.externalNotice')
                  : book.reading_access === 'restricted'
                  ? t('shelf.restrictedNotice')
                  : t('shelf.metadataNotice')}
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="two-col">
        <section className="card">
          <h2 className="section-title">{t('shelf.description')}</h2>
          <p style={{ margin: 0, color: 'var(--ink-soft)', whiteSpace: 'pre-line' }}>
            {book.description || t('shelf.metadataNotice')}
          </p>

          {subjects.length > 0 && (
            <div style={{ marginTop: 20 }}>
              <h3 style={{ fontSize: '0.92rem', margin: '0 0 10px' }}>{t('shelf.subjects')}</h3>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {subjects.map((subj) => (
                  <Link key={subj} to={`/discover?subject=${encodeURIComponent(subj)}`} className="badge badge-muted">
                    {subj}
                  </Link>
                ))}
              </div>
            </div>
          )}
        </section>

        <section className="card">
          <h2 className="section-title">{t('rights.panelTitle')}</h2>
          <div className="table-wrap">
            <table className="data-table">
              <tbody>
                <tr>
                  <td style={{ color: 'var(--ink-soft)' }}>{t('rights.sourceLabel')}</td>
                  <td style={{ fontWeight: 600 }}><SourceLabel source={book.source} /> (#{book.source_id})</td>
                </tr>
                <tr>
                  <td style={{ color: 'var(--ink-soft)' }}>{t('rights.accessLabel')}</td>
                  <td><AccessBadge access={book.reading_access} /></td>
                </tr>
                <tr>
                  <td style={{ color: 'var(--ink-soft)' }}>{t('rights.statusLabel')}</td>
                  <td>{book.copyright_status}</td>
                </tr>
                <tr>
                  <td style={{ color: 'var(--ink-soft)' }}>{t('rights.licenseLabel')}</td>
                  <td>{book.license_type || '—'}</td>
                </tr>
                <tr>
                  <td style={{ color: 'var(--ink-soft)' }}>Verification</td>
                  <td>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, color: book.rights_verified ? 'var(--ok)' : 'var(--ink-soft)' }}>
                      {book.rights_verified && <CheckIcon size={14} />}
                      {book.rights_verified ? t('rights.verifiedYes') : t('rights.verifiedNo')}
                    </span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          {book.attribution && (
            <p style={{ margin: '14px 0 0', fontSize: '0.82rem', color: 'var(--ink-soft)' }}>
              {book.attribution}
            </p>
          )}
          {book.rights_checked_at && (
            <p style={{ margin: '6px 0 0', fontSize: '0.76rem', color: 'var(--ink-soft)' }}>
              {t('rights.checkedAt', { date: formatDate(book.rights_checked_at) })}
            </p>
          )}
        </section>
      </div>
    </>
  );
}
