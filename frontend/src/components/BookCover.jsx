import { useEffect, useState } from 'react';
import { getBookPalette } from '../utils/books.js';

export function BookCover({ title, author, coverUrl = null, small = false }) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [coverUrl]);

  const pal = getBookPalette(title, author);
  const showImage = Boolean(coverUrl) && !imgFailed;

  if (small) {
    if (showImage) {
      return (
        <div className="book-cover-sm book-cover-img-wrap">
          <img
            src={coverUrl}
            alt={title || 'Book cover'}
            loading="lazy"
            onError={() => setImgFailed(true)}
            className="book-cover-img"
          />
        </div>
      );
    }
    return (
      <div className="book-cover-sm" style={{ background: pal.bg, color: pal.text }}>
        {(title || '?')[0].toUpperCase()}
      </div>
    );
  }

  if (showImage) {
    return (
      <div className="book-cover book-cover-img-wrap" style={{ background: pal.bg }}>
        <img
          src={coverUrl}
          alt={title || 'Book cover'}
          loading="lazy"
          onError={() => setImgFailed(true)}
          className="book-cover-img"
        />
      </div>
    );
  }

  return (
    <div className="book-cover" style={{ background: pal.bg, color: pal.text }}>
      <div style={{ height: 4, width: 32, borderRadius: 2, background: pal.accent }} />
      <div>
        <div className="book-cover-title">{title}</div>
        {author && <div className="book-cover-author">{author}</div>}
      </div>
    </div>
  );
}
