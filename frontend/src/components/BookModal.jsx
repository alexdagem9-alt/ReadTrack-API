import { useState } from 'react';
import Modal from './Modal.jsx';
import { useI18n } from '../i18n/I18nContext.jsx';
import { formatApiError } from '../utils/books.js';

export default function BookModal({ book, onSave, onClose }) {
  const { t } = useI18n();
  const isEdit = Boolean(book);

  const [title, setTitle] = useState(book?.title || '');
  const [author, setAuthor] = useState(book?.author || '');
  const [totalPages, setTotalPages] = useState(book?.total_pages ? String(book.total_pages) : '');
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    const next = {};
    const parsedPages = Number(totalPages);

    if (!title.trim()) next.title = t('bookModal.titleRequired');
    if (!Number.isInteger(parsedPages) || parsedPages <= 0) {
      next.totalPages = t('bookModal.totalPagesInvalid');
    }

    setErrors(next);
    setServerError('');
    if (Object.keys(next).length > 0) return;

    setBusy(true);
    try {
      await onSave({
        title: title.trim(),
        author: author.trim() || null,
        total_pages: parsedPages,
      });
      onClose();
    } catch (err) {
      setServerError(formatApiError(err, t));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={isEdit ? t('bookModal.editTitle') : t('bookModal.addTitle')} onClose={onClose}>
      <form onSubmit={submit} noValidate>
        {serverError && <div className="alert alert-danger">{serverError}</div>}

        <div className="field">
          <label className="field-label" htmlFor="bm-title">{t('bookModal.titleLabel')}</label>
          <input
            id="bm-title"
            className={`input ${errors.title ? 'input-error' : ''}`}
            placeholder={t('bookModal.titlePlaceholder')}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            autoFocus
          />
          {errors.title && <div className="field-error">{errors.title}</div>}
        </div>

        <div className="field">
          <label className="field-label" htmlFor="bm-author">{t('bookModal.authorLabel')}</label>
          <input
            id="bm-author"
            className="input"
            placeholder={t('bookModal.authorPlaceholder')}
            value={author}
            onChange={(e) => setAuthor(e.target.value)}
          />
        </div>

        <div className="field">
          <label className="field-label" htmlFor="bm-pages">{t('bookModal.totalPagesLabel')}</label>
          <input
            id="bm-pages"
            type="number"
            min="1"
            step="1"
            className={`input ${errors.totalPages ? 'input-error' : ''}`}
            placeholder={t('bookModal.totalPagesPlaceholder')}
            value={totalPages}
            onChange={(e) => setTotalPages(e.target.value)}
          />
          {errors.totalPages && <div className="field-error">{errors.totalPages}</div>}
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20 }}>
          <button type="button" className="btn btn-outline" onClick={onClose}>
            {t('bookModal.cancel')}
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy && <span className="spinner" />}
            {isEdit ? t('bookModal.save') : t('bookModal.create')}
          </button>
        </div>
      </form>
    </Modal>
  );
}

