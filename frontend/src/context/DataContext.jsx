import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { bookApi, libraryApi, progressApi } from '../api/client.js';
import { useAuth } from './AuthContext.jsx';
import { enrichBooks } from '../utils/books.js';

const DataContext = createContext(null);

export function DataProvider({ children }) {
  const { isAuthed } = useAuth();
  const [books, setBooks] = useState([]);
  const [progress, setProgress] = useState([]);
  const [shelfItems, setShelfItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const reload = useCallback(async () => {
    if (!isAuthed) return;
    setLoading(true);
    setError(null);
    try {
      const [booksRes, progressRes, shelfRes] = await Promise.all([
        bookApi.list(),
        progressApi.list(),
        libraryApi.list().catch(() => []),
      ]);
      setBooks(booksRes);
      setProgress(progressRes);
      setShelfItems(shelfRes);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [isAuthed]);

  useEffect(() => {
    if (isAuthed) {
      reload();
    } else {
      setBooks([]);
      setProgress([]);
      setShelfItems([]);
      setError(null);
    }
  }, [isAuthed, reload]);

  const enrichedBooks = useMemo(() => enrichBooks(books, progress), [books, progress]);

  const addBook = useCallback(async (fields) => {
    const created = await bookApi.create(fields);
    if (created) {
      setBooks((prev) => [created, ...prev]);
    }
    return created;
  }, []);

  const editBook = useCallback(async (id, fields) => {
    const updated = await bookApi.update(id, fields);
    if (updated) {
      setBooks((prev) => prev.map((b) => (String(b.id) === String(id) ? updated : b)));
      setProgress((prev) =>
        prev.map((p) => (String(p.book_id) === String(id) ? { ...p, title: updated.title } : p))
      );
    }
    return updated;
  }, []);

  const deleteBook = useCallback(async (id) => {
    await bookApi.remove(id);
    setBooks((prev) => prev.filter((b) => String(b.id) !== String(id)));
    setProgress((prev) => prev.filter((p) => String(p.book_id) !== String(id)));
  }, []);

  const logProgress = useCallback(
    async ({ book_id, pages_read }) => {
      const created = await progressApi.create({ book_id, pages_read });
      if (created) {
        const book = books.find((b) => String(b.id) === String(created.book_id));
        const enrichedEntry = {
          ...created,
          title: created.title || book?.title || '',
        };
        setProgress((prev) => [enrichedEntry, ...prev]);
      }
      return created;
    },
    [books]
  );

  const saveToShelf = useCallback(async (payload) => {
    const item = await libraryApi.save(payload);
    if (item) {
      setShelfItems((prev) => {
        const idx = prev.findIndex((s) => String(s.id) === String(item.id));
        if (idx >= 0) {
          const next = [...prev];
          next[idx] = item;
          return next;
        }
        return [item, ...prev];
      });
    }
    return item;
  }, []);

  const updateShelfItem = useCallback(async (id, payload) => {
    const item = await libraryApi.update(id, payload);
    if (item) {
      setShelfItems((prev) => prev.map((s) => (String(s.id) === String(id) ? item : s)));
    }
    return item;
  }, []);

  const removeFromShelf = useCallback(async (id) => {
    await libraryApi.remove(id);
    setShelfItems((prev) => prev.filter((s) => String(s.id) !== String(id)));
  }, []);

  const value = useMemo(
    () => ({
      books: enrichedBooks,
      rawBooks: books,
      progress,
      shelfItems,
      loading,
      error,
      reload,
      addBook,
      editBook,
      deleteBook,
      logProgress,
      saveToShelf,
      updateShelfItem,
      removeFromShelf,
    }),
    [
      enrichedBooks,
      books,
      progress,
      shelfItems,
      loading,
      error,
      reload,
      addBook,
      editBook,
      deleteBook,
      logProgress,
      saveToShelf,
      updateShelfItem,
      removeFromShelf,
    ]
  );

  return <DataContext.Provider value={value}>{children}</DataContext.Provider>;
}

export const useData = () => useContext(DataContext);
