import { useLiveQuery } from 'dexie-react-hooks';
import { db, type RankedStory, type StoryDay } from '../db';
import type { StoryResponse } from '../../server/storyPlugin';
import { todayISO } from './dates';

/**
 * Story of the Day: one globally significant story, picked once per day (with the morning
 * briefing), saved per date. The ranking happens in the local backend (server/storyPlugin.ts,
 * weights in server/storyConfig.ts); this file stores the pick and handles the buttons.
 */

/** How often to look for a story that is overtaking today's pick. */
const DEVELOPING_CHECK_MS = 2 * 3_600_000;
/** Another story is "developing" when it has this much more coverage (1.5 = 50% more). Mirrors server/storyConfig.ts. */
const DEVELOPING_FACTOR = 1.5;

export interface StoryStatus {
  state: 'idle' | 'picking' | 'error';
  message: string;
  at: number;
}

const setStatus = (state: StoryStatus['state'], message = '') =>
  db.settings.put({ key: 'storyStatus', value: { state, message, at: Date.now() } });

export function useStoryStatus(): StoryStatus | undefined {
  return useLiveQuery(async () => (await db.settings.get('storyStatus'))?.value as StoryStatus | undefined, []);
}

export function useStoryDay(date: string): StoryDay | null | undefined {
  return useLiveQuery(async () => (await db.storyDays.get(date)) ?? null, [date]);
}

export function currentStory(day: StoryDay): RankedStory | undefined {
  return day.stories.find((s) => s.key === day.currentKey) ?? day.stories[0];
}

/** Your topics and their feeds, so the backend can include them and give the small topic bonus. */
async function requestBody() {
  const topics = (await db.newsTopics.orderBy('order').toArray()).filter((t) => t.enabled);
  return {
    topicFeeds: topics.flatMap((t) => t.sources.map((s) => ({ url: s.url, name: s.name, topic: t.name }))),
    topics: topics.map((t) => ({ name: t.name, include: t.include })),
  };
}

async function fetchRanking(opts: { fresh: boolean; ai: boolean }): Promise<StoryResponse> {
  const res = await fetch('/api/story', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...(await requestBody()), ...opts }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) throw new Error(data?.error ?? `The story service answered ${res.status}.`);
  return data as StoryResponse;
}

/** Print the top 5 and their scores, so the ranking can be checked in the browser console too. */
function logRanking(r: StoryResponse, label: string) {
  const pct = (x: number) => Math.round(x * 100);
  console.groupCollapsed(`[Story of the Day] ${label}: top ${Math.min(5, r.stories.length)} of ${r.stories.length}`);
  r.stories.slice(0, 5).forEach((s, i) => {
    const f = s.factors;
    console.log(
      `${i + 1}. ${s.score.toFixed(1)}  ${s.headline}\n` +
        `   ${s.outlets.length} outlets, ${s.regions.length} regions` +
        (s.gdelt ? `, GDELT ${s.gdelt.sites} sites / ${s.gdelt.countries} countries` : '') +
        ` | outlets ${pct(f.outlets)} · spread ${pct(f.spread)} · top headlines ${pct(f.topHeadlines)} · velocity ${pct(f.velocity)} · reactions ${pct(f.reactions)} · topic ${pct(f.topicBonus)}`,
    );
  });
  console.log('Claude:', r.ai, '· GDELT:', r.gdelt, '· feeds:', r.feeds);
  console.groupEnd();
}

/** Keep what the page needs; coverage summaries are trimmed to keep the database small. */
function slim(s: RankedStory): RankedStory {
  return {
    ...s,
    lead: { ...s.lead, summary: s.lead.summary.slice(0, 400) },
    coverage: s.coverage.map((a) => ({ ...a, summary: a.summary.slice(0, 200) })),
  };
}

let picking: Promise<void> | null = null;

/** Pick today's story (or pick again, for the Refresh button). Never throws. */
export function pickStoryOfDay(opts: { fresh?: boolean } = {}): Promise<void> {
  if (!picking) {
    picking = doPick(opts.fresh ?? false).finally(() => {
      picking = null;
    });
  }
  return picking;
}

