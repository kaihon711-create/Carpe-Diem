import type { Table } from 'dexie';
import type { Book, BookQuote, Category } from '../db';

/** Fill in every v3 field on a book of any older shape, without dropping anything. */
export function normalizeBook(raw: Record<string, unknown>): Book {
  const b = raw as Partial<Book>;
  const rawQuotes: unknown[] = Array.isArray(raw.quotes) ? raw.quotes : [];
  const quotes: BookQuote[] = rawQuotes
    .map((q): BookQuote | null => {
      if (typeof q === 'string') return q.trim() ? { text: q } : null;
      if (q && typeof q === 'object' && typeof (q as BookQuote).text === 'string') return q as BookQuote;
      return null;
    })
    .filter((q): q is BookQuote => q !== null);
  return {
    ...(raw as object),
    title: b.title ?? '',
    author: b.author ?? '',
    genre: b.genre ?? '',
    totalPages: b.totalPages ?? 0,
    currentPage: b.currentPage ?? 0,
    status: b.status ?? 'want',
    rating: b.rating ?? 0,
    notes: b.notes ?? '',
    quotes,
    createdAt: b.createdAt ?? Date.now(),
    updatedAt: b.updatedAt ?? b.createdAt ?? Date.now(),
    categoryIds: Array.isArray(b.categoryIds) ? b.categoryIds : [],
    themes: Array.isArray(b.themes) ? b.themes : [],
    subjects: Array.isArray(b.subjects) ? b.subjects : [],
    reflection: {
      keyIdeas: '',
      disagreed: '',
      changedThinking: '',
      apply: '',
      ...(b.reflection ?? {}),
    },
    wouldReread: b.wouldReread ?? null,
    recommendTo: b.recommendTo ?? '',
  } as Book;
}

/**
 * Bring every book up to the v3 shape. Each old single "genre" becomes a category
 * (created once, matched by name) that the book is assigned to. Safe to run repeatedly:
 * used by the IndexedDB upgrade and again after importing an older backup.
 */
export async function migrateLibrary(books: Table<Book, number>, categories: Table<Category, number>) {
  const cats = await categories.toArray();
  const byName = new Map(cats.map((c) => [c.name.trim().toLowerCase(), c.id!]));
  const all = await books.toArray();
  for (const raw of all) {
    const book = normalizeBook(raw as unknown as Record<string, unknown>);
    const genre = book.genre.trim();
    if (genre) {
      let id = byName.get(genre.toLowerCase());
      if (id === undefined) {
        id = (await categories.add({ name: genre, createdAt: Date.now() })) as number;
        byName.set(genre.toLowerCase(), id);
      }
      if (!book.categoryIds.includes(id) && !(raw as Partial<Book>).categoryIds) book.categoryIds = [...book.categoryIds, id];
    }
    await books.put(book);
  }
}
