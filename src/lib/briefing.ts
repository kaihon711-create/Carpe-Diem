import { db, type Briefing, type NewsTopic, type SignalKind, type Story, type StorySignal } from '../db';
import { todayISO } from './dates';
import { ensureStoryOfDay } from './storyOfDay';

// ---------- Defaults (all checked working in Dec 2026) ----------

export const DEFAULT_TOPICS: Omit<NewsTopic, 'id' | 'order'>[] = [
  {
    name: 'AI',
    enabled: true,
    include: [],
    exclude: [],
    sources: [
      { name: 'The Verge AI', url: 'https://www.theverge.com/rss/ai-artificial-intelligence/index.xml' },
      { name: 'MIT Technology Review AI', url: 'https://www.technologyreview.com/topic/artificial-intelligence/feed' },
      { name: 'TechCrunch AI', url: 'https://techcrunch.com/category/artificial-intelligence/feed/' },
      { name: 'Ars Technica AI', url: 'https://arstechnica.com/ai/feed/' },
    ],
  },
  {
    name: 'Sustainable Energy',
    enabled: true,
    include: [],
    exclude: [],
    sources: [
      { name: 'Canary Media', url: 'https://www.canarymedia.com/rss.rss' },
      { name: 'CleanTechnica', url: 'https://cleantechnica.com/feed/' },
      { name: 'Electrek', url: 'https://electrek.co/feed/' },
      { name: 'Inside Climate News', url: 'https://insideclimatenews.org/feed/' },
    ],
  },
  {
    name: 'Startups',
    enabled: true,
    include: [],
    exclude: [],
    sources: [
      { name: 'TechCrunch Startups', url: 'https://techcrunch.com/category/startups/feed/' },
      { name: 'Hacker News', url: 'https://hnrss.org/frontpage' },
      { name: 'Crunchbase News', url: 'https://news.crunchbase.com/feed/' },
    ],
  },
  {
    name: 'Fashion',
    enabled: true,
    include: [],
    exclude: [],
    sources: [
      { name: 'Business of Fashion', url: 'https://www.businessoffashion.com/arc/outboundfeeds/rss/' },
      { name: 'Vogue', url: 'https://www.vogue.com/feed/rss' },
      { name: 'Fashionista', url: 'https://fashionista.com/.rss/full/' },
      { name: 'WWD', url: 'https://wwd.com/feed/' },
    ],
  },
  {
    name: 'Stocks',
    enabled: true,
    include: [],
    exclude: [],
    sources: [
      {
        name: 'CNBC Markets',
        url: 'https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=15839069',
      },
      { name: 'MarketWatch Top Stories', url: 'https://feeds.content.dowjones.io/public/rss/mw_topstories' },
      { name: 'Seeking Alpha Market Currents', url: 'https://seekingalpha.com/market_currents.xml' },
    ],
  },
];

/** Add the default topics once (and again after importing a backup that has none). */
export async function ensureDefaultTopics() {
  const seeded = await db.settings.get('newsSeeded');
  if (seeded?.value) return;
  await db.transaction('rw', db.newsTopics, db.settings, async () => {
    if ((await db.newsTopics.count()) === 0) {
      await db.newsTopics.bulkAdd(DEFAULT_TOPICS.map((t, i) => ({ ...t, order: i })));
    }
    await db.settings.put({ key: 'newsSeeded', value: true });
  });
}

export async function restoreDefaultTopics() {
  const existing = await db.newsTopics.toArray();
  const names = new Set(existing.map((t) => t.name.toLowerCase()));
  let order = existing.reduce((m, t) => Math.max(m, t.order), -1) + 1;
  const missing = DEFAULT_TOPICS.filter((t) => !names.has(t.name.toLowerCase()));
  await db.newsTopics.bulkAdd(missing.map((t) => ({ ...t, order: order++ })));
  return missing.length;
}

// ---------- Fetching via the local backend ----------

export interface FeedItem {
  title: string;
  link: string;
  publishedAt: number | null;
  summary: string;
}

export interface FeedResult {
  url: string;
  ok: boolean;
  title?: string;
  error?: string;
  items: FeedItem[];
}

