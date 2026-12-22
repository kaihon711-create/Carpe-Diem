import { useLiveQuery } from 'dexie-react-hooks';
import {
  db,
  type Exercise,
  type ExerciseTarget,
  type ExerciseType,
  type RepEntry,
  type SessionSet,
  type WorkoutGroup,
  type WorkoutSession,
} from '../db';
import { useSetting } from './hooks';

// ---------- Units ----------
// Weights are always stored in pounds. The kg setting only changes what is shown and typed.

export type WeightUnit = 'lb' | 'kg';
const LB_PER_KG = 2.20462262;

export function useWeightUnit(): WeightUnit {
  return useSetting<WeightUnit>('workoutUnit', 'lb');
}

/** Pounds → a number in the chosen unit (kg rounded to 0.5, lbs to 0.5). */
export function toUnit(lb: number, unit: WeightUnit): number {
  const v = unit === 'kg' ? lb / LB_PER_KG : lb;
  return Math.round(v * 2) / 2;
}

/** A number typed in the chosen unit → pounds. */
export function fromUnit(v: number, unit: WeightUnit): number {
  return unit === 'kg' ? v * LB_PER_KG : v;
}

export const unitLabel = (unit: WeightUnit) => (unit === 'kg' ? 'kg' : 'lbs');

export function formatWeight(lb: number | undefined, unit: WeightUnit, mode: Exercise['weightMode']): string {
  if (lb === undefined || lb === null || mode === 'none') return '';
  return `${mode === 'added' ? '+' : ''}${toUnit(lb, unit)} ${unitLabel(unit)}`;
}

// ---------- Durations ----------

/** "1:15" → 75, "75" → 75, "1:02:03" → 3723. Returns NaN if it can't be read. */
export function parseDuration(s: string): number {
  const t = s.trim();
  if (!t) return NaN;
  if (!t.includes(':')) return Number(t);
  const parts = t.split(':').map(Number);
  if (parts.some((p) => !Number.isFinite(p) || p < 0)) return NaN;
  return parts.reduce((acc, p) => acc * 60 + p, 0);
}

/** 45 → "45 s", 75 → "1:15". */
export function formatDuration(sec: number | undefined): string {
  if (sec === undefined || !Number.isFinite(sec)) return '';
  const s = Math.round(sec);
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
}

// ---------- Descriptions ----------

export const TYPE_LABELS: Record<ExerciseType, string> = {
  counter: 'Daily rep counter',
  sets: 'Sets × reps',
  total: 'Total reps in a session',
  hold: 'Timed holds',
};

export function sideLabel(ex: Exercise): string {
  return ex.perSide ? ` each ${ex.perSide}` : '';
}

/** "3×3 at +70 lbs", "35 reps", "3 × 15 s each arm", or "" when there is no target. */
export function describeTarget(ex: Exercise, unit: WeightUnit, t: ExerciseTarget | null = ex.target): string {
  if (!t) return '';
  const side = sideLabel(ex);
  switch (ex.type) {
    case 'counter':
    case 'total':
      return t.total ? `${t.total} reps${side}` : '';
    case 'hold': {
      if (!t.seconds) return '';
      const sets = t.sets && t.sets > 1 ? `${t.sets} × ` : '';
      return `${sets}${formatDuration(t.seconds)}${side}`;
    }
    case 'sets': {
      if (!t.sets || !t.reps) return '';
      const w = formatWeight(t.weight, unit, ex.weightMode);
      return `${t.sets}×${t.reps}${side}${w ? ` at ${w}` : ''}`;
    }
  }
}

export function describeSession(ex: Exercise, s: WorkoutSession, unit: WeightUnit): string {
  const side = sideLabel(ex);
  if (ex.type === 'total') return `${s.total ?? 0} reps${side}`;
  if (ex.type === 'hold') return s.sets.map((x) => formatDuration(x.seconds)).join(', ') + side;
  // Group identical sets: "3×5 at 145 lbs, 1×4 at 145 lbs".
  const groups: { reps: number; weight?: number; n: number }[] = [];
  for (const x of s.sets) {
    const last = groups[groups.length - 1];
    if (last && last.reps === x.reps && last.weight === x.weight) last.n++;
    else groups.push({ reps: x.reps ?? 0, weight: x.weight, n: 1 });
  }
  return (
    groups
      .map((g) => {
        const w = formatWeight(g.weight, unit, ex.weightMode);
        return `${g.n}×${g.reps}${w ? ` at ${w}` : ''}`;
      })
      .join(', ') + side
  );
}

