import type { Plugin, Connect } from 'vite';
import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod';
import { feedCache, fetchFeed, mapLimit, type FeedResult } from './feedPlugin';
import { apiKey, isLocal, MODEL, readBody, send } from './recsPlugin';
import {
  CACHE_MINUTES,
  CLUSTER,
  GDELT,
  GLOBAL_FEEDS,
  REACTION_PATTERNS,
  SCALE,
  TOPIC_KEYWORDS,
  WEIGHTS,
} from './storyConfig';

/**
 * Story of the Day backend, mounted inside the Vite dev/preview server.
 *
 *   POST /api/story { topicFeeds, topics, fresh?, ai? }  ->  StoryResponse
 *
 * 1. Fetches broad global headline feeds (storyConfig.ts) plus your topic feeds.
 * 2. Groups articles from the last 36 hours that are about the same event.
 * 3. Scores each group for global significance (weights in storyConfig.ts), checking the best
 *    few against GDELT for worldwide coverage when GDELT answers.
 * 4. If ANTHROPIC_API_KEY is set, asks Claude to check the top 5 groups (headlines and sources
 *    only), rank them, and write a neutral summary, why it matters and reactions so far.
 */

// ---------- Shapes shared with the page (imported there with `import type`) ----------

export interface StoryArticle {
  title: string;
  link: string;
  source: string;
  region: string; // '' for your topic feeds
  country: string;
  publishedAt: number;
  summary: string;
  topHeadline: boolean;
}

export interface GdeltCoverage {
  query: string;
  articles: number;
  sites: number;
  countries: number;
  languages: number;
  last12h: number;
  prev12h: number;
}

export type FactorName = keyof typeof WEIGHTS;

export interface RankedStory {
  key: string; // stable id for this story (hash of its lead link)
  headline: string;
  lead: StoryArticle;
  coverage: StoryArticle[]; // 5–10 articles from different outlets and regions
  articleCount: number;
  outlets: string[];
  regions: string[];
  countries: string[];
  topics: string[];
  brokeAt: number;
  gdelt?: GdeltCoverage;
  score: number; // 0–100
  factors: Record<FactorName, number>; // each 0–1, before weighting
  summary: string;
  whyItMatters?: string;
  reactions?: string;
  ai: boolean;
}

export interface StoryResponse {
  generatedAt: number;
  stories: RankedStory[];
  ai: { used: boolean; model?: string; note?: string };
  gdelt: { used: boolean; checked: number; note?: string };
  feeds: { checked: number; ok: number; failed: { name: string; error: string }[] };
}

export interface StoryRequest {
  topicFeeds?: { url: string; name: string; topic: string }[];
  topics?: { name: string; include: string[] }[];
  fresh?: boolean;
  ai?: boolean;
}

// ---------- Words ----------

const STOP = new Set(
  `a an the and or but if of to in on at by for from with without into onto over under after before about as is are was were be been
  being has have had do does did will would can could should may might must shall not no yes this that these those it its it's they them
  their there here who whom whose what which when where why how all any each every some more most many much other than then so such too
  very just also new says said say amid after over up down out off again against says sources report reports reported latest live update
  updates news watch video photos week weeks day days year years today tonight first last two three four five one six seven eight nine ten
  he she his her him we our us you your i me my mr mrs ms dr vs via per near nearly around while during between among top big set get gets
  got make makes made take takes took back still now could how's what's that's here's`
    .split(/\s+/)
    .filter(Boolean),
);

function stem(w: string): string {
  let s = w.toLowerCase().replace(/['’]s$/, '').replace(/[.'’]/g, '');
  if (s.length > 4 && s.endsWith('ies')) s = s.slice(0, -3) + 'y';
  else if (s.length > 4 && /(ss|ch|sh|x|z)es$/.test(s)) s = s.slice(0, -2);
  else if (s.length > 4 && s.endsWith('s') && !s.endsWith('ss') && !s.endsWith('us')) s = s.slice(0, -1);
  return s;
}

