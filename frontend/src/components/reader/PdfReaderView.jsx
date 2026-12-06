import { useEffect, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export default function PdfReaderView({
  arrayBuffer,
  initialPage = 1,
  theme = 'light',
  zoom = 1.15,
  onLocationChange,
  onTocLoaded,
  onReady,
  controlsRef,
}) {
  const canvasRef = useRef(null);
  const pdfDocRef = useRef(null);
  const renderTaskRef = useRef(null);
  const [numPages, setNumPages] = useState(0);
  const [currentPage, setCurrentPage] = useState(() => Math.max(1, initialPage || 1));

  const onLocRef = useRef(onLocationChange);
  const onTocRef = useRef(onTocLoaded);
  const onReadyRef = useRef(onReady);
  onLocRef.current = onLocationChange;
  onTocRef.current = onTocLoaded;
  onReadyRef.current = onReady;

  useEffect(() => {
    if (!arrayBuffer) return undefined;
    let cancelled = false;

    const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer.slice(0)) });
    loadingTask.promise
      .then(async (pdf) => {
        if (cancelled) {
          pdf.destroy();
          return;
        }
        pdfDocRef.current = pdf;
        setNumPages(pdf.numPages);
        const startPage = Math.min(pdf.numPages, Math.max(1, Number(initialPage) || 1));
        setCurrentPage(startPage);

        // Extract PDF outline if present
        const outline = await pdf.getOutline().catch(() => null);
        if (!cancelled && Array.isArray(outline)) {
          const toc = [];
          for (const item of outline.slice(0, 80)) {
            let pageNum = null;
            try {
              if (Array.isArray(item.dest)) {
                const idx = await pdf.getPageIndex(item.dest[0]);
                pageNum = idx + 1;
              } else if (typeof item.dest === 'string') {
                const dest = await pdf.getDestination(item.dest);
                if (Array.isArray(dest)) {
                  const idx = await pdf.getPageIndex(dest[0]);
                  pageNum = idx + 1;
                }
              }
            } catch {
              pageNum = null;
            }
            if (item.title) {
              toc.push({
                id: `${toc.length}-${item.title}`,
                label: item.title,
                href: pageNum ? String(pageNum) : null,
                depth: 0,
              });
            }
          }
          onTocRef.current?.(toc);
        } else {
          onTocRef.current?.([]);
        }

        onReadyRef.current?.();
      })
      .catch(() => {
        if (!cancelled) onReadyRef.current?.();
      });

    return () => {
      cancelled = true;
      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel();
        } catch {
          // ignore
        }
      }
      if (pdfDocRef.current) {
        pdfDocRef.current.destroy();
        pdfDocRef.current = null;
      }
    };
  }, [arrayBuffer, initialPage]);

  useEffect(() => {
    if (controlsRef) {
      controlsRef.current = {
        next: () => setCurrentPage((p) => (numPages ? Math.min(numPages, p + 1) : p)),
        prev: () => setCurrentPage((p) => Math.max(1, p - 1)),
        goTo: (target) => {
          const parsed = Number.parseInt(target, 10);
          if (Number.isInteger(parsed) && numPages > 0) {
            setCurrentPage(Math.min(numPages, Math.max(1, parsed)));
          }
        },
      };
    }
  }, [controlsRef, numPages]);

  useEffect(() => {
    const pdf = pdfDocRef.current;
    const canvas = canvasRef.current;
    if (!pdf || !canvas || !numPages) return undefined;

    let cancelled = false;
    const pageNum = Math.min(numPages, Math.max(1, currentPage));

    (async () => {
      try {
        if (renderTaskRef.current) {
          renderTaskRef.current.cancel();
        }
        const page = await pdf.getPage(pageNum);
        if (cancelled) return;

        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const viewport = page.getViewport({ scale: zoom });
        canvas.width = Math.floor(viewport.width * dpr);
        canvas.height = Math.floor(viewport.height * dpr);
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;

        const ctx = canvas.getContext('2d');
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

        const task = page.render({ canvasContext: ctx, viewport });
        renderTaskRef.current = task;
        await task.promise;

        if (!cancelled) {
          const pct = Math.round((pageNum / numPages) * 1000) / 10;
          onLocRef.current?.({
            position: String(pageNum),
            chapter: `Page ${pageNum}`,
            currentPage: pageNum,
            totalPages: numPages,
            percent: Math.min(100, Math.max(0, pct)),
          });
        }
      } catch {
        // Cancelled render task on rapid page change
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [currentPage, numPages, zoom]);

  const filterClass =
    theme === 'dark' ? 'pdf-canvas-dark' : theme === 'sepia' ? 'pdf-canvas-sepia' : '';

  return (
    <div className="pdf-stage">
      <canvas ref={canvasRef} className={`pdf-canvas ${filterClass}`} />
    </div>
  );
}
