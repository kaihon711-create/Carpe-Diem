import { useLiveQuery } from 'dexie-react-hooks';
import { db, type Briefing, type Story } from '../db';

export interface BriefingStatus {
  state: 'idle' | 'building' | 'error';
  message: string;
  at: number;
}

export function useBriefingStatus(): BriefingStatus | undefined {
  return useLiveQuery(async () => (await db.settings.get('briefingStatus'))?.value as BriefingStatus | undefined, []);
}

/** A briefing (by date, or the most recent one) with its stories resolved from the cache. */
export function useBriefing(date?: string) {
  return useLiveQuery(async () => {
    const b: Briefing | undefined = date
      ? await db.briefings.get(date)
      : await db.briefings.orderBy('date').last();
    if (!b) return { briefing: null, stories: new Map<string, Story>() };
    const ids = b.topics.flatMap((t) => t.storyIds);
    const rows = await db.stories.bulkGet(ids);
    const stories = new Map<string, Story>();
    rows.forEach((s) => s && stories.set(s.id, s));
    return { briefing: b, stories };
  }, [date]);
}

/** Which curation signals are active, per story / source, and which links are already saved. */
export function useCuration() {
  return useLiveQuery(async () => {
    const [signals, articles] = await Promise.all([db.signals.toArray(), db.articles.toArray()]);
    const hidden = new Set<string>();
    const more = new Set<string>();
    const less = new Set<string>();
    for (const s of signals) {
      if (s.kind === 'hide') hidden.add(s.storyId);
      if (s.kind === 'more') more.add(s.storyId);
      if (s.kind === 'less-source') less.add(s.storyId);
    }
    const lessSources = new Set(signals.filter((s) => s.kind === 'less-source').map((s) => s.source));
    const savedUrls = new Set(articles.map((a) => a.url));
    return { hidden, more, less, lessSources, savedUrls };
  }, []);
}

export type Curation = NonNullable<ReturnType<typeof useCuration>>;
