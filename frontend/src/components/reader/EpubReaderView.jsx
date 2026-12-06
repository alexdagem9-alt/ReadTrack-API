import { useEffect, useRef } from 'react';
import ePub from 'epubjs';

const THEME_STYLES = {
  light: {
    body: {
      background: '#ffffff',
      color: '#1a1d23',
      'line-height': '1.7',
      'font-family': 'Georgia, "Times New Roman", serif',
      padding: '16px 24px',
    },
    a: { color: '#1e40af' },
  },
  sepia: {
    body: {
      background: '#f5ecd9',
      color: '#3c2e1e',
      'line-height': '1.7',
      'font-family': 'Georgia, "Times New Roman", serif',
      padding: '16px 24px',
    },
    a: { color: '#8b4513' },
  },
  dark: {
    body: {
      background: '#16181d',
      color: '#e2e8f0',
      'line-height': '1.7',
      'font-family': 'Georgia, "Times New Roman", serif',
      padding: '16px 24px',
    },
    a: { color: '#93c5fd' },
  },
};

function flattenToc(items = [], depth = 0) {
  const out = [];
  for (const item of items) {
    out.push({
      id: item.id || item.href || `${depth}-${out.length}`,
      label: String(item.label || '').trim() || 'Section',
      href: item.href,
      depth,
    });
    if (Array.isArray(item.subitems) && item.subitems.length > 0) {
      out.push(...flattenToc(item.subitems, depth + 1));
    }
  }
  return out;
}

export default function EpubReaderView({
  arrayBuffer,
  initialCfi,
  theme = 'light',
  fontSize = 18,
  onLocationChange,
  onTocLoaded,
  onReady,
  controlsRef,
}) {
  const hostRef = useRef(null);
  const renditionRef = useRef(null);
  const bookRef = useRef(null);
  const locationsReadyRef = useRef(false);
  const tocRef = useRef([]);

  // Keep latest callbacks in refs so epubjs listeners stay fresh
  const onLocRef = useRef(onLocationChange);
  const onTocRef = useRef(onTocLoaded);
  const onReadyRef = useRef(onReady);
  onLocRef.current = onLocationChange;
  onTocRef.current = onTocLoaded;
  onReadyRef.current = onReady;

  useEffect(() => {
    if (!arrayBuffer || !hostRef.current) return undefined;

    let cancelled = false;
    locationsReadyRef.current = false;
    const container = hostRef.current;
    container.innerHTML = '';

    const book = ePub(arrayBuffer.slice(0), { openAs: 'binary' });
    bookRef.current = book;

    const rendition = book.renderTo(container, {
      width: '100%',
      height: '100%',
      flow: 'paginated',
      spread: 'none',
    });
    renditionRef.current = rendition;

    Object.entries(THEME_STYLES).forEach(([name, styles]) => {
      rendition.themes.register(name, styles);
    });
    rendition.themes.select(theme);
    rendition.themes.fontSize(`${fontSize}px`);

    if (controlsRef) {
      controlsRef.current = {
        next: () => rendition.next(),
        prev: () => rendition.prev(),
        goTo: (target) => rendition.display(target),
      };
    }

    const handleRelocated = (location) => {
      if (cancelled || !location?.start?.cfi) return;
      const cfi = location.start.cfi;
      let percent = 0;
      if (locationsReadyRef.current) {
        const p = book.locations.percentageFromCfi(cfi);
        if (Number.isFinite(p)) percent = Math.round(p * 1000) / 10;
      } else if (Number.isFinite(location.start.percentage)) {
        percent = Math.round(location.start.percentage * 1000) / 10;
      }

      const displayedPage = location.start.displayed?.page || 1;
      const displayedTotal = location.start.displayed?.total || 1;
      const href = location.start.href || '';
      const matchedChapter = tocRef.current.find(
        (tItem) => tItem.href && href && tItem.href.split('#')[0] === href.split('#')[0]
      );

      onLocRef.current?.({
        position: cfi,
        chapter: matchedChapter?.label || null,
        currentPage: displayedPage,
        totalPages: displayedTotal,
        percent: Math.min(100, Math.max(0, percent)),
      });
    };

    rendition.on('relocated', handleRelocated);

    book.ready
      .then(async () => {
        if (cancelled) return;
        const nav = await book.loaded.navigation.catch(() => null);
        const flat = nav?.toc ? flattenToc(nav.toc) : [];
        tocRef.current = flat;
        onTocRef.current?.(flat);

        await rendition.display(initialCfi || undefined);
        if (!cancelled) onReadyRef.current?.();

        // Build location index asynchronously so total reading percentage is accurate
        await book.locations.generate(1200).catch(() => null);
        if (!cancelled) {
          locationsReadyRef.current = true;
          const cur = rendition.currentLocation?.();
          if (cur) handleRelocated(cur);
        }
      })
      .catch(() => {
        if (!cancelled) onReadyRef.current?.();
      });

    return () => {
      cancelled = true;
      rendition.off('relocated', handleRelocated);
      try {
        book.destroy();
      } catch {
        // Ignore cleanup warnings
      }
      bookRef.current = null;
      renditionRef.current = null;
      if (controlsRef) controlsRef.current = null;
    };
  }, [arrayBuffer, initialCfi, controlsRef]);

  useEffect(() => {
    const rendition = renditionRef.current;
    if (!rendition) return;
    rendition.themes.select(theme);
  }, [theme]);

  useEffect(() => {
    const rendition = renditionRef.current;
    if (!rendition) return;
    rendition.themes.fontSize(`${fontSize}px`);
  }, [fontSize]);

  return <div ref={hostRef} className="epub-stage" />;
}
