import { db, type ResearchKind } from '../db';
import type { BookHit, DeeperResult, Paper, PodcastEpisode, ReferenceResult, ConceptForAI } from '../../server/explorePlugin';
import type { FeedResult } from '../../server/feedPlugin';
import { blankBook, bookKey } from './books';
import { cleanSubjects, coverUrl } from './openLibrary';
import { buildLibraryPayload } from './recs';
import type { Concept } from './daily';

export type { BookHit, DeeperResult, Paper, PodcastEpisode, ReferenceResult };

export const CACHE_DAYS = 7;
const CACHE_MS = CACHE_DAYS * 24 * 60 * 60 * 1000;

export const RESEARCH_KIND_LABEL: Record<ResearchKind, string> = {
  paper: 'Paper',
  book: 'Book',
  video: 'Video',
  podcast: 'Podcast',
  article: 'Article',
  reference: 'Reference',
};

/** The words to search for: the title without parentheses, "vs." clauses or a leading "The". */
export function searchTerm(c: Concept): string {
  return c.title
    .replace(/\s*\(.*?\)\s*/g, ' ')
    .split(/\s+vs\.?\s+/i)[0]
    .replace(/^the\s+/i, '')
    .trim();
}

export interface Cached<T> {
  data: T;
  fetchedAt: number;
  stale: boolean; // older than 7 days, shown because a refresh failed (e.g. offline)
}

/**
 * Fetch one section of an Explore page, cached in IndexedDB for 7 days.
 * When the network fails, an older cached copy is returned instead of an error.
 */
export async function cachedSection<T>(conceptId: string, section: string, fetcher: () => Promise<T>, force = false): Promise<Cached<T>> {
  const key = `${conceptId}:${section}`;
  const hit = await db.exploreCache.get(key);
  if (hit && !force && Date.now() - hit.fetchedAt < CACHE_MS) return { data: hit.data as T, fetchedAt: hit.fetchedAt, stale: false };
  try {
    const data = await fetcher();
    const fetchedAt = Date.now();
    await db.exploreCache.put({ key, fetchedAt, data });
    return { data, fetchedAt, stale: false };
  } catch (e) {
    if (hit) return { data: hit.data as T, fetchedAt: hit.fetchedAt, stale: true };
    throw e;
  }
}

async function api<T>(path: string): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/explore/${path}`);
  } catch {
    throw new Error('Couldn’t reach the local server. Is `npm run dev` running?');
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `Request failed (HTTP ${res.status}).`);
  return body as T;
}

export const fetchPapers = (q: string, mode: 'foundational' | 'recent') =>
  api<{ papers: Paper[]; note?: string }>(`papers?${new URLSearchParams({ q, mode })}`);

/** Wikipedia/SEP links already in the concept's further reading are used directly. */
export function referenceHints(c: Concept) {
  const links = (c.furtherReading ?? []).map((r) => r.url ?? '');
  const wikiUrl = links.find((u) => u.includes('wikipedia.org/wiki/'));
  const sep = links.find((u) => /^https:\/\/plato\.stanford\.edu\/entries\/[a-z0-9-]+\/$/.test(u)) ?? '';
  // A link to a section of a broader article (…#Section) shouldn't pull in that article's summary.
  const wiki = wikiUrl && !wikiUrl.includes('#') ? decodeURIComponent(wikiUrl.split('/wiki/')[1]).replace(/_/g, ' ') : '';
  return { wiki, sep, wikiSectionUrl: wikiUrl?.includes('#') ? wikiUrl : undefined };
}

export const fetchReference = (q: string, wiki: string, sep: string) =>
  api<ReferenceResult & { errors: string[] }>(`reference?${new URLSearchParams({ q, wiki, sep })}`);

/**
 * Books: the concept's own further-reading books first (looked up by title and author),
 * then Open Library results that mention the idea by name.
 */
export async function fetchBooks(c: Concept, q: string): Promise<BookHit[]> {
  const named = (c.furtherReading ?? []).filter((r) => r.author && !/wikipedia|plato\.stanford|iep\.utm/i.test(r.url ?? ''));
  const lookups = named.map((r) =>
    api<{ books: BookHit[] }>(
      `books?${new URLSearchParams({ q, title: r.title.replace(/\s*\(.*?\)\s*/g, ' ').split(/[:;]/)[0].trim(), author: r.author!.split(/,| and | & /)[0].trim() })}`,
    )
      .then((x) => x.books)
      .catch(() => [] as BookHit[]),
  );
  const [search, ...own] = await Promise.all([api<{ books: BookHit[] }>(`books?${new URLSearchParams({ q })}`).then((r) => r.books), ...lookups]);
  const out: BookHit[] = [];
  for (const b of [...own.flat(), ...search]) if (!out.some((o) => o.olKey === b.olKey)) out.push(b);
  return out.slice(0, 10);
}

export const fetchPodcasts = (q: string) =>
  api<{ episodes: PodcastEpisode[] }>(`podcasts?${new URLSearchParams({ q })}`).then((r) => r.episodes);

export interface NewsItem {
  title: string;
  source: string;
  url: string;
  publishedAt: number | null;
}

/** Recent news via the existing feeds backend, using a Google News RSS search for the exact phrase. */
export async function fetchNews(q: string): Promise<NewsItem[]> {
  const url = `https://news.google.com/rss/search?${new URLSearchParams({ q: `"${q}"`, hl: 'en-US', gl: 'US', ceid: 'US:en' })}`;
  let res: Response;
  try {
    res = await fetch('/api/feeds', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ urls: [url] }),
    });
  } catch {
    throw new Error('Couldn’t reach the local server. Is `npm run dev` running?');
  }
  if (!res.ok) throw new Error(`News search failed (HTTP ${res.status}).`);
  const { results } = (await res.json()) as { results: FeedResult[] };
  const feed = results[0];
  if (!feed?.ok) throw new Error(feed?.error ?? 'Google News didn’t respond.');
  return feed.items
    .map((it) => {
      // Google News titles end with " - Source".
      const m = it.title.match(/^(.*)\s+-\s+([^-]+)$/);
      return { title: m ? m[1] : it.title, source: m ? m[2] : 'Google News', url: it.link, publishedAt: it.publishedAt };
    })
    .sort((a, b) => (b.publishedAt ?? 0) - (a.publishedAt ?? 0))
    .slice(0, 10);
}

