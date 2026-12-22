import type { Plugin, Connect } from 'vite';
import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod';
import { apiKey, envValue, isLocal, MODEL, readBody, send, sendAnthropicError, type LibraryPayload } from './recsPlugin';

/**
 * Local backend for a concept's "Explore" page, mounted inside the Vite dev/preview server.
 * The browser never calls the outside services directly: it asks these endpoints.
 *
 *   GET  /api/explore/papers?q=…&mode=foundational|recent   OpenAlex (Semantic Scholar as fallback)
 *   GET  /api/explore/reference?q=…&wiki=…&sep=…            Wikipedia summary, SEP and IEP entries
 *   GET  /api/explore/books?q=…                              Open Library
 *   GET  /api/explore/podcasts?q=…                           Apple Podcasts episode search (iTunes API)
 *   POST /api/explore/ai   { concept, library }              Claude: "Go deeper" (needs ANTHROPIC_API_KEY)
 *
 * News for a concept goes through the existing /api/feeds endpoint (a Google News RSS search).
 * None of the outside services here needs a key. OpenAlex gives keyless users a small shared
 * daily allowance; an optional OPENALEX_API_KEY in .env raises it.
 */

const UA = 'CarpeDiem/1.0 (personal reading app; local)';
const TIMEOUT_MS = 15_000;
const CACHE_MS = 30 * 60_000; // short server-side cache; the browser caches for 7 days

export interface Paper {
  title: string;
  authors: string[];
  year: number | null;
  citations: number;
  abstract: string;
  url: string;
  pdfUrl?: string; // open-access PDF ("Free PDF")
  source: 'OpenAlex' | 'Semantic Scholar';
}

export interface ReferenceResult {
  wikipedia: { title: string; extract: string; url: string; thumbnail?: string } | null;
  sep: { title: string; url: string }[];
  iep: { title: string; url: string }[];
}

export interface BookHit {
  title: string;
  author: string;
  year: number | null;
  coverId?: number;
  olKey: string;
  subjects: string[];
  pages?: number;
}

export interface PodcastEpisode {
  title: string;
  show: string;
  date: string | null;
  url: string;
  minutes: number | null;
}

// ---------- helpers ----------

const cache = new Map<string, { at: number; data: unknown }>();

async function getJSON(url: string, headers: Record<string, string> = {}): Promise<unknown> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json', ...headers }, signal: ctrl.signal });
    if (r.status === 404) return null;
    if (r.status === 429) throw new Error('The service is busy (rate limited). Try again later.');
    if (!r.ok) throw new Error(`The service returned an error (${r.status}).`);
    return await r.json();
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw new Error('The service took too long to respond.');
    if ((e as Error).message.startsWith('fetch failed')) throw new Error('Couldn’t reach the service. Check your internet connection.');
    throw e;
  } finally {
    clearTimeout(t);
  }
}

async function getText(url: string): Promise<string> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const r = await fetch(url, { headers: { 'User-Agent': UA }, signal: ctrl.signal });
    if (!r.ok) throw new Error(`The service returned an error (${r.status}).`);
    return await r.text();
  } finally {
    clearTimeout(t);
  }
}

