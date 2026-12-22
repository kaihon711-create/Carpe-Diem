import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type FactDay, type FactStatus } from '../db';
import factsData from '../data/facts.json';

export interface Fact {
  id: string;
  fact: string;
  category: string;
  why?: string;
  source: { title: string; url: string };
}

export const FACTS = factsData as Fact[];
export const FACT_BY_ID = new Map(FACTS.map((f) => [f.id, f]));

/**
 * Choose a fact: random among facts never shown and not marked known, avoiding the category of the
 * previous day (and of anything skipped today) so the same topic never comes up twice in a row.
 * Once every fact has been shown, reuse the one shown longest ago (never a known one).
 */
function chooseFact(days: FactDay[], statuses: FactStatus[], date: string, exclude: Set<string>): string | null {
  const known = new Set(statuses.filter((s) => s.knownAt).map((s) => s.factId));
  const seen = new Set<string>();
  for (const d of days) {
    seen.add(d.factId);
    d.skipped.forEach((id) => seen.add(id));
  }
  const ok = (f: Fact) => !known.has(f.id) && !exclude.has(f.id);

  const prev = days.filter((d) => d.date < date).sort((a, b) => b.date.localeCompare(a.date))[0];
  const avoid = new Set<string>();
  const prevCat = prev && FACT_BY_ID.get(prev.factId)?.category;
  if (prevCat) avoid.add(prevCat);
  for (const id of exclude) {
    const c = FACT_BY_ID.get(id)?.category;
    if (c) avoid.add(c);
  }

  let pool = FACTS.filter((f) => ok(f) && !seen.has(f.id));
  if (pool.length === 0) {
    const lastShown = new Map<string, string>();
    for (const d of [...days].sort((a, b) => a.date.localeCompare(b.date))) lastShown.set(d.factId, d.date);
    pool = FACTS.filter(ok).sort((a, b) => (lastShown.get(a.id) ?? '').localeCompare(lastShown.get(b.id) ?? ''));
    const fresh = pool.filter((f) => !avoid.has(f.category));
    return (fresh[0] ?? pool[0])?.id ?? null;
  }
  // Prefer a different category from yesterday and from today's skipped facts; if that leaves nothing,
  // at least avoid yesterday's.
  const fresh = pool.filter((f) => !avoid.has(f.category));
  const notPrev = pool.filter((f) => f.category !== prevCat);
  pool = fresh.length ? fresh : notPrev.length ? notPrev : pool;
  return pool[Math.floor(Math.random() * pool.length)].id;
}

/** Make sure a date has a saved fact, picking one if needed. */
export async function ensureFactDay(date: string): Promise<FactDay | undefined> {
  return db.transaction('rw', db.factDays, db.factStatus, async () => {
    const existing = await db.factDays.get(date);
    if (existing) return existing;
    const [days, statuses] = await Promise.all([db.factDays.toArray(), db.factStatus.toArray()]);
    const id = chooseFact(days, statuses, date, new Set());
    if (!id) return undefined;
    const day: FactDay = { date, factId: id, skipped: [], assignedAt: Date.now() };
    await db.factDays.put(day);
    return day;
  });
}

async function patchStatus(factId: string, patch: Partial<FactStatus>) {
  const cur = (await db.factStatus.get(factId)) ?? { factId };
  const next: FactStatus = { ...cur, ...patch };
  for (const k of Object.keys(next) as (keyof FactStatus)[]) if (next[k] === undefined) delete next[k];
  await db.factStatus.put(next);
}

/** "I knew this, show another": mark today's fact known (never shown again) and pick a new unseen one. */
export async function skipFact(date: string): Promise<void> {
  await db.transaction('rw', db.factDays, db.factStatus, async () => {
    const day = await db.factDays.get(date);
    if (!day) return;
    await patchStatus(day.factId, { knownAt: Date.now() });
    const [days, statuses] = await Promise.all([db.factDays.toArray(), db.factStatus.toArray()]);
    const others = days.filter((d) => d.date !== date);
    const next = chooseFact(others, statuses, date, new Set([day.factId, ...day.skipped]));
    if (!next) return;
    await db.factDays.put({ ...day, factId: next, skipped: [...day.skipped, day.factId], assignedAt: Date.now() });
  });
}

export const markFactSaved = (id: string, saved: boolean) => patchStatus(id, { savedAt: saved ? Date.now() : undefined });

/** Live fact of the day; assigns one the first time a date is shown. undefined while loading, null if none left. */
export function useFactOfDay(date: string) {
  const day = useLiveQuery(() => db.factDays.get(date), [date]);
  const [none, setNone] = useState(false);
  useEffect(() => {
    void ensureFactDay(date).then((d) => setNone(!d));
  }, [date, day]);
  if (day) return { day, fact: FACT_BY_ID.get(day.factId) };
  return none ? null : undefined;
}

export function useFactStatus(id: string | undefined) {
  return useLiveQuery(() => (id ? db.factStatus.get(id) : undefined), [id]);
}
