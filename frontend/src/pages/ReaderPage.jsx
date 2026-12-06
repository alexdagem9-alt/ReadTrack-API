import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { bookmarksApi, catalogApi, libraryApi, sessionsApi } from '../api/client.js';
import { useData } from '../context/DataContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { useI18n } from '../i18n/I18nContext.jsx';
import { formatApiError } from '../utils/books.js';
import { AccessBadge } from '../components/AccessBadge.jsx';
import EpubReaderView from '../components/reader/EpubReaderView.jsx';
import PdfReaderView from '../components/reader/PdfReaderView.jsx';
import {
  BookmarkIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ExternalLinkIcon,
  ListIcon,
  MaximizeIcon,
  MinimizeIcon,
  TrashIcon,
} from '../components/Icons.jsx';

const READER_THEMES = ['light', 'sepia', 'dark'];
const READER_WIDTHS = {
  narrow: '640px',
  medium: '820px',
  wide: '1040px',
};

function makeSessionKey() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `sess-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export default function ReaderPage() {
  const { libraryId } = useParams();
  const navigate = useNavigate();
  const { reload } = useData();
  const toast = useToast();
  const { t, formatDate } = useI18n();

  const shellRef = useRef(null);
  const controlsRef = useRef(null);
  const sessionKeyRef = useRef(makeSessionKey());
  const activeSecondsRef = useRef(0);
  const dirtyRef = useRef(false);
  const startPosRef = useRef(null);
  const latestProgressRef = useRef(null);
  const visitedLocsRef = useRef(new Set());

  const [item, setItem] = useState(null);
  const [format, setFormat] = useState('epub');
  const [arrayBuffer, setArrayBuffer] = useState(null);
  const [loading, setLoading] = useState(true);
  const [bookReady, setBookReady] = useState(false);
  const [error, setError] = useState('');

  const [toc, setToc] = useState([]);
  const [bookmarks, setBookmarks] = useState([]);
  const [sidePanel, setSidePanel] = useState(null); // null | 'toc' | 'bookmarks'
  const [bookmarkNote, setBookmarkNote] = useState('');

  const [readerTheme, setReaderTheme] = useState(() => localStorage.getItem('readtrack.readerTheme') || 'light');
  const [fontSize, setFontSize] = useState(() => Number(localStorage.getItem('readtrack.readerFontSize')) || 18);
  const [zoom, setZoom] = useState(1.15);
  const [widthMode, setWidthMode] = useState(() => localStorage.getItem('readtrack.readerWidth') || 'medium');
  const [isFullscreen, setIsFullscreen] = useState(false);

  const [locationInfo, setLocationInfo] = useState({
    position: '',
    chapter: '',
    currentPage: 0,
    totalPages: 0,
    percent: 0,
  });
  const [saveState, setSaveState] = useState('idle'); // idle | saving | saved

  useEffect(() => {
    localStorage.setItem('readtrack.readerTheme', readerTheme);
  }, [readerTheme]);

  useEffect(() => {
    localStorage.setItem('readtrack.readerFontSize', String(fontSize));
  }, [fontSize]);

  useEffect(() => {
    localStorage.setItem('readtrack.readerWidth', widthMode);
  }, [widthMode]);

  // Load bookshelf entry + bookmarks, then fetch binary content if eligible
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setBookReady(false);
    setArrayBuffer(null);

    (async () => {
      try {
        const res = await libraryApi.get(libraryId);
        if (!active) return;
        const shelfItem = res?.item;
        if (!shelfItem) {
          setError(t('detail.bookNotFound'));
          setLoading(false);
          return;
        }

        setItem(shelfItem);
        setBookmarks(Array.isArray(res?.bookmarks) ? res.bookmarks : []);
        startPosRef.current = shelfItem.current_position || null;
        setLocationInfo({
          position: shelfItem.current_position || '',
          chapter: shelfItem.current_chapter || '',
          currentPage: shelfItem.current_page || 0,
          totalPages: shelfItem.total_pages || 0,
          percent: Number(shelfItem.completion_percent || 0),
        });

        const book = shelfItem.book;
        if (!book?.eligible_for_reader) {
          setLoading(false);
          return;
        }

        const chosenFormat =
          shelfItem.preferred_format === 'pdf' && book.pdf_url
            ? 'pdf'
            : book.epub_url
            ? 'epub'
            : 'pdf';
        setFormat(chosenFormat);

        const buffer = await catalogApi.fetchContentBuffer(book.id, chosenFormat);
        if (!active) return;
        setArrayBuffer(buffer);
      } catch (err) {
        if (!active) return;
        setError(formatApiError(err, t));
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [libraryId, t]);

  async function switchFormat(nextFormat) {
    if (!item?.book || nextFormat === format) return;
    setLoading(true);
    setBookReady(false);
    setArrayBuffer(null);
    setError('');
    try {
      const buffer = await catalogApi.fetchContentBuffer(item.book.id, nextFormat);
      setFormat(nextFormat);
      setArrayBuffer(buffer);
    } catch (err) {
      setError(formatApiError(err, t));
    } finally {
      setLoading(false);
    }
  }

  // Active visible reading timer (seconds)
  useEffect(() => {
    const id = setInterval(() => {
      if (document.visibilityState === 'visible' && bookReady) {
        activeSecondsRef.current += 1;
        dirtyRef.current = true;
      }
    }, 1000);
    return () => clearInterval(id);
  }, [bookReady]);

  const buildSyncPayload = useCallback(() => {
    const loc = latestProgressRef.current;
    if (!item || !loc) return null;
    return {
      user_library_id: item.id,
      session_key: sessionKeyRef.current,
      format,
      start_position: startPosRef.current,
      end_position: loc.position || null,
      current_chapter: loc.chapter || null,
      current_page: loc.currentPage || 0,
      total_pages: loc.totalPages || 0,
      pages_read: Math.max(0, visitedLocsRef.current.size - 1),
      progress_percent: loc.percent || 0,
      duration_seconds: activeSecondsRef.current,
    };
  }, [item, format]);

  const flushProgress = useCallback(
    async ({ keepalive = false } = {}) => {
      if (!dirtyRef.current) return;
      const payload = buildSyncPayload();
      if (!payload) return;

      dirtyRef.current = false;
      if (keepalive) {
        sessionsApi.syncKeepalive(payload);
        return;
      }

      setSaveState('saving');
      try {
        await sessionsApi.sync(payload);
        setSaveState('saved');
      } catch {
        dirtyRef.current = true;
        setSaveState('idle');
      }
    },
    [buildSyncPayload]
  );

  // Debounced autosave every 15s + flush on hide/unload/unmount
  useEffect(() => {
    const timer = setInterval(() => {
      if (dirtyRef.current) {
        flushProgress({ keepalive: false });
      }
    }, 15000);

    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        flushProgress({ keepalive: true });
      }
    };
    const onPageHide = () => flushProgress({ keepalive: true });

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);

    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
      flushProgress({ keepalive: true });
      reload().catch(() => {});
    };
  }, [flushProgress, reload]);

  // Keyboard arrow navigation
  useEffect(() => {
    const onKey = (e) => {
      if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
      if (e.key === 'ArrowRight') controlsRef.current?.next?.();
      if (e.key === 'ArrowLeft') controlsRef.current?.prev?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  const handleLocationChange = useCallback((loc) => {
    setLocationInfo(loc);
    latestProgressRef.current = loc;
    if (!startPosRef.current && loc.position) {
      startPosRef.current = loc.position;
    }
    if (loc.position) {
      visitedLocsRef.current.add(loc.position);
    }
    dirtyRef.current = true;
  }, []);

  async function handleAddBookmark(e) {
    e.preventDefault();
    if (!item || !locationInfo.position) return;
    try {
      const res = await bookmarksApi.create({
        user_library_id: item.id,
        format,
        position: locationInfo.position,
        page_number: locationInfo.currentPage || null,
        chapter_title: locationInfo.chapter || null,
        label: bookmarkNote.trim() || locationInfo.chapter || `Page ${locationInfo.currentPage || 1}`,
      });
      if (res?.bookmark) {
        setBookmarks((prev) => [res.bookmark, ...prev]);
        setBookmarkNote('');
        toast.success(t('reader.bookmarkAdded'));
      }
    } catch (err) {
      toast.error(formatApiError(err, t));
    }
  }

  async function handleDeleteBookmark(id) {
    try {
      await bookmarksApi.remove(id);
      setBookmarks((prev) => prev.filter((b) => b.id !== id));
      toast.success(t('reader.bookmarkRemoved'));
    } catch (err) {
      toast.error(formatApiError(err, t));
    }
  }

  function toggleFullscreen() {
    if (!document.fullscreenElement) {
      shellRef.current?.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  }

  if (item && !item.book?.eligible_for_reader) {
    return (
      <div className="main-content">
        <div className="card empty-state" style={{ maxWidth: 620, margin: '40px auto' }}>
          <AccessBadge access={item.book?.reading_access} />
          <h2 style={{ marginTop: 14 }}>{item.book?.title}</h2>
          <p>{t('reader.notEligible')}</p>
          <div style={{ display: 'flex', justifyContent: 'center', gap: 10, flexWrap: 'wrap' }}>
            <Link to="/books" className="btn btn-outline">
              {t('reader.backToShelf')}
            </Link>
            {item.book?.reading_url && (
              <a
                href={item.book.reading_url}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-primary"
              >
                <ExternalLinkIcon size={15} />
                <span>{t('shelf.openExternalProvider')}</span>
              </a>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div ref={shellRef} className={`reader-shell reader-theme-${readerTheme}`}>
      <header className="reader-toolbar">
        <div className="reader-toolbar-group">
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={async () => {
              await flushProgress({ keepalive: false });
              navigate('/books');
            }}
          >
            <ChevronLeftIcon size={15} />
            <span className="hide-mobile">{t('reader.backToShelf')}</span>
          </button>

          <div style={{ minWidth: 0 }}>
            <div className="reader-book-title">{item?.book?.title || t('common.loading')}</div>
            <div className="reader-status-sub">
              {locationInfo.chapter ? `${locationInfo.chapter} · ` : ''}
              <span className="tabular">{Math.round(locationInfo.percent || 0)}%</span>
              {saveState === 'saving'
                ? ` · ${t('reader.saving')}`
                : saveState === 'saved'
                ? ` · ${t('reader.saved')}`
                : ''}
            </div>
          </div>
        </div>

        <div className="reader-toolbar-group">
          {item?.book?.epub_url && item?.book?.pdf_url && (
            <div className="reader-seg">
              <button
                type="button"
                className={`tab-btn ${format === 'epub' ? 'active' : ''}`}
                onClick={() => switchFormat('epub')}
              >
                EPUB
              </button>
              <button
                type="button"
                className={`tab-btn ${format === 'pdf' ? 'active' : ''}`}
                onClick={() => switchFormat('pdf')}
              >
                PDF
              </button>
            </div>
          )}

          <button
            type="button"
            className={`btn btn-sm ${sidePanel === 'toc' ? 'btn-primary' : 'btn-outline'}`}
            onClick={() => setSidePanel((p) => (p === 'toc' ? null : 'toc'))}
          >
            <ListIcon size={15} />
            <span className="hide-mobile">{t('reader.toc')}</span>
          </button>

          <button
            type="button"
            className={`btn btn-sm ${sidePanel === 'bookmarks' ? 'btn-primary' : 'btn-outline'}`}
            onClick={() => setSidePanel((p) => (p === 'bookmarks' ? null : 'bookmarks'))}
          >
            <BookmarkIcon size={15} />
            <span className="hide-mobile">{t('reader.bookmarks')} ({bookmarks.length})</span>
          </button>

          <div className="reader-seg hide-mobile" role="group" aria-label="Reader theme">
            {READER_THEMES.map((th) => (
              <button
                key={th}
                type="button"
                className={`tab-btn ${readerTheme === th ? 'active' : ''}`}
                onClick={() => setReaderTheme(th)}
              >
                {t(`reader.theme${th[0].toUpperCase()}${th.slice(1)}`)}
              </button>
            ))}
          </div>

          {format === 'epub' ? (
            <div className="reader-seg">
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setFontSize((s) => Math.max(13, s - 2))}
                aria-label="Decrease font size"
              >
                A-
              </button>
              <span className="tabular" style={{ fontSize: '0.8rem', paddingInline: 4 }}>{fontSize}</span>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setFontSize((s) => Math.min(28, s + 2))}
                aria-label="Increase font size"
              >
                A+
              </button>
            </div>
          ) : (
            <div className="reader-seg">
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setZoom((z) => Math.max(0.7, Number((z - 0.15).toFixed(2))))}
                aria-label="Zoom out"
              >
                -
              </button>
              <span className="tabular" style={{ fontSize: '0.8rem', paddingInline: 4 }}>{Math.round(zoom * 100)}%</span>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setZoom((z) => Math.min(2.2, Number((z + 0.15).toFixed(2))))}
                aria-label="Zoom in"
              >
                +
              </button>
            </div>
          )}

          <select
            className="select hide-mobile"
            style={{ width: 'auto', padding: '5px 8px', fontSize: '0.8rem' }}
            value={widthMode}
            onChange={(e) => setWidthMode(e.target.value)}
            aria-label="Reading width"
          >
            <option value="narrow">{t('reader.widthNarrow')}</option>
            <option value="medium">{t('reader.widthMedium')}</option>
            <option value="wide">{t('reader.widthWide')}</option>
          </select>

          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={toggleFullscreen}
            aria-label={isFullscreen ? t('reader.exitFullscreen') : t('reader.fullscreen')}
          >
            {isFullscreen ? <MinimizeIcon size={15} /> : <MaximizeIcon size={15} />}
          </button>
        </div>
      </header>

      <div className="reader-progress-bar">
        <div className="reader-progress-fill" style={{ width: `${Math.min(100, locationInfo.percent || 0)}%` }} />
      </div>

      <div className="reader-body">
        {sidePanel && (
          <aside className="reader-drawer">
            <div className="reader-drawer-head">
              <strong>{sidePanel === 'toc' ? t('reader.toc') : t('reader.bookmarks')}</strong>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSidePanel(null)}>
                ✕
              </button>
            </div>

            {sidePanel === 'toc' ? (
              <div className="reader-drawer-list">
                {toc.length === 0 ? (
                  <p style={{ color: 'var(--ink-soft)', fontSize: '0.88rem' }}>{t('reader.noToc')}</p>
                ) : (
                  toc.map((entry) => (
                    <button
                      key={entry.id}
                      type="button"
                      className="reader-toc-item"
                      style={{ paddingInlineStart: `${10 + entry.depth * 14}px` }}
                      onClick={() => {
                        if (entry.href) {
                          controlsRef.current?.goTo?.(entry.href);
                        }
                        if (window.innerWidth < 820) setSidePanel(null);
                      }}
                    >
                      {entry.label}
                    </button>
                  ))
                )}
              </div>
            ) : (
              <div className="reader-drawer-list">
                <form onSubmit={handleAddBookmark} style={{ display: 'flex', gap: 6, marginBottom: 12 }}>
                  <input
                    className="input"
                    style={{ padding: '6px 10px', fontSize: '0.84rem' }}
                    placeholder={t('reader.addBookmark')}
                    value={bookmarkNote}
                    onChange={(e) => setBookmarkNote(e.target.value)}
                  />
                  <button type="submit" className="btn btn-primary btn-sm" disabled={!locationInfo.position}>
                    +
                  </button>
                </form>

                {bookmarks.length === 0 ? (
                  <p style={{ color: 'var(--ink-soft)', fontSize: '0.88rem' }}>{t('reader.noBookmarks')}</p>
                ) : (
                  bookmarks.map((bm) => (
                    <div key={bm.id} className="reader-bm-item">
                      <button
                        type="button"
                        className="reader-toc-item"
                        style={{ flex: 1, textAlign: 'start' }}
                        onClick={() => {
                          controlsRef.current?.goTo?.(bm.position);
                          if (window.innerWidth < 820) setSidePanel(null);
                        }}
                      >
                        <div style={{ fontWeight: 600 }}>{bm.label || bm.chapter_title || 'Bookmark'}</div>
                        <div style={{ fontSize: '0.74rem', color: 'var(--ink-soft)' }}>
                          {formatDate(bm.created_at, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                        </div>
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        style={{ color: 'var(--danger)' }}
                        onClick={() => handleDeleteBookmark(bm.id)}
                        aria-label="Remove bookmark"
                      >
                        <TrashIcon size={14} />
                      </button>
                    </div>
                  ))
                )}
              </div>
            )}
          </aside>
        )}

        <div className="reader-viewport">
          {loading ? (
            <div style={{ display: 'grid', placeItems: 'center', height: '100%' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <span className="spinner" />
                <span>{t('reader.loadingBook')}</span>
              </div>
            </div>
          ) : error ? (
            <div className="card empty-state" style={{ maxWidth: 500, margin: '40px auto' }}>
              <h3>{t('reader.loadError')}</h3>
              <p>{error}</p>
              <Link to="/books" className="btn btn-outline">{t('reader.backToShelf')}</Link>
            </div>
          ) : (
            <div className="reader-frame" style={{ maxWidth: READER_WIDTHS[widthMode] || READER_WIDTHS.medium }}>
              {format === 'pdf' ? (
                <PdfReaderView
                  arrayBuffer={arrayBuffer}
                  initialPage={item?.current_page || 1}
                  theme={readerTheme}
                  zoom={zoom}
                  onLocationChange={handleLocationChange}
                  onTocLoaded={setToc}
                  onReady={() => setBookReady(true)}
                  controlsRef={controlsRef}
                />
              ) : (
                <EpubReaderView
                  arrayBuffer={arrayBuffer}
                  initialCfi={item?.current_position || undefined}
                  theme={readerTheme}
                  fontSize={fontSize}
                  onLocationChange={handleLocationChange}
                  onTocLoaded={setToc}
                  onReady={() => setBookReady(true)}
                  controlsRef={controlsRef}
                />
              )}
            </div>
          )}
        </div>
      </div>

      <footer className="reader-footer">
        <button
          type="button"
          className="btn btn-outline btn-sm"
          onClick={() => controlsRef.current?.prev?.()}
          disabled={!bookReady}
        >
          <ChevronLeftIcon size={15} />
          <span>{t('reader.prev')}</span>
        </button>

        <span className="tabular" style={{ fontSize: '0.84rem' }}>
          {locationInfo.totalPages > 0
            ? t('reader.pageOf', { current: locationInfo.currentPage || 1, total: locationInfo.totalPages })
            : `${Math.round(locationInfo.percent || 0)}%`}
        </span>

        <button
          type="button"
          className="btn btn-outline btn-sm"
          onClick={() => controlsRef.current?.next?.()}
          disabled={!bookReady}
        >
          <span>{t('reader.next')}</span>
          <ChevronRightIcon size={15} />
        </button>
      </footer>
    </div>
  );
}
