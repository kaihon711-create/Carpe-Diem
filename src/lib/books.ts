import { db, type Book, type BookStatus, type Category } from '../db';
import { streak } from './dates';

/** Set a book's current page, log the pages read, and update status. */
export async function updateBookPage(book: Book, page: number, today: string) {
  const total = book.totalPages || Infinity;
  const newPage = Math.max(0, Math.min(Math.round(page), total));
  const delta = newPage - book.currentPage;
  const patch: Partial<Book> = { currentPage: newPage, updatedAt: Date.now() };
  if (book.status === 'want' && newPage > 0) {
    patch.status = 'reading';
    patch.startDate = book.startDate ?? today;
  }
  if (book.totalPages > 0 && newPage >= book.totalPages && book.status !== 'finished') {
    patch.status = 'finished';
    patch.finishDate = today;
    patch.startDate = book.startDate ?? patch.startDate ?? today;
  }
  await db.transaction('rw', db.books, db.readingLog, async () => {
    await db.books.update(book.id!, patch);
    if (delta > 0) await db.readingLog.add({ bookId: book.id!, date: today, pages: delta });
  });
}

export async function readingStats(today: string) {
  const year = today.slice(0, 4);
  const [books, logs] = await Promise.all([db.books.toArray(), db.readingLog.toArray()]);
  const finishedThisYear = books.filter((b) => b.status === 'finished' && b.finishDate?.startsWith(year));
  const pagesThisYear = logs.filter((l) => l.date.startsWith(year)).reduce((s, l) => s + l.pages, 0);
  const logDays = new Set(logs.map((l) => l.date));
  return {
    finishedThisYear: finishedThisYear.length,
    pagesThisYear,
    streak: streak(logDays, today),
    loggedToday: logDays.has(today),
  };
}

/** Shelf names. 'finished' is the "Read" shelf. */
export const BOOK_STATUS_LABEL: Record<BookStatus, string> = {
  reading: 'Currently Reading',
  want: 'Want to Read',
  finished: 'Read',
  abandoned: 'Abandoned',
};

export const REREAD_LABEL = { yes: 'Yes', maybe: 'Maybe', no: 'No' } as const;

export const blankBook = (): Book => ({
  title: '',
  author: '',
  genre: '',
  totalPages: 0,
  currentPage: 0,
  status: 'want',
  rating: 0,
  notes: '',
  quotes: [],
  createdAt: Date.now(),
  updatedAt: Date.now(),
  categoryIds: [],
  themes: [],
  subjects: [],
  reflection: { keyIdeas: '', disagreed: '', changedThinking: '', apply: '' },
  wouldReread: null,
  recommendTo: '',
});

export function normalizeTag(s: string) {
  return s.trim().toLowerCase().replace(/^#/, '').replace(/\s+/g, ' ');
}

/** Find a category by name (case-insensitive), creating it if needed. */
export async function ensureCategory(name: string): Promise<number> {
  const clean = name.trim();
  const all = await db.categories.toArray();
  const hit = all.find((c) => c.name.toLowerCase() === clean.toLowerCase());
  if (hit) return hit.id!;
  return db.categories.add({ name: clean, createdAt: Date.now() });
}

export async function deleteCategory(cat: Category) {
  await db.transaction('rw', db.books, db.categories, async () => {
    const books = await db.books.where('categoryIds').equals(cat.id!).toArray();
    for (const b of books) await db.books.update(b.id!, { categoryIds: b.categoryIds.filter((id) => id !== cat.id) });
    await db.categories.delete(cat.id!);
  });
}

export async function deleteBook(book: Book) {
  await db.transaction('rw', db.books, db.readingLog, db.journal, async () => {
    await db.readingLog.where('bookId').equals(book.id!).delete();
    await db.journal.where('bookId').equals(book.id!).delete();
    await db.books.delete(book.id!);
  });
}

/** Key ideas are stored one per line. */
export function splitIdeas(text: string): string[] {
  return text
    .split('\n')
    .map((l) => l.replace(/^\s*[-•*]\s*/, '').trim())
    .filter(Boolean);
}

/** "title|author" with punctuation and case removed, for matching recommendations to books. */
export function bookKey(title: string, author = '') {
  const norm = (s: string) =>
    s
      .toLowerCase()
      .replace(/\(.*?\)/g, '')
      .split(':')[0]
      .replace(/^the\s+/, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  const last = norm(author).split(' ').pop() ?? '';
  return `${norm(title)}|${last}`;
}