async function doPick(fresh: boolean) {
  const date = todayISO();
  await setStatus('picking');
  try {
    const r = await fetchRanking({ fresh, ai: true });
    logRanking(r, fresh ? 'refreshed' : 'picked');
    if (!r.stories.length) throw new Error('No story was covered widely enough yet. Try Refresh later.');
    const old = await db.storyDays.get(date);
    const dismissed = old?.dismissed ?? [];
    const stories = r.stories.map(slim);
    const first = stories.find((s) => !dismissed.some((k) => k === s.key || sameStory(s, old?.stories.find((o) => o.key === k)))) ?? stories[0];
    const day: StoryDay = {
      date,
      pickedAt: r.generatedAt,
      checkedAt: r.generatedAt,
      stories,
      currentKey: first.key,
      dismissed,
      ai: r.ai,
      gdelt: { used: r.gdelt.used, note: r.gdelt.note },
      feeds: r.feeds,
    };
    await db.storyDays.put(day);
    await setStatus('idle');
  } catch (e) {
    await setStatus('error', (e as Error).message || 'Couldn’t pick today’s story.');
  }
}

/** Run once per day with the briefing, and later in the day to look for developing stories. */
export async function ensureStoryOfDay() {
  const day = await db.storyDays.get(todayISO());
  if (!day) return pickStoryOfDay();
  const s = (await db.settings.get('storyStatus'))?.value as StoryStatus | undefined;
  if (s?.state === 'picking' && !picking) await setStatus('idle');
  if (Date.now() - day.checkedAt > DEVELOPING_CHECK_MS) await checkDeveloping();
}

/** Two rankings' entries are the same story if they share an article or most headline words. */
export function sameStory(a: RankedStory | undefined, b: RankedStory | undefined): boolean {
  if (!a || !b) return false;
  if (a.key === b.key) return true;
  const links = new Set([a.lead.link, ...a.coverage.map((x) => x.link)]);
  if ([b.lead.link, ...b.coverage.map((x) => x.link)].some((l) => links.has(l))) return true;
  const words = (t: string) => new Set(t.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? []);
  const wa = words(a.headline);
  const wb = words(b.headline);
  const shared = [...wa].filter((w) => wb.has(w)).length;
  return shared >= 3 && shared / Math.min(wa.size, wb.size) >= 0.6;
}

const coverageOf = (s: RankedStory, other?: RankedStory) =>
  s.gdelt && other?.gdelt ? s.gdelt.articles : s.outlets.length;

/**
 * Without replacing today's pick, see whether another story has clearly overtaken it
 * (50%+ more coverage). If so, it's shown as a "Developing" line under the banner.
 */
async function checkDeveloping() {
  const date = todayISO();
  try {
    await db.storyDays.update(date, { checkedAt: Date.now() }); // don't retry on every page view if it fails
    const r = await fetchRanking({ fresh: true, ai: false });
    logRanking(r, 'developing check');
    const day = await db.storyDays.get(date);
    if (!day) return;
    const cur = currentStory(day);
    const now = r.stories.find((s) => sameStory(s, cur)) ?? cur;
    const rival = r.stories.find((s) => !sameStory(s, cur) && !day.dismissed.includes(s.key) && !day.stories.some((o) => day.dismissed.includes(o.key) && sameStory(o, s)));
    const overtakes = rival && now && coverageOf(rival, now) >= DEVELOPING_FACTOR * coverageOf(now, rival) && rival.score > now.score;
    await db.storyDays.update(date, {
      checkedAt: Date.now(),
      developing: overtakes
        ? { headline: rival.headline, link: rival.lead.link, source: rival.lead.source, outlets: rival.outlets.length, at: Date.now() }
        : undefined,
    });
  } catch (e) {
    console.warn('[Story of the Day] developing check failed:', (e as Error).message);
  }
}

/** "Not significant to me, show next": swap in the next-ranked story you haven't passed over. */
export async function showNextStory(date: string): Promise<boolean> {
  const day = await db.storyDays.get(date);
  if (!day) return false;
  const dismissed = [...new Set([...day.dismissed, day.currentKey])];
  const next = day.stories.find((s) => !dismissed.includes(s.key));
  if (!next) return false;
  await db.storyDays.update(date, { dismissed, currentKey: next.key });
  return true;
}

/** Undo all "show next" for a day: back to the top-ranked story. */
export async function resetStoryPick(date: string) {
  const day = await db.storyDays.get(date);
  if (!day) return;
  await db.storyDays.update(date, { dismissed: [], currentKey: day.stories[0].key });
}

/** Add the story to the News tracker (to read), with its summary as the note. */
export async function saveStoryOfDay(s: RankedStory, date: string) {
  const already = await db.articles.filter((a) => a.url === s.lead.link).first();
  if (already) return;
  await db.articles.add({
    title: s.headline,
    url: s.lead.link,
    source: s.lead.source,
    tags: ['story of the day'],
    date,
    status: 'to-read',
    rating: 0,
    notes: [s.summary, s.whyItMatters && `Why it matters: ${s.whyItMatters}`].filter(Boolean).join('\n\n'),
    createdAt: Date.now(),
  });
}
