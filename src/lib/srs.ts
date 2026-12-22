import { db, type WordProgress } from '../db';
import { addDays, todayISO } from './dates';

/** Days until the next review after each successful step. */
export const REVIEW_INTERVALS = [1, 3, 7, 14];

/** "Got it" on a word card: I know this word. */
export async function markGotIt(wordId: string) {
  const existing = await db.wordProgress.get(wordId);
  await db.wordProgress.put({
    wordId,
    status: 'known',
    stage: REVIEW_INTERVALS.length,
    lastReviewed: todayISO(),
    timesMissed: existing?.timesMissed ?? 0,
  });
}

/** "Got it" during a review session: advance one step (1 → 3 → 7 → 14 days → known). */
export async function passReview(wordId: string) {
  const today = todayISO();
  const existing = await db.wordProgress.get(wordId);
  if (!existing || existing.status === 'known') {
    await db.wordProgress.put({
      wordId,
      status: 'known',
      stage: REVIEW_INTERVALS.length,
      lastReviewed: today,
      timesMissed: existing?.timesMissed ?? 0,
    });
    return;
  }
  // Learning: move up one step. After the 14-day step it becomes known.
  const nextStage = existing.stage + 1;
  if (nextStage >= REVIEW_INTERVALS.length) {
    await db.wordProgress.put({
      ...existing,
      status: 'known',
      stage: REVIEW_INTERVALS.length,
      nextReview: undefined,
      lastReviewed: today,
    });
  } else {
    await db.wordProgress.put({
      ...existing,
      stage: nextStage,
      nextReview: addDays(today, REVIEW_INTERVALS[nextStage]),
      lastReviewed: today,
    });
  }
}

/** "Review again": schedule from the start (1 day). */
export async function markReviewAgain(wordId: string) {
  const today = todayISO();
  const existing = await db.wordProgress.get(wordId);
  const row: WordProgress = {
    wordId,
    status: 'learning',
    stage: 0,
    nextReview: addDays(today, REVIEW_INTERVALS[0]),
    lastReviewed: today,
    timesMissed: (existing?.timesMissed ?? 0) + 1,
  };
  await db.wordProgress.put(row);
}

export async function dueWords(today = todayISO()): Promise<WordProgress[]> {
  return db.wordProgress
    .where('nextReview')
    .belowOrEqual(today)
    .filter((p) => p.status === 'learning')
    .toArray();
}

export function describeProgress(p?: WordProgress): string {
  if (!p) return 'New';
  if (p.status === 'known') return 'Known';
  return `Review ${p.nextReview ?? ''} (step ${p.stage + 1}/${REVIEW_INTERVALS.length})`;
}