export async function fetchFeeds(urls: string[], fresh = false): Promise<FeedResult[]> {
  let res: Response;
  try {
    res = await fetch('/api/feeds', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ urls, fresh }),
    });
  } catch {
    throw new Error('Couldn’t reach the news service. Make sure “npm run dev” is running, then press Refresh.');
  }
  if (!res.ok) throw new Error(`News service error (${res.status}). Make sure you started the app with “npm run dev”.`);
  return ((await res.json()) as { results: FeedResult[] }).results;
}

// ---------- Text helpers ----------

const STOPWORDS = new Set(
  `the a an and or but of to in on for with at by from as is are was were be been it its this that these those
   into over under about after before than then there their they them you your our we us his her she he not no
   new says said will would could should can may might just more most less how why what when who which while
   up out off all any some via vs amid also has have had do does did get gets got one two three first last year
   years week day today report reports update news`.split(/\s+/),
);

export function keyTerms(text: string): string[] {
  return [
    ...new Set(
      text
        .toLowerCase()
        .replace(/[’']s\b/g, '')
        .split(/[^a-z0-9$]+/)
        .filter((w) => w.length > 2 && !STOPWORDS.has(w) && !/^\d+$/.test(w)),
    ),
  ];
}

export function normalizeUrl(link: string): string {
  try {
    const u = new URL(link);
    const drop = [...u.searchParams.keys()].filter((k) => /^(utm_|mc_|fbclid|gclid|ref$|cmp$|src$|taid$)/i.test(k));
    drop.forEach((k) => u.searchParams.delete(k));
    const q = u.searchParams.toString();
    return (u.hostname.replace(/^www\./, '') + u.pathname.replace(/\/+$/, '') + (q ? `?${q}` : '')).toLowerCase();
  } catch {
    return link.trim().toLowerCase();
  }
}

function hash(s: string): string {
  // FNV-1a, 2 rounds with different seeds for a low collision rate
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193 ^ s.length;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 16777619);
    h2 = Math.imul(h2 ^ c, 2246822519);
  }
  return (h1 >>> 0).toString(36) + (h2 >>> 0).toString(36);
}

export const storyId = (link: string) => hash(normalizeUrl(link));

function titleKey(title: string): Set<string> {
  return new Set(keyTerms(title));
}

function similar(a: Set<string>, b: Set<string>): boolean {
  if (a.size < 3 || b.size < 3) return false;
  let inter = 0;
  a.forEach((w) => b.has(w) && inter++);
  return inter / (a.size + b.size - inter) >= 0.6;
}

/**
 * Keyword match. Words of 4+ letters also match longer forms ("launch" → "launches",
 * "crypto" → "cryptocurrency"); short words like "AI" or "EV" must match exactly.
 */
export function matchesAny(text: string, words: string[]): boolean {
  const t = ` ${text.toLowerCase()} `;
  return words.some((w) => {
    const k = w.trim().toLowerCase();
    if (!k) return false;
    const esc = k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const end = k.length >= 4 ? '' : '([^a-z0-9]|$)';
    return new RegExp(`(^|[^a-z0-9])${esc}${end}`).test(t);
  });
}

// ---------- Ranking ----------

export const WINDOW_HOURS = 48;
export const PER_TOPIC = 5;
const MAX_PER_SOURCE = 2;

export interface Preferences {
  hidden: Set<string>;
  sourceWeight: Map<string, number>;
  termWeight: Map<string, number>;
}

export async function loadPreferences(): Promise<Preferences> {
  const signals = await db.signals.toArray();
  const hidden = new Set<string>();
  const sourceWeight = new Map<string, number>();
  const termWeight = new Map<string, number>();
  const bump = (m: Map<string, number>, k: string, v: number) => m.set(k, (m.get(k) ?? 0) + v);
  for (const s of signals) {
    if (s.kind === 'hide') hidden.add(s.storyId);
    if (s.kind === 'less-source') bump(sourceWeight, s.source, -1);
    if (s.kind === 'save') {
      bump(sourceWeight, s.source, 0.3);
      s.terms.forEach((t) => bump(termWeight, t, 0.5));
    }
    if (s.kind === 'more') {
      bump(sourceWeight, s.source, 0.3);
      s.terms.forEach((t) => bump(termWeight, t, 1));
    }
  }
  return { hidden, sourceWeight, termWeight };
}