/** Plain search links for sources that would need a paid API key. */
export function videoLinks(q: string) {
  const enc = encodeURIComponent;
  return [
    { label: 'YouTube: lectures', url: `https://www.youtube.com/results?search_query=${enc(`${q} lecture`)}` },
    { label: 'YouTube: explainers', url: `https://www.youtube.com/results?search_query=${enc(`${q} explained`)}` },
    { label: 'Apple Podcasts search', url: `https://podcasts.apple.com/us/search?term=${enc(q)}` },
    { label: 'Listen Notes search', url: `https://www.listennotes.com/search/?q=${enc(`"${q}"`)}&type=episode` },
  ];
}

// ---------- saving ----------

export async function toggleSaved(conceptId: string, item: { kind: ResearchKind; title: string; url: string; detail?: string }) {
  const existing = await db.savedResearch.where('url').equals(item.url).filter((r) => r.conceptId === conceptId).first();
  if (existing) await db.savedResearch.delete(existing.id!);
  else await db.savedResearch.add({ conceptId, ...item, savedAt: Date.now() });
}

/** Add an Open Library result to the Want to Read shelf (skips books already in the library). */
export async function addBookToWantToRead(hit: BookHit): Promise<'added' | 'exists'> {
  const key = bookKey(hit.title, hit.author);
  const books = await db.books.toArray();
  if (books.some((b) => bookKey(b.title, b.author) === key)) return 'exists';
  await db.books.add({
    ...blankBook(),
    title: hit.title,
    author: hit.author,
    status: 'want',
    coverUrl: coverUrl(hit.coverId),
    totalPages: hit.pages ?? 0,
    subjects: cleanSubjects(hit.subjects),
    olKey: hit.olKey,
    publishYear: hit.year ?? undefined,
  });
  return 'added';
}

// ---------- Go deeper with AI ----------

export async function goDeeper(c: Concept, notes?: string): Promise<DeeperResult> {
  const library = await buildLibraryPayload();
  // Only what's useful for connections: books read or being read, plus their reflections.
  library.books = library.books.filter((b) => b.shelf === 'read' || b.shelf === 'reading');
  const concept: ConceptForAI = {
    title: c.title,
    field: c.field,
    originator: c.originator,
    explanation: c.explanation,
    example: c.example,
    counterpoint: c.counterpoint,
    notes: notes?.trim() || undefined,
  };
  let res: Response;
  try {
    res = await fetch('/api/explore/ai', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ concept, library }),
    });
  } catch {
    throw new Error('Couldn’t reach the local server. Is `npm run dev` running?');
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(body.error ?? `Request failed (HTTP ${res.status}).`), { code: body.code });
  await db.conceptAI.put({ conceptId: c.id, generatedAt: Date.now(), model: body.model ?? '', result: body });
  return body as DeeperResult;
}