const WORD_RE = /[\p{L}\p{N}][\p{L}\p{N}'’.&-]*/gu;

function words(text: string): string[] {
  return (text.match(WORD_RE) ?? []).map((w) => w.replace(/[.\-'’]+$/, '')).filter(Boolean);
}

/** Headlines in Title Case can't tell names from ordinary words by capitals. */
function isTitleCase(title: string): boolean {
  const ws = words(title).filter((w) => w.length > 3);
  if (ws.length < 4) return false;
  return ws.filter((w) => /^\p{Lu}/u.test(w)).length / ws.length > 0.6;
}

// ---------- Fetching ----------

interface RawArticle extends StoryArticle {
  topic: string; // topic name for topic-feed articles, '' for global feeds
  tokens: Set<string>;
}

/** Google News results end in " - Outlet". */
const stripOutlet = (title: string) => title.replace(/\s+[-–|]\s+[^-–|]{2,40}$/, '').trim();

async function gather(req: StoryRequest, fresh: boolean) {
  const topicFeeds = (req.topicFeeds ?? []).slice(0, 60);
  const jobs = [
    ...GLOBAL_FEEDS.map((f) => ({ ...f, topic: '' })),
    ...topicFeeds.map((f) => ({ name: f.name, url: f.url, region: '', country: '', front: false, plainAgent: false, topic: f.topic })),
  ];
  if (fresh) jobs.forEach((j) => feedCache.delete(j.url));
  const results: FeedResult[] = await mapLimit(jobs, 8, (j) => fetchFeed(j.url, { plainAgent: j.plainAgent }));
  const now = Date.now();
  const cutoff = now - CLUSTER.windowHours * 3_600_000;
  const seen = new Set<string>();
  const articles: RawArticle[] = [];
  const failed: { name: string; error: string }[] = [];
  jobs.forEach((j, i) => {
    const r = results[i];
    if (!r.ok) {
      failed.push({ name: j.name, error: r.error ?? 'Failed' });
      return;
    }
    r.items.forEach((it, rank) => {
      const at = it.publishedAt ?? now;
      if (at < cutoff || at > now + 3_600_000) return;
      const title = j.url.includes('news.google.com') ? stripOutlet(it.title) : it.title;
      const key = it.link.split('?')[0] + '|' + title.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      articles.push({
        title,
        link: it.link,
        source: j.name,
        region: j.region,
        country: j.country,
        publishedAt: at,
        summary: it.summary,
        topHeadline: j.front && rank < SCALE.topHeadlineRank,
        topic: j.topic,
        tokens: new Set(),
      });
    });
  });
  return { articles, failed, checked: jobs.length };
}

// ---------- Clustering ----------

interface Vocab {
  idf: Map<string, number>;
  isName: (t: string) => boolean;
  surface: Map<string, string>; // stem -> most common written form
}

function buildVocab(articles: RawArticle[]): Vocab {
  // A word counts as a name if, in sentence-case text, it's capitalized mid-sentence more often than not.
  const cap = new Map<string, number>();
  const low = new Map<string, number>();
  const forms = new Map<string, Map<string, number>>();
  for (const a of articles) {
    for (const text of [a.title, a.summary]) {
      if (!text) continue;
      const titleCase = text === a.title && isTitleCase(text);
      words(text).forEach((w, i) => {
        const s = stem(w);
        if (!s || STOP.has(s) || s.length < 2) return;
        const f = forms.get(s) ?? new Map<string, number>();
        f.set(w, (f.get(w) ?? 0) + 1);
        forms.set(s, f);
        if (titleCase || i === 0) return;
        if (/^\p{Lu}/u.test(w)) cap.set(s, (cap.get(s) ?? 0) + 1);
        else low.set(s, (low.get(s) ?? 0) + 1);
      });
    }
  }
  for (const a of articles) {
    a.tokens = new Set(
      words(a.title)
        .map(stem)
        .filter((s) => s.length > 1 && !STOP.has(s) && !/^\d+$/.test(s)),
    );
  }
  const df = new Map<string, number>();
  for (const a of articles) for (const t of a.tokens) df.set(t, (df.get(t) ?? 0) + 1);
  const n = Math.max(articles.length, 1);
  const idf = new Map<string, number>();
  for (const [t, d] of df) idf.set(t, Math.log(1 + n / d));
  const surface = new Map<string, string>();
  for (const [s, f] of forms) surface.set(s, [...f.entries()].sort((a, b) => b[1] - a[1])[0][0]);
  return {
    idf,
    surface,
    isName: (t) => (cap.get(t) ?? 0) > (low.get(t) ?? 0),
  };
}

function similarity(a: RawArticle, b: RawArticle, v: Vocab): number {
  let shared = 0;
  let names = 0;
  let sw = 0;
  const w = (t: string) => (v.idf.get(t) ?? 0) * (v.isName(t) ? 1.5 : 1);
  for (const t of a.tokens) {
    if (b.tokens.has(t)) {
      shared++;
      sw += w(t);
      if (v.isName(t)) names++;
    }
  }
  const sharedName = names > 0;
  if (shared < CLUSTER.minShared || !sharedName) return 0;
  let wa = 0;
  let wb = 0;
  for (const t of a.tokens) wa += w(t);
  for (const t of b.tokens) wb += w(t);
  const sim = sw / Math.max(1e-9, Math.min(wa, wb));
  // Two shared names and nothing else ("House of Representatives") is a weak sign of the same event.
  if (shared <= 2 && names === shared && sim < CLUSTER.namesOnlySimilarity) return sim * 0.5;
  return sim;
}

/** The words most of a group's headlines share: its "core". */
function core(g: RawArticle[], v: Vocab): Set<string> {
  const count = new Map<string, number>();
  for (const a of g) for (const t of a.tokens) count.set(t, (count.get(t) ?? 0) + 1);
  const min = Math.max(2, Math.ceil(g.length * CLUSTER.coreShare));
  return new Set([...count.entries()].filter(([t, c]) => c >= min && (v.idf.get(t) ?? 0) > 1).map(([t]) => t));
}

/** Two groups tell the same story if their cores mostly overlap (3+ shared words, or 2 with a name). */
function sameCore(A: RawArticle[], B: RawArticle[], v: Vocab): boolean {
  if (A.length < 2 || B.length < 2) return false;
  const a = core(A, v);
  const b = core(B, v);
  if (!a.size || !b.size) return false;
  const shared = [...a].filter((t) => b.has(t));
  const enough = shared.length >= 3 || (shared.length >= 2 && shared.some((t) => v.isName(t)));
  return enough && shared.length / Math.min(a.size, b.size) >= 0.5;
}

/**
 * Group articles about the same event. An article joins a group only if it closely matches a good
 * share of the group's articles (not just one), so loosely related stories don't chain together.
 * A second pass merges groups whose articles match each other widely.
 */
function cluster(articles: RawArticle[], v: Vocab): RawArticle[][] {
  const T = CLUSTER.similarity;
  const sorted = [...articles].sort((a, b) => a.publishedAt - b.publishedAt);
  const groups: RawArticle[][] = [];
  for (const a of sorted) {
    let best: RawArticle[] | null = null;
    let bestScore = 0;
    for (const g of groups) {
      let hits = 0;
      let sum = 0;
      for (const m of g) {
        const x = similarity(a, m, v);
        sum += x;
        if (x >= T) hits++;
      }
      if (!hits) continue;
      const share = hits / g.length;
      if (share < CLUSTER.joinShare) continue;
      const score = share + sum / g.length;
      if (score > bestScore) {
        bestScore = score;
        best = g;
      }
    }
    if (best) best.push(a);
    else groups.push([a]);
  }
  // Merge groups that are clearly the same story told in different words.
  let merged = true;
  while (merged) {
    merged = false;
    outer: for (let i = 0; i < groups.length; i++) {
      for (let j = i + 1; j < groups.length; j++) {
        const A = groups[i];
        const B = groups[j];
        if (A.length < 2 && B.length < 2) continue;
        let hits = 0;
        for (const a of A) for (const b of B) if (similarity(a, b, v) >= T) hits++;
        if (hits / (A.length * B.length) >= CLUSTER.mergeShare || sameCore(A, B, v)) {
          groups[i] = [...A, ...B];
          groups.splice(j, 1);
          merged = true;
          break outer;
        }
      }
    }
  }
  return groups;
}

// ---------- GDELT ----------

const gdeltCache = new Map<string, { at: number; data: GdeltCoverage }>();
let gdeltLast = 0;
let gdeltBlockedUntil = 0;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The 2–3 most telling names in a story, for a GDELT search. */
function gdeltQuery(group: RawArticle[], v: Vocab): string {
  const count = new Map<string, number>();
  for (const a of group) for (const t of a.tokens) if (v.isName(t) && t.length >= 3) count.set(t, (count.get(t) ?? 0) + 1);
  const best = [...count.entries()]
    .filter(([, c]) => c >= Math.min(2, group.length))
    .sort((a, b) => b[1] * (v.idf.get(b[0]) ?? 0) - a[1] * (v.idf.get(a[0]) ?? 0))
    .slice(0, 3)
    .map(([t]) => v.surface.get(t) ?? t)
    .map((w) => w.replace(/[^\p{L}\p{N}-]/gu, ''))
    .filter((w) => w.length >= 3);
  return best.join(' ');
}

const parseSeen = (s: string) =>
  Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8), +s.slice(9, 11), +s.slice(11, 13), +s.slice(13, 15) || 0);

/** GDELT sometimes answers "one request every 5 seconds" even when we waited: wait longer and try once more. */
async function gdeltCoverage(query: string): Promise<GdeltCoverage> {
  try {
    return await gdeltOnce(query);
  } catch (e) {
    if (!/rate-limit/i.test((e as Error).message) || gdeltRetried) throw e;
    gdeltRetried = true;
    gdeltBlockedUntil = 0;
    await sleep(GDELT.spacingMs * 2);
    return gdeltOnce(query);
  } finally {
    gdeltRetried = false;
  }
}
let gdeltRetried = false;

async function gdeltOnce(query: string): Promise<GdeltCoverage> {
  const hit = gdeltCache.get(query);
  if (hit && Date.now() - hit.at < 60 * 60_000) return hit.data;
  if (Date.now() < gdeltBlockedUntil) throw new Error('GDELT is rate-limiting requests; trying again later.');
  const wait = gdeltLast + GDELT.spacingMs - Date.now();
  if (wait > 0) await sleep(wait);
  gdeltLast = Date.now();
  // Plain http: GDELT's https endpoint often takes >10 s just to connect. Nothing private is sent.
  const url =
    'http://api.gdeltproject.org/api/v2/doc/doc?mode=artlist&format=json&maxrecords=250&sort=datedesc&timespan=36h&query=' +
    encodeURIComponent(query);
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), GDELT.timeoutMs);
  try {
    const res = await fetch(url, { signal: ac.signal, headers: { 'User-Agent': 'CarpeDiem/1.0 (personal news app)' } });
    const text = await res.text();
    if (res.status === 429 || /limit requests/i.test(text.slice(0, 200))) {
      gdeltBlockedUntil = Date.now() + 10 * 60_000;
      throw new Error('GDELT is rate-limiting requests from this network right now.');
    }
    if (!res.ok) throw new Error(`GDELT HTTP ${res.status}`);
    let json: { articles?: { domain?: string; sourcecountry?: string; language?: string; seendate?: string }[] };
    try {
      json = JSON.parse(text);
    } catch {
      throw new Error(`GDELT: ${text.slice(0, 120)}`);
    }
    const arts = json.articles ?? [];
    const now = Date.now();
    const age = (a: { seendate?: string }) => now - parseSeen(a.seendate ?? '');
    const data: GdeltCoverage = {
      query,
      articles: arts.length,
      sites: new Set(arts.map((a) => a.domain)).size,
      countries: new Set(arts.map((a) => a.sourcecountry).filter(Boolean)).size,
      languages: new Set(arts.map((a) => a.language).filter(Boolean)).size,
      last12h: arts.filter((a) => age(a) < 12 * 3_600_000).length,
      prev12h: arts.filter((a) => age(a) >= 12 * 3_600_000 && age(a) < 24 * 3_600_000).length,
    };
    gdeltCache.set(query, { at: Date.now(), data });
    return data;
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw new Error('GDELT timed out.');
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

// ---------- Scoring ----------

const clamp = (x: number) => Math.max(0, Math.min(1, x));

function hash(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

function topicMatches(group: RawArticle[], topics: { name: string; include: string[] }[]): string[] {
  const text = group.map((a) => `${a.title} ${a.summary}`).join(' \n ');
  const out = new Set(group.map((a) => a.topic).filter(Boolean));
  for (const t of topics) {
    const kws = [...(TOPIC_KEYWORDS[t.name] ?? []), ...t.include, t.name];
    const hit = kws.some((k) => {
      const esc = k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      // Short all-caps keywords (AI, EV, IPO) must match in capitals.
      return k.length <= 3 && k === k.toUpperCase() ? new RegExp(`\\b${esc}\\b`).test(text) : new RegExp(`\\b${esc}\\b`, 'i').test(text);
    });
    if (hit) out.add(t.name);
  }
  return [...out];
}

function factorsFor(group: RawArticle[], topics: string[], gdelt: GdeltCoverage | undefined, now: number) {
  const outlets = new Set(group.map((a) => a.source));
  const regions = new Set(group.map((a) => a.region).filter(Boolean));
  const topOutlets = new Set(group.filter((a) => a.topHeadline).map((a) => a.source));
  const recent = group.filter((a) => now - a.publishedAt < SCALE.recentHours * 3_600_000).length / group.length;
  const text = group.map((a) => `${a.title} ${a.summary}`).join(' \n ');
  const reactionKinds = Object.values(REACTION_PATTERNS).filter((re) => re.test(text)).length;

  const feedOutlets = clamp(outlets.size / SCALE.outletsFull);
  const regionPart = clamp(regions.size / SCALE.regionsFull);
  const f: Record<FactorName, number> = {
    outlets: gdelt ? 0.6 * feedOutlets + 0.4 * clamp(Math.log1p(gdelt.sites) / Math.log1p(SCALE.gdeltSitesFull)) : feedOutlets,
    spread: gdelt
      ? 0.5 * regionPart + 0.3 * clamp(gdelt.countries / SCALE.gdeltCountriesFull) + 0.2 * clamp(gdelt.languages / SCALE.gdeltLanguagesFull)
      : regionPart,
    topHeadlines: clamp(topOutlets.size / SCALE.topHeadlinesFull),
    velocity: gdelt ? 0.5 * recent + 0.5 * clamp(gdelt.last12h / Math.max(1, gdelt.prev12h) / 2) : recent,
    reactions: clamp(reactionKinds / SCALE.reactionKindsFull),
    topicBonus: topics.length ? 1 : 0,
  };
  const total = (Object.keys(WEIGHTS) as FactorName[]).reduce((s, k) => s + WEIGHTS[k] * f[k], 0);
  return { factors: f, score: Math.round(total * 1000) / 10 };
}

/** One article per outlet, taking regions in turn, so the list shows different perspectives. */
function diverse(group: RawArticle[], max = 10): StoryArticle[] {
  const byOutlet = new Map<string, RawArticle>();
  for (const a of [...group].sort((x, y) => Number(y.topHeadline) - Number(x.topHeadline) || y.summary.length - x.summary.length)) {
    if (!byOutlet.has(a.source)) byOutlet.set(a.source, a);
  }
  const byRegion = new Map<string, RawArticle[]>();
  for (const a of byOutlet.values()) byRegion.set(a.region || 'Your topics', [...(byRegion.get(a.region || 'Your topics') ?? []), a]);
  const out: RawArticle[] = [];
  while (out.length < max && [...byRegion.values()].some((l) => l.length)) {
    for (const l of byRegion.values()) if (l.length && out.length < max) out.push(l.shift()!);
  }
  return out.map(strip);
}

function strip(a: RawArticle): StoryArticle {
  return {
    title: a.title,
    link: a.link,
    source: a.source,
    region: a.region,
    country: a.country,
    publishedAt: a.publishedAt,
    summary: a.summary,
    topHeadline: a.topHeadline,
  };
}

/** The widely known outlets you named (the first twelve global feeds) make the best "Read" link. */
const MAJOR = new Set(GLOBAL_FEEDS.slice(0, 12).map((f) => f.name));

/** The best article to read: a front-page item from an outlet's own site, with a summary. */
function pickLead(group: RawArticle[]): RawArticle {
  const q = (a: RawArticle) => (MAJOR.has(a.source) ? 1.5 : 0) + (a.topHeadline ? 2 : 0) + (a.summary.length > 60 ? 1 : 0) + (a.link.includes('news.google.com') ? 0 : 1.5) + (a.region ? 0.5 : 0);
  return [...group].sort((a, b) => q(b) - q(a) || a.publishedAt - b.publishedAt)[0];
}

// ---------- Claude check ----------

const AiSchema = z.object({
  stories: z.array(
    z.object({
      candidate: z.number().int().describe('The candidate number, 1–5.'),
      sameEvent: z.boolean().describe('True if most of its articles are about one and the same event.'),
      unrelatedArticles: z.array(z.number().int()).describe('Article numbers in this candidate that are about something else.'),
      headline: z.string().describe('A short, neutral headline for the event (at most 14 words).'),
      summary: z.string().describe('2–3 neutral sentences: what happened, where and when.'),
      whyItMatters: z.string().describe('1–2 sentences on why this matters globally.'),
      reactions: z.string().describe('Who has responded and how, only as reported in these articles; or that none are reported yet.'),
    }),
  ),
  ranking: z.array(z.number().int()).describe('Candidate numbers from most to least globally significant.'),
});

const AI_SYSTEM = `You help choose one "Story of the Day" for a personal news app: the single news event of the last day or so with the greatest global significance.

You get up to 5 candidate stories. Each is a group of headlines that an automatic system thinks are about the same event, with the outlet and its region for each.

For each candidate:
- Check the grouping: say whether most headlines describe the same event, and list the numbers of any headlines that are about something else.
- Write a short neutral headline, a 2–3 sentence summary, "why it matters" (1–2 sentences), and "reactions so far": who responded and how.

Then rank the candidates by global significance: how many people and countries are affected, how consequential and lasting it is, and how widely it is being covered across regions. Prefer substantive events over celebrity, sport or entertainment news unless they truly dominate worldwide coverage.

Rules:
- Use only what the headlines say. Do not add facts, numbers, names, causes or outcomes that aren't in them, and don't speculate. If something is unclear, leave it out or say it is unclear.
- For reactions, mention only responses that the headlines report. If none are reported, say "No reactions reported in this coverage yet."
- Write neutrally. Don't take sides on political or contested stories, don't use loaded words, and attribute claims ("X said", "according to Y") instead of stating them as fact.
- Plain English, short sentences.`;

async function aiCheck(stories: RankedStory[], groups: Map<string, RawArticle[]>, key: string) {
  const client = new Anthropic({ apiKey: key });
  const now = Date.now();
  const lines = stories.map((s, i) => {
    const arts = (groups.get(s.key) ?? []).slice(0, 14);
    return [
      `Candidate ${i + 1} (${s.outlets.length} outlets, regions: ${s.regions.join(', ') || 'n/a'})`,
      ...arts.map((a, j) => `  [${j + 1}] ${a.title} — ${a.source}${a.region ? ` (${a.region})` : ''}, ${Math.max(0, Math.round((now - a.publishedAt) / 3_600_000))}h ago`),
    ].join('\n');
  });
  const msg = await client.beta.messages.parse({
    model: MODEL,
    max_tokens: 12000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    thinking: { type: 'adaptive' },
    output_config: { effort: 'medium', format: betaZodOutputFormat(AiSchema) },
    system: AI_SYSTEM,
    messages: [{ role: 'user', content: `Here are today's candidates:\n\n${lines.join('\n\n')}` }],
  });
  if (msg.stop_reason === 'refusal') throw new Error('Claude declined this request.');
  if (!msg.parsed_output) throw new Error('Claude’s answer couldn’t be read.');
  return { out: msg.parsed_output, model: msg.model };
}

// ---------- Pipeline ----------

const responseCache = new Map<string, { at: number; data: StoryResponse }>();
const inflight = new Map<string, Promise<StoryResponse>>();

async function rank(req: StoryRequest, allowAi: boolean): Promise<StoryResponse> {
  const now = Date.now();
  const { articles, failed, checked } = await gather(req, Boolean(req.fresh));
  if (articles.length === 0) throw new Error('Couldn’t reach any news feeds. Check your connection and try again.');
  const vocab = buildVocab(articles);
  const groups = cluster(articles, vocab).filter((g) => new Set(g.map((a) => a.source)).size >= CLUSTER.minOutlets);
  const topics = req.topics ?? [];

  const build = (g: RawArticle[], gd?: GdeltCoverage): RankedStory => {
    const lead = pickLead(g);
    const tps = topicMatches(g, topics);
    const { factors, score } = factorsFor(g, tps, gd, now);
    return {
      key: hash(lead.link),
      headline: lead.title,
      lead: strip(lead),
      coverage: diverse(g),
      articleCount: g.length,
      outlets: [...new Set(g.map((a) => a.source))],
      regions: [...new Set(g.map((a) => a.region).filter(Boolean))],
      countries: [...new Set(g.map((a) => a.country).filter(Boolean))],
      topics: tps,
      brokeAt: Math.min(...g.map((a) => a.publishedAt)),
      gdelt: gd,
      score,
      factors,
      summary: lead.summary,
      ai: false,
    };
  };

  let ranked = groups.map((g) => ({ g, s: build(g) })).sort((a, b) => b.s.score - a.s.score);

  // Worldwide coverage from GDELT for the best few (it allows one request every 5 seconds).
  let gdeltUsed = false;
  let gdeltNote: string | undefined;
  let gdeltChecked = 0;
  if (GDELT.enabled) {
    for (const r of ranked.slice(0, GDELT.checkTop)) {
      const q = gdeltQuery(r.g, vocab);
      if (!q) continue;
      try {
        const gd = await gdeltCoverage(q);
        gdeltChecked++;
        if (gd.articles > 0) {
          r.s = build(r.g, gd);
          gdeltUsed = true;
        }
      } catch (e) {
        gdeltNote = (e as Error).message;
        if (/rate-limit/i.test(gdeltNote)) break;
      }
    }
    ranked.sort((a, b) => b.s.score - a.s.score);
  }

  ranked = ranked.slice(0, 10);
  const stories = ranked.map((r) => r.s);
  const groupByKey = new Map(ranked.map((r) => [r.s.key, r.g]));

  // Optional Claude check of the top 5.
  const ai: StoryResponse['ai'] = { used: false };
  const key = allowAi && req.ai !== false ? apiKey() : undefined;
  if (key && stories.length) {
    try {
      const top = stories.slice(0, 5);
      const { out, model } = await aiCheck(top, groupByKey, key);
      for (const r of out.stories) {
        const s = top[r.candidate - 1];
        if (!s) continue;
        const arts = (groupByKey.get(s.key) ?? []).slice(0, 14);
        const drop = new Set(r.unrelatedArticles.map((n) => arts[n - 1]?.link).filter(Boolean));
        if (drop.size) s.coverage = s.coverage.filter((a) => !drop.has(a.link));
        if (!r.sameEvent) s.score = Math.round(s.score * 0.5 * 10) / 10; // a mixed bag isn't one story
        Object.assign(s, { headline: r.headline || s.headline, summary: r.summary, whyItMatters: r.whyItMatters, reactions: r.reactions, ai: true });
      }
      // Claude's ranking decides the order of the top 5. A candidate that turned out to be a mix of
      // different events goes to the back of those five.
      const ranked5 = [...out.ranking.map((n) => top[n - 1]).filter(Boolean), ...top];
      const order = [...new Set(ranked5)];
      const mixed = new Set(out.stories.filter((r) => !r.sameEvent).map((r) => top[r.candidate - 1]));
      stories.splice(0, top.length, ...order.filter((s) => !mixed.has(s)), ...order.filter((s) => mixed.has(s)));
      ai.used = true;
      ai.model = model;
    } catch (e) {
      ai.note = (e as Error).message;
    }
  } else if (!apiKey()) {
    ai.note = 'No ANTHROPIC_API_KEY in .env: ranked by score alone.';
  }

  const res: StoryResponse = {
    generatedAt: now,
    stories,
    ai,
    gdelt: { used: gdeltUsed, checked: gdeltChecked, note: gdeltNote },
    feeds: { checked, ok: checked - failed.length, failed },
  };
  logTop(res);
  return res;
}

/** Print the top 5 and their scores to the terminal running the dev server. */
function logTop(res: StoryResponse) {
  const pct = (x: number) => Math.round(x * 100);
  console.log(
    `\n[story] ${new Date(res.generatedAt).toLocaleTimeString()} · ${res.feeds.ok}/${res.feeds.checked} feeds · GDELT ${res.gdelt.used ? 'on' : `off${res.gdelt.note ? ` (${res.gdelt.note})` : ''}`} · Claude ${res.ai.used ? 'on' : `off${res.ai.note ? ` (${res.ai.note})` : ''}`}`,
  );
  res.stories.slice(0, 5).forEach((s, i) => {
    const f = s.factors;
    console.log(
      `  ${i + 1}. ${s.score.toFixed(1).padStart(5)}  ${s.headline}\n` +
        `      ${s.outlets.length} outlets, ${s.regions.length} regions, ${s.articleCount} articles` +
        (s.gdelt ? `, GDELT ${s.gdelt.sites} sites/${s.gdelt.countries} countries/${s.gdelt.languages} langs` : '') +
        ` | outlets ${pct(f.outlets)} spread ${pct(f.spread)} top ${pct(f.topHeadlines)} velocity ${pct(f.velocity)} reactions ${pct(f.reactions)} topic ${pct(f.topicBonus)}`,
    );
  });
}

const handler: Connect.NextHandleFunction = async (req, res) => {
  if (req.method !== 'POST') return send(res, 405, { error: 'Use POST' });
  let body: StoryRequest;
  try {
    body = JSON.parse((await readBody(req, 200_000)) || '{}');
  } catch {
    return send(res, 400, { error: 'Bad request body.' });
  }
  // Only this computer may spend your API credits (the dev server is also reachable on your LAN).
  const allowAi = isLocal(req);
  const cacheKey = JSON.stringify([body.topicFeeds ?? [], body.topics ?? [], allowAi && body.ai !== false]);
  const hit = responseCache.get(cacheKey);
  if (!body.fresh && hit && Date.now() - hit.at < CACHE_MINUTES * 60_000) return send(res, 200, hit.data);
  try {
    let p = inflight.get(cacheKey);
    if (!p) {
      p = rank(body, allowAi).finally(() => inflight.delete(cacheKey));
      inflight.set(cacheKey, p);
    }
    const data = await p;
    responseCache.set(cacheKey, { at: Date.now(), data });
    send(res, 200, data);
  } catch (e) {
    send(res, 502, { error: (e as Error).message });
  }
};

export function storyPlugin(): Plugin {
  return {
    name: 'carpe-diem-story-of-the-day',
    configureServer(server) {
      server.middlewares.use('/api/story', handler);
    },
    configurePreviewServer(server) {
      server.middlewares.use('/api/story', handler);
    },
  };
}

/** For tuning the clustering from a script (see README → Story of the Day → Tuning). */
export const __internals = { gather, buildVocab, cluster, similarity, core };