/** Higher is better. Recency is the base; your signals push stories up or down. */
export function scoreStory(s: Story, prefs: Preferences, now = Date.now()): number {
  const ageH = Math.max(0, (now - s.publishedAt) / 3_600_000);
  const recency = Math.max(0, 1 - ageH / WINDOW_HOURS); // 1 = brand new, 0 = 48h old
  const src = prefs.sourceWeight.get(s.source) ?? 0;
  const sourceScore = src < 0 ? Math.max(-2, src * 0.6) : Math.min(0.6, src * 0.4);
  let termScore = 0;
  for (const t of keyTerms(`${s.title} ${s.summary}`)) {
    const w = prefs.termWeight.get(t);
    if (w) termScore += 0.15 * Math.min(w, 3);
  }
  return recency + sourceScore + Math.min(0.9, termScore);
}

// ---------- Building the briefing ----------

let building: Promise<Briefing | null> | null = null;

export function setBriefingStatus(state: 'idle' | 'building' | 'error', message = '') {
  return db.settings.put({ key: 'briefingStatus', value: { state, message, at: Date.now() } });
}

/**
 * Fetch every enabled topic's feeds, cache the stories, and save today's briefing:
 * up to 5 fresh (<48h), de-duplicated, ranked stories per topic.
 */
export function buildBriefing(opts: { fresh?: boolean } = {}): Promise<Briefing | null> {
  if (!building) {
    building = doBuild(opts.fresh ?? false).finally(() => {
      building = null;
    });
  }
  return building;
}

async function doBuild(fresh: boolean): Promise<Briefing | null> {
  const date = todayISO();
  await setBriefingStatus('building');
  try {
    const topics = (await db.newsTopics.orderBy('order').toArray()).filter((t) => t.enabled);
    const urls = [...new Set(topics.flatMap((t) => t.sources.map((s) => s.url)))];
    const results = urls.length ? await fetchFeeds(urls, fresh) : [];
    const byUrl = new Map(results.map((r) => [r.url, r]));

    if (urls.length && results.every((r) => !r.ok)) {
      throw new Error('Couldn’t reach any feeds. Check your connection and try Refresh.');
    }

    const now = Date.now();
    const cutoff = now - WINDOW_HOURS * 3_600_000;
    const prefs = await loadPreferences();
    const errors: Briefing['errors'] = [];
    const fetched: Story[] = [];
    const seenIds = new Set<string>();
    const seenTitles: Set<string>[] = [];
    const out: Briefing['topics'] = [];

    for (const topic of topics) {
      const candidates: Story[] = [];
      for (const src of topic.sources) {
        const r = byUrl.get(src.url);
        if (!r) continue;
        if (!r.ok) {
          errors.push({ url: src.url, source: src.name, error: r.error ?? 'Failed' });
          continue;
        }
        for (const it of r.items) {
          const story: Story = {
            id: storyId(it.link),
            topicId: topic.id!,
            title: it.title,
            link: it.link,
            source: src.name || r.title || new URL(src.url).hostname,
            feedUrl: src.url,
            publishedAt: it.publishedAt ?? now,
            summary: it.summary,
            fetchedAt: now,
          };
          if (story.publishedAt < cutoff || story.publishedAt > now + 3_600_000) continue;
          const text = `${story.title} ${story.summary}`;
          if (topic.include.length && !matchesAny(text, topic.include)) continue;
          if (topic.exclude.length && matchesAny(text, topic.exclude)) continue;
          candidates.push(story);
        }
      }

      candidates.sort((a, b) => scoreStory(b, prefs, now) - scoreStory(a, prefs, now));
      const picked: Story[] = [];
      const perSource = new Map<string, number>();
      for (const s of candidates) {
        if (picked.length >= PER_TOPIC) break;
        if (prefs.hidden.has(s.id) || seenIds.has(s.id)) continue;
        const tk = titleKey(s.title);
        if (seenTitles.some((t) => similar(t, tk))) continue;
        if ((perSource.get(s.source) ?? 0) >= MAX_PER_SOURCE) continue;
        picked.push(s);
        seenIds.add(s.id);
        seenTitles.push(tk);
        perSource.set(s.source, (perSource.get(s.source) ?? 0) + 1);
      }
      // If the per-source cap left gaps, fill them from whatever is left.
      for (const s of candidates) {
        if (picked.length >= PER_TOPIC) break;
        if (prefs.hidden.has(s.id) || seenIds.has(s.id)) continue;
        const tk = titleKey(s.title);
        if (seenTitles.some((t) => similar(t, tk))) continue;
        picked.push(s);
        seenIds.add(s.id);
        seenTitles.push(tk);
      }
      fetched.push(...picked);
      out.push({ topicId: topic.id!, name: topic.name, storyIds: picked.map((s) => s.id) });
    }

    const briefing: Briefing = { date, builtAt: now, topics: out, errors };
    await db.transaction('rw', db.stories, db.briefings, async () => {
      // Keep the original fetch time for stories we already had.
      const existing = await db.stories.bulkGet(fetched.map((s) => s.id));
      await db.stories.bulkPut(fetched.map((s, i) => ({ ...s, fetchedAt: existing[i]?.fetchedAt ?? s.fetchedAt })));
      await db.briefings.put(briefing);
    });
    await pruneOld();
    await setBriefingStatus('idle');
    return briefing;
  } catch (err) {
    await setBriefingStatus('error', (err as Error).message);
    return null;
  }
}

