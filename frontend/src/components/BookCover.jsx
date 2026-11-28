import { getBookPalette } from '../utils/books.js';

export function BookCover({ title, author, small = false }) {
  const pal = getBookPalette(title, author);
  if (small) {
    return (
      <div className="book-cover-sm" style={{ background: pal.bg, color: pal.text }}>
        {(title || '?')[0].toUpperCase()}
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

