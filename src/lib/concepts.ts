import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, getSetting, setSetting, type ConceptDay, type ConceptStatus } from '../db';
import { CONCEPT_BY_ID, CONCEPTS, datesBack, legacyConceptForDate, type Concept } from './daily';
import { addDays } from './dates';

/** The first date that used the new concept bank. Earlier days are filled in from the old bank. */
const SINCE_KEY = 'conceptBankV2Since';

/** Resolve a saved day to a concept (new bank, or the stored snapshot for legacy days). */
export function conceptOfDay(day: ConceptDay | undefined): Concept | undefined {
  if (!day) return undefined;
  if (day.legacy) return { ...day.legacy, legacy: true };
  return CONCEPT_BY_ID.get(day.conceptId);
}

/**
 * Days before the upgrade had no saved assignment: their concept came from a fixed rotation.
 * Save those days (with a snapshot of the old concept) so the archive keeps showing what you saw.
 * Safe to call any number of times, and again after importing an older backup.
 */
export async function backfillLegacyConceptDays(today: string): Promise<void> {
  let since = await getSetting<string | null>(SINCE_KEY, null);
  if (!since) {
    since = today;
    await setSetting(SINCE_KEY, since);
  }
  const start = await getSetting<string | null>('startDate', null);
  if (!start || start >= since) return;
  const dates = datesBack(start, addDays(since, -1));
  const existing = new Set(await db.conceptDays.where('date').anyOf(dates).primaryKeys());
  const rows: ConceptDay[] = dates
    .filter((d) => !existing.has(d))
    .map((date) => {
      const c = legacyConceptForDate(date);
      return {
        date,
        conceptId: `legacy:${c.id}`,
        skipped: [],
        assignedAt: Date.now(),
        legacy: { id: c.id, title: c.title, field: c.field, explanation: c.explanation, whyItMatters: c.whyItMatters },
      };
    });
  if (rows.length) await db.conceptDays.bulkPut(rows);
}

/**
 * Choose the next concept: random among concepts never shown and not marked known,
 * avoiding the fields of the last two days so the same field doesn't come up three times running.
 * If every concept has been shown, fall back to the least recently shown one that isn't known.
 */
function chooseConcept(days: ConceptDay[], statuses: ConceptStatus[], exclude: Set<string>): string | null {
  const known = new Set(statuses.filter((s) => s.knownAt).map((s) => s.conceptId));
  const seen = new Set<string>();
  for (const d of days) {
    seen.add(d.conceptId);
    d.skipped.forEach((id) => seen.add(id));
  }
  const ok = (c: Concept) => !known.has(c.id) && !exclude.has(c.id);
  let pool = CONCEPTS.filter((c) => ok(c) && !seen.has(c.id));

  if (pool.length === 0) {
    // Everything has been shown: reuse the concept shown longest ago (still never a known one).
    const lastShown = new Map<string, string>();
    for (const d of [...days].sort((a, b) => a.date.localeCompare(b.date))) lastShown.set(d.conceptId, d.date);
    const reusable = CONCEPTS.filter(ok).sort((a, b) =>
      (lastShown.get(a.id) ?? '').localeCompare(lastShown.get(b.id) ?? ''),
    );
    return reusable[0]?.id ?? null;
  }

  const recentFields = [...days]
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 2)
    .map((d) => conceptOfDay(d)?.field)
    .filter(Boolean);
  const fresh = pool.filter((c) => !recentFields.includes(c.field));
  if (fresh.length) pool = fresh;
  return pool[Math.floor(Math.random() * pool.length)].id;
}

/** Make sure a date has a saved concept, picking one if needed. Returns the saved day. */
export async function ensureConceptDay(date: string): Promise<ConceptDay | undefined> {
  return db.transaction('rw', db.conceptDays, db.conceptStatus, async () => {
    const existing = await db.conceptDays.get(date);
    if (existing) return existing;
    const [days, statuses] = await Promise.all([db.conceptDays.toArray(), db.conceptStatus.toArray()]);
    const id = chooseConcept(days, statuses, new Set());
    if (!id) return undefined;
    const day: ConceptDay = { date, conceptId: id, skipped: [], assignedAt: Date.now() };
    await db.conceptDays.put(day);
    return day;
  });
}

async function patchStatus(conceptId: string, patch: Partial<ConceptStatus>) {
  const cur = (await db.conceptStatus.get(conceptId)) ?? { conceptId };
  const next: ConceptStatus = { ...cur, ...patch };
  // Drop cleared fields so the indexes stay accurate.
  for (const k of Object.keys(next) as (keyof ConceptStatus)[]) if (next[k] === undefined) delete next[k];
  await db.conceptStatus.put(next);
}

/** "I know this, show another": mark today's concept known and replace it with a new one. */
export async function skipConcept(date: string): Promise<void> {
  await db.transaction('rw', db.conceptDays, db.conceptStatus, async () => {
    const day = await db.conceptDays.get(date);
    if (!day || day.legacy) return;
    await patchStatus(day.conceptId, { knownAt: Date.now() });
    const [days, statuses] = await Promise.all([db.conceptDays.toArray(), db.conceptStatus.toArray()]);
    const others = days.filter((d) => d.date !== date);
    const exclude = new Set([day.conceptId, ...day.skipped]);
    const next = chooseConcept(others, statuses, exclude);
    if (!next) return; // nothing left: keep showing it (marked known)
    await db.conceptDays.put({ ...day, conceptId: next, skipped: [...day.skipped, day.conceptId], assignedAt: Date.now() });
  });
}

export const markKnown = (id: string, known: boolean) => patchStatus(id, { knownAt: known ? Date.now() : undefined });
export const markSaved = (id: string, saved: boolean) => patchStatus(id, { savedAt: saved ? Date.now() : undefined });
export const saveNotes = (id: string, notes: string) => patchStatus(id, { notes, notesUpdatedAt: Date.now() });

/**
 * Live concept of the day for a date; assigns one the first time the date is shown.
 * undefined while loading, null if there is nothing left to show (every concept marked known).
 */
export function useConceptOfDay(date: string) {
  const day = useLiveQuery(() => db.conceptDays.get(date), [date]);
  const [none, setNone] = useState(false);
  useEffect(() => {
    void ensureConceptDay(date).then((d) => setNone(!d));
  }, [date, day]);
  if (day) return { day, concept: conceptOfDay(day) };
  return none ? null : undefined;
}

export function useConceptStatus(id: string | undefined) {
  return useLiveQuery(() => (id ? db.conceptStatus.get(id) : undefined), [id]);
}
