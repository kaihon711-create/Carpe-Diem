import { db, getSetting, setSetting, type Book, type RecAction } from '../db';
import type { LibraryBook, LibraryPayload, Recommendation, RecsResponse } from '../../server/recsPlugin';
import { blankBook, bookKey, ensureCategory } from './books';
import { searchOpenLibrary } from './openLibrary';

export type { Recommendation, ReadingProfile } from '../../server/recsPlugin';

export interface CachedRec extends Recommendation {
  done?: RecAction;
}

export interface RecsCache {
  generatedAt: number;
  model: string;
  profile: RecsResponse['profile'];
  recommendations: CachedRec[];
  bookCount: number;
}

export const RECS_KEY = 'recsCache';

const SHELF = { finished: 'read', reading: 'reading', want: 'want', abandoned: 'abandoned' } as const;
const clip = (s: string, n = 600) => (s.length > n ? `${s.slice(0, n)}…` : s);
const opt = (s: string | undefined, n?: number) => (s && s.trim() ? clip(s.trim(), n) : undefined);

/** Everything Claude needs to know about your reading, trimmed to a sensible size. */
export async function buildLibraryPayload(): Promise<LibraryPayload> {
  const [books, cats, journal, feedback] = await Promise.all([
    db.books.toArray(),
    db.categories.toArray(),
    db.journal.toArray(),
    db.recFeedback.toArray(),
  ]);
  const catName = new Map(cats.map((c) => [c.id!, c.name]));
  const journalBy = new Map<number, string[]>();
  for (const j of journal.sort((a, b) => b.date.localeCompare(a.date))) {
    const list = journalBy.get(j.bookId) ?? [];
    if (list.length < 3) list.push(`${j.date}: ${clip(j.text, 400)}`);
    journalBy.set(j.bookId, list);
  }
  const toLib = (b: Book): LibraryBook => {
    const lb: LibraryBook = {
      title: b.title,
      author: b.author,
      shelf: SHELF[b.status],
      categories: b.categoryIds.map((id) => catName.get(id)).filter((n): n is string => Boolean(n)),
      themes: b.themes,
      subjects: b.subjects.slice(0, 5),
    };
    if (b.rating) lb.rating = b.rating;
    if (b.finishDate) lb.finished = b.finishDate;
    if (b.wouldReread) lb.wouldReread = b.wouldReread;
    lb.recommendTo = opt(b.recommendTo, 200);
    lb.keyIdeas = opt(b.reflection.keyIdeas);
    lb.disagreed = opt(b.reflection.disagreed, 400);
    lb.changedThinking = opt(b.reflection.changedThinking, 400);
    lb.apply = opt(b.reflection.apply, 400);
    lb.notes = opt(b.notes, 400);
    if (b.quotes.length) lb.quotes = b.quotes.slice(0, 3).map((q) => clip(q.text, 200));
    const j = journalBy.get(b.id!);
    if (j) lb.journal = j;
    return JSON.parse(JSON.stringify(lb)); // drops undefined fields
  };
  const label = (f: { title: string; author: string }) => `${f.title} — ${f.author}`;
  return {
    books: books.map(toLib),
    categories: cats.map((c) => c.name),
    notInterested: feedback.filter((f) => f.action === 'not-interested').map(label),
    alreadyRead: feedback.filter((f) => f.action === 'already-read').map(label),
  };
}

export async function recsStatus(): Promise<{ configured: boolean; local: boolean } | null> {
  try {
    const r = await fetch('/api/recommendations/status');
    return r.ok ? await r.json() : null;
  } catch {
    return null;
  }
}

export async function refreshRecommendations(): Promise<RecsCache> {
  const library = await buildLibraryPayload();
  let res: Response;
  try {
    res = await fetch('/api/recommendations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ library }),
    });
  } catch {
    throw new Error('Couldn’t reach the local server. Make sure “npm run dev” is running, then try again.');
  }
  const body = (await res.json().catch(() => ({}))) as Partial<RecsResponse> & { error?: string };
  if (!res.ok || !body.recommendations || !body.profile) throw new Error(body.error ?? `Request failed (HTTP ${res.status}).`);

  // Belt and braces: drop anything already in the library or previously dismissed.
  const [books, feedback] = await Promise.all([db.books.toArray(), db.recFeedback.toArray()]);
  const known = new Set([...books.map((b) => bookKey(b.title, b.author)), ...feedback.map((f) => f.key)]);
  const knownTitles = new Set(books.map((b) => bookKey(b.title).split('|')[0]));
  const recommendations = body.recommendations.filter((r) => !known.has(bookKey(r.title, r.author)) && !knownTitles.has(bookKey(r.title).split('|')[0]));

  const cache: RecsCache = {
    generatedAt: Date.now(),
    model: body.model ?? '',
    profile: body.profile,
    recommendations,
    bookCount: books.length,
  };
  await setSetting(RECS_KEY, cache);
  return cache;
}

async function markRec(rec: CachedRec, action: RecAction) {
  await db.recFeedback.add({ key: bookKey(rec.title, rec.author), title: rec.title, author: rec.author, action, at: Date.now() });
  const cache = await getSetting<RecsCache | null>(RECS_KEY, null);
  if (cache) {
    cache.recommendations = cache.recommendations.map((r) => (r.title === rec.title && r.author === rec.author ? { ...r, done: action } : r));
    await setSetting(RECS_KEY, cache);
  }
}

/** Add a recommended book to a shelf, filling cover/pages/subjects from Open Library when found. */
async function addRecBook(rec: CachedRec, status: 'want' | 'finished'): Promise<number> {
  const book = { ...blankBook(), title: rec.title, author: rec.author, status };
  if (rec.category.trim()) book.categoryIds = [await ensureCategory(rec.category)];
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 6000);
    const [hit] = await searchOpenLibrary(rec.title, rec.author, 1, ctrl.signal);
    clearTimeout(t);
    if (hit) {
      book.coverUrl = hit.coverUrl;
      book.totalPages = hit.pages ?? 0;
      book.subjects = hit.subjects;
      book.olKey = hit.key;
      book.publishYear = hit.year;
    }
  } catch {
    // Offline or slow: keep the book without the extras.
  }
  if (status === 'finished') book.currentPage = book.totalPages;
  return db.books.add(book);
}

export async function addRecToWantToRead(rec: CachedRec) {
  const id = await addRecBook(rec, 'want');
  await markRec(rec, 'added');
  return id;
}

export async function markAlreadyRead(rec: CachedRec) {
  const id = await addRecBook(rec, 'finished');
  await markRec(rec, 'already-read');
  return id;
}

export async function markNotInterested(rec: CachedRec) {
  await markRec(rec, 'not-interested');
}

export async function undoRecAction(rec: CachedRec) {
  const key = bookKey(rec.title, rec.author);
  await db.recFeedback.where('key').equals(key).delete();
  const cache = await getSetting<RecsCache | null>(RECS_KEY, null);
  if (cache) {
    cache.recommendations = cache.recommendations.map((r) => (r.title === rec.title && r.author === rec.author ? { ...r, done: undefined } : r));
    await setSetting(RECS_KEY, cache);
  }
}

export const KIND_LABEL = {
  loved: 'More of what you loved',
  gap: 'Fills a gap',
  stretch: 'Stretch pick',
} as const;