/** Build today's briefing if it hasn't been built yet (first open of the day). */
export async function ensureTodaysBriefing() {
  // Story of the Day is picked alongside the morning briefing, without holding it up.
  void ensureStoryOfDay();
  if (!(await db.briefings.get(todayISO()))) await buildBriefing();
  else {
    // Today's briefing is already here; don't keep showing an old failed-refresh message.
    const s = (await db.settings.get('briefingStatus'))?.value as { state?: string } | undefined;
    if (s?.state !== 'idle' && !building) await setBriefingStatus('idle');
  }
}

async function pruneOld() {
  const keepFrom = Date.now() - 30 * 86_400_000;
  const old = await db.briefings.filter((b) => b.builtAt < keepFrom).primaryKeys();
  await db.briefings.bulkDelete(old);
  const live = new Set((await db.briefings.toArray()).flatMap((b) => b.topics.flatMap((t) => t.storyIds)));
  const stale = await db.stories
    .where('fetchedAt')
    .below(keepFrom)
    .filter((s) => !live.has(s.id))
    .primaryKeys();
  await db.stories.bulkDelete(stale);
}

// ---------- Curation actions ----------

async function addSignal(kind: SignalKind, s: Story) {
  const sig: StorySignal = {
    kind,
    storyId: s.id,
    topicId: s.topicId,
    source: s.source,
    terms: kind === 'more' || kind === 'save' ? keyTerms(s.title) : [],
    at: Date.now(),
  };
  await db.signals.add(sig);
}

/** Toggle a signal on or off for a story. */
export async function toggleSignal(kind: Exclude<SignalKind, 'save'>, s: Story) {
  const existing = await db.signals
    .where('storyId')
    .equals(s.id)
    .filter((x) => x.kind === kind)
    .primaryKeys();
  if (existing.length) await db.signals.bulkDelete(existing);
  else await addSignal(kind, s);
}

export async function saveStory(s: Story, topicName: string) {
  const already = await db.articles.filter((a) => a.url === s.link).first();
  if (already) return;
  await db.articles.add({
    title: s.title,
    url: s.link,
    source: s.source,
    tags: [topicName.toLowerCase()],
    date: todayISO(),
    status: 'to-read',
    rating: 0,
    notes: s.summary,
    createdAt: Date.now(),
  });
  await addSignal('save', s);
}

export function timeAgo(ms: number, now = Date.now()): string {
  const m = Math.round((now - ms) / 60_000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24);
  return d === 1 ? 'yesterday' : `${d}d ago`;
}