// ---------- Targets ----------

/** Did a session meet the target? undefined when there was no target to meet. */
export function hitTarget(ex: Exercise, s: Pick<WorkoutSession, 'sets' | 'total'>, t: ExerciseTarget | null): boolean | undefined {
  if (!t) return undefined;
  if (ex.type === 'total' || ex.type === 'counter') return t.total ? (s.total ?? 0) >= t.total : undefined;
  if (ex.type === 'hold') {
    if (!t.seconds) return undefined;
    return s.sets.filter((x) => (x.seconds ?? 0) >= t.seconds!).length >= (t.sets || 1);
  }
  if (!t.sets || !t.reps) return undefined;
  const good = s.sets.filter((x) => (x.reps ?? 0) >= t.reps! && (t.weight === undefined || (x.weight ?? 0) >= t.weight - 0.01));
  return good.length >= t.sets;
}

const roundTo = (v: number, step: number) => Math.round(v / step) * step;

/**
 * A sensible next target: +5 lbs (or +2.5 kg) for weighted sets, +1 rep for bodyweight sets and
 * session totals, +5 seconds for holds, +10% for the daily counter. Never lower than the current one.
 */
export function suggestNextTarget(ex: Exercise, unit: WeightUnit, result?: { total?: number; sets?: SessionSet[] }): ExerciseTarget | null {
  const t = ex.target;
  switch (ex.type) {
    case 'counter': {
      const base = Math.max(t?.total ?? 0, result?.total ?? 0);
      return { total: base > 0 ? Math.max(base + 1, roundTo(base * 1.1, 5)) : 10 };
    }
    case 'total': {
      // One more rep than the target, or what was actually done if that was more.
      if (!t?.total) return result?.total ? { total: result.total } : null;
      return { total: Math.max(t.total + 1, result?.total ?? 0) };
    }
    case 'hold': {
      // Five seconds more than the target, or the longest hold if that was more.
      const best = Math.max(0, ...(result?.sets ?? []).map((s) => s.seconds ?? 0));
      if (!t?.seconds) return best ? { sets: Math.max(1, result?.sets?.length ?? 1), seconds: Math.round(best) } : null;
      return { sets: t.sets ?? 1, seconds: Math.max(t.seconds + 5, Math.round(best)) };
    }
    case 'sets': {
      if (!t?.sets || !t.reps) {
        // No target yet: start from what was just done.
        const sets = result?.sets ?? [];
        if (sets.length === 0) return null;
        const reps = Math.min(...sets.map((s) => s.reps ?? 0));
        const weights = sets.map((s) => s.weight).filter((w): w is number => w !== undefined);
        return { sets: sets.length, reps, weight: weights.length ? Math.min(...weights) : undefined };
      }
      if (t.weight !== undefined && ex.weightMode !== 'none') {
        return { ...t, weight: unit === 'kg' ? fromUnit(toUnit(t.weight, 'kg') + 2.5, 'kg') : t.weight + 5 };
      }
      return { ...t, reps: t.reps + 1 };
    }
  }
}

// ---------- Default program ----------

type Seed = Omit<Exercise, 'id' | 'groupId' | 'order' | 'createdAt'>;
const ex = (name: string, type: ExerciseType, target: ExerciseTarget | null, extra: Partial<Seed> = {}): Seed => ({
  name,
  type,
  target,
  perSide: '',
  weightMode: 'none',
  notes: '',
  ...extra,
});

