import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin, Connect } from 'vite';
import Parser from 'rss-parser';

/**
 * A tiny local backend, mounted inside the Vite dev (and preview) server.
 *
 *   POST /api/feeds  { urls: string[] }  ->  { results: FeedResult[] }
 *
 * Browsers can't read most RSS feeds directly (CORS), so the page asks this
 * endpoint, which fetches and parses the feeds in Node with rss-parser.
 */

export interface FeedItem {
  title: string;
  link: string;
  publishedAt: number | null; // epoch ms
  summary: string;
}

export interface FeedResult {
  url: string;
  ok: boolean;
  title?: string;
  error?: string;
  items: FeedItem[];
}

const TIMEOUT_MS = 12_000;
const MAX_BYTES = 5 * 1024 * 1024;
const MAX_ITEMS = 40;
const CACHE_MS = 5 * 60_000;
const CONCURRENCY = 6;

const parser = new Parser();
export const feedCache = new Map<string, { at: number; result: FeedResult }>();

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  rsquo: '’',
  lsquo: '‘',
  rdquo: '”',
  ldquo: '“',
  mdash: '—',
  ndash: '–',
  hellip: '…',
};

function decode(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

function clean(s: string | undefined): string {
  return decode((s ?? '').replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function summarize(s: string, title: string, max = 240): string {
  // hnrss.org descriptions are just links + counts; turn them into something readable.
  const hn = /^Article URL:.*?Points:\s*(\d+).*?#\s*Comments:\s*(\d+)/i.exec(s);
  const plural = (n: string, w: string) => `${n} ${w}${n === '1' ? '' : 's'}`;
  if (hn) return `${plural(hn[1], 'point')} · ${plural(hn[2], 'comment')} on Hacker News`;
  s = s.replace(/\s*(The post .* appeared first on .*|Continue reading.*|Read more.*)$/i, '').trim();
  if (s.toLowerCase() === title.toLowerCase()) return '';
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  return cut.slice(0, Math.max(cut.lastIndexOf(' '), max - 30)).replace(/[\s,.;:–—-]+$/, '') + '…';
}

/** Fetch and parse one feed (cached 5 minutes). Also used by the Story of the Day endpoint. */
export async function fetchFeed(url: string, opts: { plainAgent?: boolean } = {}): Promise<FeedResult> {
  const hit = feedCache.get(url);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.result;

  let result: FeedResult;
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), TIMEOUT_MS);
  try {
    const u = new URL(url);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('Only http(s) feed URLs are allowed');
    const res = await fetch(u, {
      signal: ac.signal,
      redirect: 'follow',
      headers: {
        // A few sites (e.g. The Guardian) refuse browser-like agents but allow plain feed readers.
        'User-Agent': opts.plainAgent
          ? 'CarpeDiem-RSS/1.0'
          : 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Safari/537.36 DailyHub/1.0',
        Accept: 'application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.9, */*;q=0.5',
      },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    if (text.length > MAX_BYTES) throw new Error('Feed is too large');
    const feed = await parser.parseString(text);
    const items: FeedItem[] = feed.items
      .slice(0, MAX_ITEMS)
      .map((it) => {
        const date = it.isoDate ?? it.pubDate;
        const t = date ? Date.parse(date) : NaN;
        const title = clean(it.title);
        return {
          title,
          link: (it.link ?? it.guid ?? '').trim(),
          publishedAt: Number.isFinite(t) ? t : null,
          summary: summarize(clean(it.contentSnippet || it.summary || it.content), title),
        };
      })
      .filter((it) => it.title && /^https?:\/\//.test(it.link));
    result = { url, ok: true, title: clean(feed.title), items };
  } catch (err) {
    const e = err as Error;
    result = { url, ok: false, error: e.name === 'AbortError' ? 'Timed out' : e.message, items: [] };
  } finally {
    clearTimeout(timer);
  }
  if (result.ok) feedCache.set(url, { at: Date.now(), result });
  return result;
}

export async function mapLimit<T, R>(items: T[], limit: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
      }
    }),
  );
  return out;
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (c: Buffer) => {
      body += c;
      if (body.length > 100_000) reject(new Error('Request too large'));
    });
    req.on('end', () => resolve(body));
    req.on('error', reject);
  });
}

function send(res: ServerResponse, status: number, data: unknown) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(data));
}

const handler: Connect.NextHandleFunction = async (req, res) => {
  if (req.method !== 'POST') return send(res, 405, { error: 'Use POST' });
  try {
    const { urls, fresh } = JSON.parse((await readBody(req)) || '{}') as { urls?: unknown; fresh?: boolean };
    if (!Array.isArray(urls) || !urls.every((u) => typeof u === 'string')) {
      return send(res, 400, { error: 'Body must be { urls: string[] }' });
    }
    const unique = [...new Set(urls as string[])].slice(0, 100);
    if (fresh) unique.forEach((u) => feedCache.delete(u));
    const results = await mapLimit(unique, CONCURRENCY, fetchFeed);
    send(res, 200, { results });
  } catch (err) {
    send(res, 400, { error: (err as Error).message });
  }
};

export function feedPlugin(): Plugin {
  return {
    name: 'daily-hub-feeds',
    configureServer(server) {
      server.middlewares.use('/api/feeds', handler);
    },
    configurePreviewServer(server) {
      server.middlewares.use('/api/feeds', handler);
    },
  };
}
