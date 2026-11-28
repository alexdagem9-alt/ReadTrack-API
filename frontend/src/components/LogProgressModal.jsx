import { useState } from 'react';
import Modal from './Modal.jsx';
import { useI18n } from '../i18n/I18nContext.jsx';
import { formatApiError } from '../utils/books.js';

export default function LogProgressModal({ books, initialBookId, onRecord, onClose }) {
  const { t } = useI18n();
  const [bookId, setBookId] = useState(initialBookId || (books[0]?.id ? String(books[0].id) : ''));
  const [pages, setPages] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const selected = books.find((b) => String(b.id) === String(bookId));
  const maxPages = selected?.total_pages || 0;

  async function submit(e) {
    e.preventDefault();
    const num = Number(pages);
    if (!bookId) {
      setError(t('dash.selectBook'));
      return;
    }
    if (!Number.isInteger(num) || num <= 0) {
      setError(t('detail.invalidPages'));
      return;
    }
    if (maxPages > 0 && num > maxPages) {
      setError(t('detail.exceedsTotalPages', { total: maxPages }));
      return;
    }

    setError('');
    setBusy(true);
    try {
      await onRecord({ book_id: Number(bookId), pages_read: num });
      onClose();
    } catch (err) {
      setError(formatApiError(err, t));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={t('detail.logReadingTitle')} onClose={onClose}>
      <form onSubmit={submit} noValidate>
        {error && <div className="alert alert-danger">{error}</div>}

        <div className="field">
          <label className="field-label" htmlFor="lp-book">{t('dash.selectBook')}</label>
          <select
            id="lp-book"
            className="select"
            value={bookId}
            onChange={(e) => {
              setBookId(e.target.value);
              setError('');
            }}
            disabled={Boolean(initialBookId)}
          >
            {books.map((b) => (
              <option key={b.id} value={b.id}>
                {b.title} ({b.pagesRead}/{b.total_pages})
              </option>
            ))}
          </select>
        </div>

        <div className="field">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <label className="field-label" htmlFor="lp-pages">{t('dash.pagesReadLabel')}</label>
            {selected && selected.remaining > 0 && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setPages(String(selected.remaining))}
              >
                {t('detail.fillRemaining', { n: selected.remaining })}
              </button>
            )}
          </div>
          <input
            id="lp-pages"
            type="number"
            min="1"
            max={maxPages || undefined}
            step="1"
            className="input"
            placeholder={t('detail.pagesPlaceholder')}
            value={pages}
            onChange={(e) => setPages(e.target.value)}
            autoFocus
          />
          {maxPages > 0 && (
            <div className="field-hint">{t('detail.maxHint', { max: maxPages })}</div>
          )}
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20 }}>
          <button type="button" className="btn btn-outline" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy && <span className="spinner" />}
            {t('dash.logSessionBtn')}
          </button>
        </div>
      </form>
    </Modal>
  );
}