export const DEFAULT_WORKOUTS: { name: string; kind: WorkoutGroup['kind']; exercises: Seed[] }[] = [
  {
    name: 'Everyday',
    kind: 'counter',
    exercises: [
      ex('Push-ups', 'counter', { total: 400 }),
      ex('Pull-ups', 'counter', { total: 200 }),
      ex('Squats', 'counter', { total: 200 }),
      ex('Muscle-ups', 'counter', { total: 35 }),
    ],
  },
  {
    name: 'Pull',
    kind: 'log',
    exercises: [
      ex('Muscle-ups', 'total', { total: 35 }),
      ex('Banded high pull-ups', 'sets', { sets: 3, reps: 4 }, { notes: 'Heavy band' }),
      ex('Weighted pull-ups', 'sets', { sets: 3, reps: 3, weight: 70 }, { weightMode: 'added', notes: 'or 15 reps in a session - 19' }),
      ex('Face pulls / Rows', 'sets', { sets: 3, reps: 7 }),
      ex('Deadlifts', 'sets', null, { weightMode: 'load' }),
      ex('Hanging work / one-arm hangs', 'hold', { sets: 3, seconds: 15 }, { perSide: 'arm' }),
      ex('L-sit pull-ups', 'sets', null),
    ],
  },
  {
    name: 'Push',
    kind: 'log',
    exercises: [
      ex('Bent-arm handstand', 'hold', { sets: 1, seconds: 5 }),
      ex('Crow stand', 'hold', { sets: 1, seconds: 5 }),
      ex('Overhead press', 'sets', { sets: 5, reps: 4, weight: 85 }, { weightMode: 'load' }),
      ex('Wall handstand holds', 'hold', { sets: 1, seconds: 75 }),
      ex('Wall handstand push-ups', 'sets', { sets: 3, reps: 6 }),
      ex('Elevated pike push-ups', 'sets', { sets: 4, reps: 6 }),
      ex('Freestanding handstands', 'hold', null),
      ex('Weighted dips', 'sets', { sets: 4, reps: 3, weight: 90 }, { weightMode: 'added' }),
      ex('Flat bench', 'sets', { sets: 5, reps: 5, weight: 145 }, { weightMode: 'load' }),
    ],
  },
  {
    name: 'Legs',
    kind: 'log',
    exercises: [
      ex('Pistol squats', 'sets', { sets: 3, reps: 3, weight: 45 }, { perSide: 'leg', weightMode: 'added' }),
      ex('Squats', 'sets', { sets: 4, reps: 3, weight: 195 }, { weightMode: 'load' }),
      ex('Bulgarian split squats', 'sets', { sets: 4, reps: 4, weight: 80 }, { weightMode: 'load', notes: '80 lbs with dumbbells, or 165 lbs with a barbell' }),
      ex('Single-leg RDLs', 'sets', { sets: 3, reps: 7, weight: 70 }, { weightMode: 'load' }),
      ex('Calf raises', 'sets', { sets: 3, reps: 20, weight: 70 }, { weightMode: 'load' }),
      ex('Tibialis raises', 'sets', { sets: 3, reps: 30, weight: 15 }, { perSide: 'leg', weightMode: 'added' }),
    ],
  },
];

/** Set up the default groups and exercises the first time (and after importing an older backup). */
export async function ensureWorkouts(): Promise<void> {
  await db.transaction('rw', db.workoutGroups, db.exercises, async () => {
    if ((await db.workoutGroups.count()) > 0) return;
    const now = Date.now();
    for (const [gi, g] of DEFAULT_WORKOUTS.entries()) {
      const groupId = await db.workoutGroups.add({ name: g.name, kind: g.kind, order: gi, createdAt: now + gi });
      await db.exercises.bulkAdd(g.exercises.map((e, i) => ({ ...e, groupId, order: i, createdAt: now + i })));
    }
  });
}

// ---------- Queries ----------

export const useWorkoutGroups = () => useLiveQuery(() => db.workoutGroups.orderBy('order').toArray(), []);

export const useExercises = (groupId: number | undefined) =>
  useLiveQuery(
    () => (groupId === undefined ? [] : db.exercises.where('groupId').equals(groupId).sortBy('order')),
    [groupId],
  );

/** Daily totals for a counter movement, newest first: [{ date, total, target }]. */
export async function counterDays(exerciseId: number) {
  const entries = await db.repEntries.where('exerciseId').equals(exerciseId).sortBy('at');
  const byDate = new Map<string, { date: string; total: number; target?: number }>();
  for (const e of entries) {
    const d = byDate.get(e.date) ?? { date: e.date, total: 0 };
    d.total += e.reps;
    if (e.target !== undefined) d.target = e.target;
    byDate.set(e.date, d);
  }
  return [...byDate.values()].sort((a, b) => b.date.localeCompare(a.date));
}

/** The number plotted for a session: best set weight, total reps, or longest hold. */
export function sessionMetric(ex: Exercise, s: WorkoutSession): { value: number; label: string } {
  if (ex.type === 'total') return { value: s.total ?? 0, label: 'Total reps' };
  if (ex.type === 'hold') return { value: Math.max(0, ...s.sets.map((x) => x.seconds ?? 0)), label: 'Longest hold (s)' };
  const weights = s.sets.map((x) => x.weight).filter((w): w is number => w !== undefined);
  if (ex.weightMode !== 'none' && weights.length) return { value: Math.max(...weights), label: 'Best set weight' };
  return { value: s.sets.reduce((a, x) => a + (x.reps ?? 0), 0), label: 'Total reps' };
}