async function cached<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.data as T;
  const data = await fn();
  cache.set(key, { at: Date.now(), data });
  return data;
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n).replace(/\s+\S*$/, '')}…` : s);
const stripTags = (s: string) =>
  s.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&#8217;|&rsquo;/g, '’').replace(/&#8211;/g, '–').replace(/&quot;/g, '"').trim();

/** Words that don't help decide whether a result is about the concept. */
const STOP = new Set(['the', 'a', 'an', 'of', 'and', 'or', 'in', 'on', 'to', 'vs', 'effect', 'law', 'theory', 'problem', 'paradox', 'principle']);
function keywords(s: string) {
  return s
    .toLowerCase()
    .replace(/['’]s\b/g, '')
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 2 && !STOP.has(w));
}
/** True when every distinctive word of the query appears in the title. */
function matches(title: string, query: string) {
  const t = title.toLowerCase().replace(/['’]s\b/g, '');
  const ks = keywords(query);
  return ks.length > 0 && ks.every((k) => t.includes(k));
}

// ---------- papers ----------

interface OAWork {
  title: string | null;
  publication_year: number | null;
  cited_by_count: number;
  doi: string | null;
  id: string;
  authorships?: { author: { display_name: string } }[];
  abstract_inverted_index?: Record<string, number[]> | null;
  open_access?: { is_oa: boolean; oa_url: string | null };
  best_oa_location?: { pdf_url: string | null; landing_page_url: string | null } | null;
  primary_location?: { landing_page_url: string | null } | null;
}

function rebuildAbstract(inv?: Record<string, number[]> | null): string {
  if (!inv) return '';
  const words: string[] = [];
  for (const [w, positions] of Object.entries(inv)) for (const p of positions) words[p] = w;
  return words.filter(Boolean).join(' ');
}

async function openAlex(q: string, mode: 'foundational' | 'recent'): Promise<Paper[]> {
  const cutoff = new Date().getFullYear() - 4; // "recent" = the last 5 years, this one included
  const yearFilter = mode === 'recent' ? `publication_year:>${cutoff - 1}` : `publication_year:<${cutoff}`;
  const key = envValue('OPENALEX_API_KEY');
  const run = async (search: string) => {
    const params = new URLSearchParams({
      filter: `title_and_abstract.search:${search},${yearFilter},type:article|book|book-chapter|review|preprint`,
      sort: 'cited_by_count:desc',
      'per-page': '8',
      select:
        'id,title,publication_year,cited_by_count,doi,authorships,abstract_inverted_index,open_access,best_oa_location,primary_location',
    });
    if (key) params.set('api_key', key);
    const j = (await getJSON(`https://api.openalex.org/works?${params}`)) as { results?: OAWork[] } | null;
    return j?.results ?? [];
  };
  // Exact phrase first; if that finds nothing, all the words in any order.
  let works = await run(`"${q.replace(/"/g, '')}"`);
  if (works.length === 0) works = await run(q.replace(/"/g, ''));
  return works
    .filter((w) => w.title)
    .map((w) => {
      const pdf = w.best_oa_location?.pdf_url ?? (w.open_access?.is_oa ? (w.open_access.oa_url ?? undefined) : undefined);
      return {
        title: stripTags(w.title!),
        authors: (w.authorships ?? []).slice(0, 4).map((a) => a.author.display_name),
        year: w.publication_year,
        citations: w.cited_by_count,
        abstract: clip(rebuildAbstract(w.abstract_inverted_index), 320),
        url: w.doi ?? w.primary_location?.landing_page_url ?? w.id,
        pdfUrl: pdf && /^https?:/.test(pdf) ? pdf : undefined,
        source: 'OpenAlex' as const,
      };
    });
}

async function semanticScholar(q: string, mode: 'foundational' | 'recent'): Promise<Paper[]> {
  const cutoff = new Date().getFullYear() - 4;
  const params = new URLSearchParams({
    query: q,
    limit: '20',
    year: mode === 'recent' ? `${cutoff}-` : `-${cutoff - 1}`,
    fields: 'title,authors,year,citationCount,abstract,url,openAccessPdf,externalIds',
  });
  const key = envValue('SEMANTIC_SCHOLAR_API_KEY');
  const j = (await getJSON(
    `https://api.semanticscholar.org/graph/v1/paper/search?${params}`,
    key ? { 'x-api-key': key } : {},
  )) as { data?: any[] } | null;
  return (j?.data ?? [])
    .sort((a, b) => (b.citationCount ?? 0) - (a.citationCount ?? 0))
    .slice(0, 8)
    .map((p) => ({
      title: p.title,
      authors: (p.authors ?? []).slice(0, 4).map((a: { name: string }) => a.name),
      year: p.year ?? null,
      citations: p.citationCount ?? 0,
      abstract: clip(p.abstract ?? '', 320),
      url: p.externalIds?.DOI ? `https://doi.org/${p.externalIds.DOI}` : p.url,
      pdfUrl: p.openAccessPdf?.url || undefined,
      source: 'Semantic Scholar' as const,
    }));
}

async function papers(q: string, mode: 'foundational' | 'recent') {
  try {
    const r = await openAlex(q, mode);
    if (r.length) return { papers: r };
  } catch (e) {
    // fall through to Semantic Scholar
    try {
      return { papers: await semanticScholar(q, mode), note: `OpenAlex was unavailable (${(e as Error).message})` };
    } catch {
      throw e;
    }
  }
  try {
    return { papers: await semanticScholar(q, mode) };
  } catch {
    return { papers: [] };
  }
}

// ---------- encyclopedias ----------

async function wikipedia(title: string): Promise<ReferenceResult['wikipedia']> {
  let page = title;
  if (!page) return null;
  const j = (await getJSON(
    `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(page.replace(/ /g, '_'))}?redirect=true`,
  )) as { type?: string; title?: string; extract?: string; content_urls?: { desktop: { page: string } }; thumbnail?: { source: string } } | null;
  if (!j || j.type === 'disambiguation' || !j.extract) return null;
  return { title: j.title ?? page, extract: j.extract, url: j.content_urls?.desktop.page ?? '', thumbnail: j.thumbnail?.source };
}

async function wikipediaSearch(q: string): Promise<string | null> {
  const j = (await getJSON(
    `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(q)}&srlimit=3&format=json`,
  )) as { query?: { search?: { title: string }[] } } | null;
  const hit = j?.query?.search?.find((s) => matches(s.title, q));
  return hit?.title ?? null;
}

async function sepSearch(q: string): Promise<{ title: string; url: string }[]> {
  const html = await getText(`https://plato.stanford.edu/search/searcher.py?query=${encodeURIComponent(q)}`);
  const out: { title: string; url: string }[] = [];
  const re = /<a href="(?:https:\/\/plato\.stanford\.edu\/)?(?:\.\.\/)?(entries\/[a-z0-9-]+\/)"[^>]*>([\s\S]*?)<\/a>/g;
  for (const m of html.matchAll(re)) {
    const title = stripTags(m[2]);
    const url = `https://plato.stanford.edu/${m[1]}`;
    if (title && !out.some((o) => o.url === url)) out.push({ title, url });
  }
  return out.slice(0, 3);
}

async function iepSearch(q: string): Promise<{ title: string; url: string }[]> {
  const j = (await getJSON(`https://iep.utm.edu/wp-json/wp/v2/search?search=${encodeURIComponent(q)}&per_page=5`)) as
    | { title: string; url: string; subtype: string }[]
    | null;
  return (j ?? [])
    .filter((r) => r.subtype === 'post')
    .map((r) => ({ title: stripTags(r.title), url: r.url }))
    .slice(0, 3);
}

/** Each source is fetched independently: one failing leaves the others intact. */
async function reference(q: string, wikiTitle: string, sepUrl: string) {
  const errors: string[] = [];
  const safe = async <T>(name: string, fn: () => Promise<T>, fallback: T): Promise<T> => {
    try {
      return await fn();
    } catch (e) {
      errors.push(`${name}: ${(e as Error).message}`);
      return fallback;
    }
  };
  const [wiki, sep, iep] = await Promise.all([
    safe('Wikipedia', async () => wikipedia(wikiTitle || (await wikipediaSearch(q)) || ''), null),
    safe('Stanford Encyclopedia', async () => {
      const found = await sepSearch(q);
      const strong = found.filter((f) => matches(f.title, q));
      const list = sepUrl ? [{ title: 'Linked entry', url: sepUrl }, ...strong.filter((f) => f.url !== sepUrl)] : strong;
      if (sepUrl) {
        const named = found.find((f) => f.url === sepUrl);
        if (named) list[0].title = named.title;
        else {
          // Read the entry's own title from its page ("Moral Luck (Stanford Encyclopedia of Philosophy)").
          const html = await getText(sepUrl).catch(() => '');
          const t = html.match(/<title>([^<]+)<\/title>/)?.[1];
          list[0].title = t ? stripTags(t).replace(/\s*\(Stanford Encyclopedia of Philosophy\)\s*$/, '') : 'Entry';
        }
      }
      return list.slice(0, 3);
    }, [] as { title: string; url: string }[]),
    safe('Internet Encyclopedia', async () => (await iepSearch(q)).filter((f) => matches(f.title, q)), [] as { title: string; url: string }[]),
  ]);
  return { wikipedia: wiki, sep, iep, errors } satisfies ReferenceResult & { errors: string[] };
}

// ---------- books & podcasts ----------

const toHit = (d: any): BookHit => ({
  title: d.title,
  author: (d.author_name ?? [])[0] ?? '',
  year: d.first_publish_year ?? null,
  coverId: d.cover_i,
  olKey: d.key,
  subjects: (d.subject ?? []).slice(0, 12),
  pages: d.number_of_pages_median,
});

/** One specific book (from a concept's further reading), looked up by title and author. */
async function bookByTitle(title: string, author: string): Promise<BookHit | null> {
  const params = new URLSearchParams({
    title,
    limit: '1',
    fields: 'key,title,author_name,first_publish_year,cover_i,subject,number_of_pages_median',
  });
  if (author) params.set('author', author);
  const j = (await getJSON(`https://openlibrary.org/search.json?${params}`)) as { docs?: any[] } | null;
  const d = j?.docs?.[0];
  return d ? toHit(d) : null;
}

async function books(q: string): Promise<BookHit[]> {
  const params = new URLSearchParams({
    q,
    limit: '30',
    fields: 'key,title,author_name,first_publish_year,cover_i,subject,number_of_pages_median',
  });
  const j = (await getJSON(`https://openlibrary.org/search.json?${params}`)) as { docs?: any[] } | null;
  // Open Library matches loosely (any field, any word): keep books whose title or subjects
  // actually contain the concept's words, so a niche idea doesn't return random books.
  const relevant = (j?.docs ?? []).filter((d) => matches(`${d.title} ${(d.subject ?? []).join(' ')}`, q));
  return relevant.slice(0, 10).map(toHit);
}

async function podcasts(q: string): Promise<PodcastEpisode[]> {
  const params = new URLSearchParams({ term: q, media: 'podcast', entity: 'podcastEpisode', limit: '8' });
  const j = (await getJSON(`https://itunes.apple.com/search?${params}`)) as { results?: any[] } | null;
  return (j?.results ?? [])
    .filter((r) => r.trackViewUrl)
    .map((r) => ({
      title: r.trackName,
      show: r.collectionName,
      date: r.releaseDate ? String(r.releaseDate).slice(0, 10) : null,
      url: r.trackViewUrl,
      minutes: r.trackTimeMillis ? Math.round(r.trackTimeMillis / 60000) : null,
    }));
}

// ---------- Go deeper with AI ----------

export interface ConceptForAI {
  title: string;
  field: string;
  originator?: string;
  explanation: string;
  example?: string;
  counterpoint?: string;
  notes?: string;
}

const DeeperSchema = z.object({
  deeperExplanation: z
    .string()
    .describe('3–4 short paragraphs separated by blank lines, going beyond the summary the reader already has.'),
  debates: z
    .array(z.object({ position: z.string().describe('Name of the school of thought or position'), summary: z.string() }))
    .describe('2–4 main schools of thought, interpretations or live debates.'),
  connections: z
    .array(z.object({ book: z.string().describe('Exact title from the reader’s library'), connection: z.string() }))
    .describe('Books from the reader’s library that genuinely connect to the concept. Empty if none do.'),
  questions: z.array(z.string()).describe('Exactly 3 questions to think about.'),
});
export type DeeperResult = z.infer<typeof DeeperSchema> & { model: string };

const DEEPER_SYSTEM = `You help one curious reader go deeper on an idea from their "concept of the day".

You'll get the concept (with the short summary they've already read, and possibly their own notes) and their reading library with ratings and reflections.

Write:
1. deeperExplanation: 3–4 short paragraphs that add real depth: the history and original context, the subtleties people miss, and where the idea is applied or misapplied. Don't repeat the summary they already have. Be accurate; if attributions or facts are uncertain, say so rather than guessing.
2. debates: the main schools of thought, interpretations or live debates about the idea, 2–4 of them, each with a 2–3 sentence summary.
3. connections: how the concept connects to books in their library, especially ones they rated or reflected on. Use exact titles from the library, and refer to what they wrote when relevant. Only include genuine connections; return an empty list rather than forcing one. Never mention books that aren't in the library here.
4. questions: exactly 3 open questions to think about, ideally tying the concept to their own reading or life.

Write to the reader as "you". Be concrete and plain-spoken.`;

async function goDeeper(concept: ConceptForAI, library: LibraryPayload, key: string): Promise<DeeperResult> {
  const client = new Anthropic({ apiKey: key });
  const msg = await client.beta.messages.parse({
    model: MODEL,
    max_tokens: 16000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default', // if the model declines, the API retries on a suitable fallback model
    thinking: { type: 'adaptive' },
    output_config: { effort: 'high', format: betaZodOutputFormat(DeeperSchema) },
    system: DEEPER_SYSTEM,
    messages: [
      {
        role: 'user',
        content: `The concept:\n${JSON.stringify(concept, null, 1)}\n\nMy reading library:\n${JSON.stringify(library, null, 1)}`,
      },
    ],
  });
  if (msg.stop_reason === 'refusal') throw new Error('Claude declined to answer this request. Try again later.');
  if (msg.stop_reason === 'max_tokens') throw new Error('The answer was cut off. Please try again.');
  const out = msg.parsed_output;
  if (!out) throw new Error('Claude’s answer couldn’t be read. Please try again.');
  return { ...out, questions: out.questions.slice(0, 3), model: msg.model };
}

// ---------- HTTP ----------

const handler: Connect.NextHandleFunction = async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const path = url.pathname.replace(/\/$/, '');
  const q = (url.searchParams.get('q') ?? '').trim().slice(0, 200);

  if (req.method === 'POST' && path === '/ai') {
    if (!isLocal(req)) return send(res, 403, { error: 'Go deeper can only be used from this computer (localhost).' });
    if (!(req.headers['content-type'] ?? '').includes('application/json')) return send(res, 415, { error: 'Expected JSON.' });
    const key = apiKey();
    if (!key) {
      return send(res, 400, {
        code: 'no-key',
        error: 'No Anthropic API key found. Add ANTHROPIC_API_KEY=… to the .env file in the daily-hub folder (see the README), then try again.',
      });
    }
    let body: { concept: ConceptForAI; library: LibraryPayload };
    try {
      body = JSON.parse(await readBody(req));
      if (!body.concept?.title || !Array.isArray(body.library?.books)) throw new Error();
    } catch {
      return send(res, 400, { error: 'Bad request body.' });
    }
    try {
      return send(res, 200, await goDeeper(body.concept, body.library, key));
    } catch (e) {
      return sendAnthropicError(res, e);
    }
  }

  if (req.method !== 'GET') return send(res, 404, { error: 'Not found' });
  if (!q) return send(res, 400, { error: 'Missing search terms.' });

  try {
    switch (path) {
      case '/papers': {
        const mode = url.searchParams.get('mode') === 'recent' ? 'recent' : 'foundational';
        return send(res, 200, await cached(`p:${mode}:${q}`, () => papers(q, mode)));
      }
      case '/reference': {
        const wiki = url.searchParams.get('wiki') ?? '';
        const sep = url.searchParams.get('sep') ?? '';
        const safeSep = /^https:\/\/plato\.stanford\.edu\/entries\/[a-z0-9-]+\/$/.test(sep) ? sep : '';
        return send(res, 200, await cached(`r:${q}:${wiki}:${safeSep}`, () => reference(q, wiki, safeSep)));
      }
      case '/books': {
        if (url.searchParams.get('title')) {
          const t = url.searchParams.get('title')!.slice(0, 200);
          const a = (url.searchParams.get('author') ?? '').slice(0, 100);
          return send(res, 200, { books: await cached(`bt:${t}|${a}`, async () => [await bookByTitle(t, a)].filter(Boolean)) });
        }
        return send(res, 200, { books: await cached(`b:${q}`, () => books(q)) });
      }
      case '/podcasts':
        return send(res, 200, { episodes: await cached(`pod:${q}`, () => podcasts(q)) });
      default:
        return send(res, 404, { error: 'Not found' });
    }
  } catch (e) {
    return send(res, 502, { error: (e as Error).message || 'The service is unavailable right now.' });
  }
};

export function explorePlugin(): Plugin {
  return {
    name: 'carpe-diem-explore',
    configureServer(server) {
      server.middlewares.use('/api/explore', handler);
    },
    configurePreviewServer(server) {
      server.middlewares.use('/api/explore', handler);
    },
  };
}
