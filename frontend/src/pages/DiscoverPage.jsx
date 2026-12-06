import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { catalogApi } from '../api/client.js';
import { useData } from '../context/DataContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { useI18n } from '../i18n/I18nContext.jsx';
import { formatApiError } from '../utils/books.js';
import { AccessBadge, SourceLabel } from '../components/AccessBadge.jsx';
import { BookCover } from '../components/BookCover.jsx';
import {
  BookOpenIcon,
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ExternalLinkIcon,
  PlusIcon,
  SearchIcon,
} from '../components/Icons.jsx';

export default function DiscoverPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { shelfItems, saveToShelf } = useData();
  const toast = useToast();
  const { t, formatNumber } = useI18n();

  const [queryInput, setQueryInput] = useState(() => searchParams.get('q') || '');
  const [debouncedQuery, setDebouncedQuery] = useState(() => searchParams.get('q') || '');
  const [authorFilter, setAuthorFilter] = useState('');
  const [debouncedAuthor, setDebouncedAuthor] = useState('');
  const [subject, setSubject] = useState(() => searchParams.get('subject') || '');
  const [language, setLanguage] = useState('');
  const [source, setSource] = useState('all');
  const [access, setAccess] = useState('all');
  const [page, setPage] = useState(1);

  const [categories, setCategories] = useState([]);
  const [languages, setLanguages] = useState([]);
  const [books, setBooks] = useState([]);
  const [warnings, setWarnings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [savingId, setSavingId] = useState(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(queryInput.trim());
      setDebouncedAuthor(authorFilter.trim());
      setPage(1);
    }, 350);
    return () => clearTimeout(timer);
  }, [queryInput, authorFilter]);

  useEffect(() => {
    catalogApi
      .categories()
      .then((res) => {
        setCategories(Array.isArray(res?.categories) ? res.categories : []);
        setLanguages(Array.isArray(res?.languages) ? res.languages : []);
      })
      .catch(() => {});
  }, []);

  const hasFilters = Boolean(
    debouncedQuery || debouncedAuthor || subject || language || source !== 'all' || access !== 'all'
  );

  const loadBooks = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      if (!hasFilters && page === 1) {
        const res = await catalogApi.featured(12);
        setBooks(Array.isArray(res?.books) ? res.books : []);
        setWarnings([]);
      } else {
        const res = await catalogApi.search({
          q: debouncedQuery,
          author: debouncedAuthor,
          subject,
          language,
          source,
          access,
          page,
          limit: 16,
        });
        setBooks(Array.isArray(res?.books) ? res.books : []);
        setWarnings(Array.isArray(res?.warnings) ? res.warnings : []);
      }
    } catch (err) {
      setError(formatApiError(err, t));
      setBooks([]);
    } finally {
      setLoading(false);
    }
  }, [hasFilters, page, debouncedQuery, debouncedAuthor, subject, language, source, access, t]);

  useEffect(() => {
    loadBooks();
  }, [loadBooks]);

  const shelfByCatalogId = new Map(shelfItems.map((item) => [String(item.catalog_book_id), item]));

  async function handleQuickSave(book) {
    setSavingId(book.id);
    try {
      await saveToShelf({ catalog_book_id: book.id, shelf_status: 'want_to_read' });
      toast.success(t('shelf.savedToast'));
    } catch (err) {
      toast.error(formatApiError(err, t));
    } finally {
      setSavingId(null);
    }
  }

  async function handleReadNow(book) {
    const existing = shelfByCatalogId.get(String(book.id));
    if (existing) {
      navigate(`/read/${existing.id}`);
      return;
    }
    setSavingId(book.id);
    try {
      const saved = await saveToShelf({
        catalog_book_id: book.id,
        shelf_status: 'currently_reading',
      });
      if (saved) navigate(`/read/${saved.id}`);
    } catch (err) {
      toast.error(formatApiError(err, t));
    } finally {
      setSavingId(null);
    }
  }

  function resetFilters() {
    setQueryInput('');
    setDebouncedQuery('');
    setAuthorFilter('');
    setDebouncedAuthor('');
    setSubject('');
    setLanguage('');
    setSource('all');
    setAccess('all');
    setPage(1);
  }

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">{t('discover.title')}</h1>
          <p className="page-subtitle">{t('discover.subtitle')}</p>
        </div>
      </div>

      <section className="card" style={{ marginBottom: 20 }}>
        <div className="discover-search-row">
          <div className="search-input-wrap" style={{ flex: 2, minWidth: 220 }}>
            <SearchIcon size={16} />
            <input
              type="search"
              className="input"
              style={{ paddingInlineStart: 36 }}
              placeholder={t('discover.searchPlaceholder')}
              value={queryInput}
              onChange={(e) => setQueryInput(e.target.value)}
              aria-label={t('discover.searchPlaceholder')}
            />
          </div>

          <input
            type="search"
            className="input"
            style={{ flex: 1, minWidth: 160 }}
            placeholder={t('discover.authorPlaceholder')}
            value={authorFilter}
            onChange={(e) => setAuthorFilter(e.target.value)}
            aria-label={t('discover.authorPlaceholder')}
          />

          <select
            className="select"
            style={{ width: 'auto', minWidth: 135 }}
            value={language}
            onChange={(e) => {
              setLanguage(e.target.value);
              setPage(1);
            }}
            aria-label={t('discover.allLanguages')}
          >
            <option value="">{t('discover.allLanguages')}</option>
            {languages.map((l) => (
              <option key={l.code} value={l.code}>
                {l.label}
              </option>
            ))}
          </select>

          <select
            className="select"
            style={{ width: 'auto', minWidth: 150 }}
            value={source}
            onChange={(e) => {
              setSource(e.target.value);
              setPage(1);
            }}
            aria-label={t('discover.allSources')}
          >
            <option value="all">{t('discover.allSources')}</option>
            <option value="gutenberg">{t('discover.sourceGutenberg')}</option>
            <option value="open_library">{t('discover.sourceOpenLibrary')}</option>
          </select>

          <select
            className="select"
            style={{ width: 'auto', minWidth: 165 }}
            value={access}
            onChange={(e) => {
              setAccess(e.target.value);
              setPage(1);
            }}
            aria-label={t('discover.allAccess')}
          >
            <option value="all">{t('discover.allAccess')}</option>
            <option value="readable">{t('discover.readableOnly')}</option>
            <option value="external_preview">{t('discover.externalOnly')}</option>
          </select>
        </div>

        {categories.length > 0 && (
          <div className="filter-tabs" style={{ marginTop: 14 }}>
            <button
              type="button"
              className={`tab-btn ${subject === '' ? 'active' : ''}`}
              onClick={() => {
                setSubject('');
                setPage(1);
              }}
            >
              {t('lib.filterAll')}
            </button>
            {categories.slice(0, 10).map((cat) => (
              <button
                key={cat.name}
                type="button"
                className={`tab-btn ${subject === cat.name ? 'active' : ''}`}
                onClick={() => {
                  setSubject((prev) => (prev === cat.name ? '' : cat.name));
                  setPage(1);
                }}
              >
                {cat.name}
              </button>
            ))}
          </div>
        )}
      </section>

      {warnings.length > 0 && (
        <div className="alert alert-info">{t('discover.partialWarning')}</div>
      )}

      {error && (
        <div className="alert alert-danger" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span>{error}</span>
          <button type="button" className="btn btn-outline btn-sm" onClick={loadBooks}>
            {t('common.retry')}
          </button>
        </div>
      )}

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
        <h2 className="section-title" style={{ margin: 0 }}>
          {hasFilters ? t('discover.resultsTitle') : t('discover.featuredTitle')}
        </h2>
        {hasFilters && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={resetFilters}>
            {t('discover.clearFilters')}
          </button>
        )}
      </div>

      {loading ? (
        <div className="books-grid">
          {Array.from({ length: 8 }).map((_, idx) => (
            <div key={idx} className="book-card skeleton-card" aria-hidden="true">
              <div className="skeleton skeleton-cover" />
              <div className="skeleton skeleton-line" style={{ width: '82%' }} />
              <div className="skeleton skeleton-line" style={{ width: '55%' }} />
              <div className="skeleton skeleton-line" style={{ width: '68%', height: 22 }} />
            </div>
          ))}
        </div>
      ) : books.length === 0 ? (
        <div className="card empty-state">
          <h3>{t('discover.noResults')}</h3>
          <p>{t('discover.noResultsHint')}</p>
          {hasFilters && (
            <button type="button" className="btn btn-outline" onClick={resetFilters}>
              {t('discover.clearFilters')}
            </button>
          )}
        </div>
      ) : (
        <>
          <div className="books-grid">
            {books.map((book) => {
              const authorsText =
                Array.isArray(book.authors) && book.authors.length > 0
                  ? book.authors.map((a) => a.name).join(', ')
                  : t('discover.unknownAuthor');
              const canReadInApp = Boolean(book.eligible_for_reader);
              const savedItem = shelfByCatalogId.get(String(book.id));

              return (
                <article key={book.id} className="book-card">
                  <Link to={`/discover/${book.id}`}>
                    <BookCover title={book.title} author={authorsText} coverUrl={book.cover_url} />
                  </Link>

                  <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <AccessBadge access={book.reading_access} />
                      <span style={{ fontSize: '0.73rem', color: 'var(--ink-soft)', textTransform: 'uppercase' }}>
                        {book.language || 'en'}
                      </span>
                    </div>

                    <Link to={`/discover/${book.id}`} className="catalog-card-title">
                      {book.title}
                    </Link>

                    <div style={{ fontSize: '0.84rem', color: 'var(--ink-soft)' }}>
                      {authorsText}
                    </div>

                    <div style={{ fontSize: '0.75rem', color: 'var(--ink-soft)', marginTop: 'auto' }}>
                      <SourceLabel source={book.source} />
                      {book.published_year ? ` · ${book.published_year}` : ''}
                      {book.download_count > 0 ? ` · ${formatNumber(book.download_count)} ↓` : ''}
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: 6, paddingTop: 10, borderTop: '1px solid var(--line)' }}>
                    {savedItem ? (
                      <span className="badge badge-muted" style={{ justifyContent: 'center', paddingInline: 10 }}>
                        <CheckIcon size={12} /> {t('discover.savedBadge')}
                      </span>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        disabled={savingId === book.id}
                        onClick={() => handleQuickSave(book)}
                        title={t('shelf.addToShelf')}
                      >
                        <PlusIcon size={14} />
                        <span>{t('discover.saveToShelf')}</span>
                      </button>
                    )}

                    {canReadInApp ? (
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        style={{ flex: 1 }}
                        disabled={savingId === book.id}
                        onClick={() => handleReadNow(book)}
                      >
                        <BookOpenIcon size={14} />
                        <span>{t('discover.readInApp')}</span>
                      </button>
                    ) : book.reading_url ? (
                      <a
                        href={book.reading_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn btn-outline btn-sm"
                        style={{ flex: 1 }}
                      >
                        <ExternalLinkIcon size={14} />
                        <span>{t('discover.viewDetails')}</span>
                      </a>
                    ) : (
                      <Link to={`/discover/${book.id}`} className="btn btn-outline btn-sm" style={{ flex: 1 }}>
                        {t('discover.viewDetails')}
                      </Link>
                    )}
                  </div>
                </article>
              );
            })}
          </div>

          {hasFilters && (
            <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 12, marginTop: 26 }}>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                <ChevronLeftIcon size={15} />
                <span>{t('discover.prevPage')}</span>
              </button>
              <span style={{ fontSize: '0.88rem', color: 'var(--ink-soft)' }} className="tabular">
                {t('discover.pageLabel', { page })}
              </span>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                disabled={books.length < 16}
                onClick={() => setPage((p) => p + 1)}
              >
                <span>{t('discover.nextPage')}</span>
                <ChevronRightIcon size={15} />
              </button>
            </div>
          )}
        </>
      )}
    </>
  );
}