// ---------- Writes ----------

export async function addReps(ex: Exercise, date: string, reps: number) {
  if (!Number.isFinite(reps) || reps === 0) return;
  await db.repEntries.add({ exerciseId: ex.id!, date, reps: Math.round(reps), at: Date.now(), target: ex.target?.total });
}

export const updateRepEntry = (id: number, patch: Partial<Pick<RepEntry, 'reps'>>) => db.repEntries.update(id, patch);
export const deleteRepEntry = (id: number) => db.repEntries.delete(id);

export async function addExercise(groupId: number, data: Seed): Promise<number> {
  const last = await db.exercises.where('groupId').equals(groupId).sortBy('order');
  return db.exercises.add({ ...data, groupId, order: (last[last.length - 1]?.order ?? -1) + 1, createdAt: Date.now() });
}

/** Move an exercise one place up (-1) or down (+1) within its group. */
export async function moveExercise(id: number, dir: -1 | 1) {
  await db.transaction('rw', db.exercises, async () => {
    const e = await db.exercises.get(id);
    if (!e) return;
    const list = await db.exercises.where('groupId').equals(e.groupId).sortBy('order');
    const i = list.findIndex((x) => x.id === id);
    const j = i + dir;
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    await Promise.all(list.map((x, k) => db.exercises.update(x.id!, { order: k })));
  });
}

/** Move an exercise to another group (added at the end). */
export async function moveExerciseToGroup(id: number, groupId: number) {
  const last = await db.exercises.where('groupId').equals(groupId).sortBy('order');
  await db.exercises.update(id, { groupId, order: (last[last.length - 1]?.order ?? -1) + 1 });
}

/** Delete an exercise and everything logged for it. */
export async function deleteExercise(id: number) {
  await db.transaction('rw', db.exercises, db.repEntries, db.workoutSessions, async () => {
    await db.repEntries.where('exerciseId').equals(id).delete();
    await db.workoutSessions.where('exerciseId').equals(id).delete();
    await db.exercises.delete(id);
  });
}

export async function addWorkoutGroup(name: string, kind: WorkoutGroup['kind']): Promise<number> {
  const last = await db.workoutGroups.orderBy('order').last();
  return db.workoutGroups.add({ name: name.trim(), kind, order: (last?.order ?? -1) + 1, createdAt: Date.now() });
}

export const renameWorkoutGroup = (id: number, name: string) => db.workoutGroups.update(id, { name: name.trim() });

export async function moveWorkoutGroup(id: number, dir: -1 | 1) {
  await db.transaction('rw', db.workoutGroups, async () => {
    const list = await db.workoutGroups.orderBy('order').toArray();
    const i = list.findIndex((g) => g.id === id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    await Promise.all(list.map((g, k) => db.workoutGroups.update(g.id!, { order: k })));
  });
}

/**
 * Delete a group. Its exercises move to `moveTo` (a group of the same kind), or are deleted with their
 * history when moveTo is null. Refuses to delete the last group.
 */
export async function deleteWorkoutGroup(id: number, moveTo: number | null) {
  await db.transaction('rw', [db.workoutGroups, db.exercises, db.repEntries, db.workoutSessions], async () => {
    if ((await db.workoutGroups.count()) <= 1) throw new Error('You need at least one group.');
    const list = await db.exercises.where('groupId').equals(id).sortBy('order');
    if (moveTo !== null) {
      const dest = await db.exercises.where('groupId').equals(moveTo).sortBy('order');
      let next = (dest[dest.length - 1]?.order ?? -1) + 1;
      for (const e of list) await db.exercises.update(e.id!, { groupId: moveTo, order: next++ });
    } else {
      for (const e of list) {
        await db.repEntries.where('exerciseId').equals(e.id!).delete();
        await db.workoutSessions.where('exerciseId').equals(e.id!).delete();
        await db.exercises.delete(e.id!);
      }
    }
    await db.workoutGroups.delete(id);
    const rest = await db.workoutGroups.orderBy('order').toArray();
    await Promise.all(rest.map((g, k) => db.workoutGroups.update(g.id!, { order: k })));
  });
}
