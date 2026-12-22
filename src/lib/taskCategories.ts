import { useLiveQuery } from 'dexie-react-hooks';
import { db, type Task, type TaskCategory } from '../db';

/** Category colors. Each key maps to --cat-<key> in styles.css, set for both themes. */
export const TASK_COLORS = [
  { key: 'red', label: 'Red' },
  { key: 'orange', label: 'Orange' },
  { key: 'green', label: 'Green' },
  { key: 'teal', label: 'Teal' },
  { key: 'blue', label: 'Blue' },
  { key: 'purple', label: 'Purple' },
  { key: 'pink', label: 'Pink' },
  { key: 'gray', label: 'Gray' },
] as const;

export const DEFAULT_CATEGORIES: { name: string; color: string }[] = [
  { name: 'Daily', color: 'orange' },
  { name: 'Classes', color: 'blue' },
  { name: 'Creative', color: 'pink' },
  { name: 'Career', color: 'green' },
];

/** Old free-text categories that clearly belong to one of the default hubs. Anything else goes to Daily. */
const LEGACY_MAP: [RegExp, string][] = [
  [/\b(class|classes|school|study|studies|course|homework|lecture|exam|uni|university|college|lesson)/i, 'Classes'],
  [/\b(creative|art|arts|writing|write|music|design|draw|drawing|paint|photo|craft|project)/i, 'Creative'],
  [/\b(career|work|job|jobs|interview|resume|cv|networking|internship|office|business)/i, 'Career'],
  [/\b(daily|home|personal|health|errand|chores?|life|self)/i, 'Daily'],
];

function legacyTarget(text: string, cats: TaskCategory[]): number {
  const t = text.trim().toLowerCase();
  const byName = cats.find((c) => c.name.toLowerCase() === t);
  if (t && byName) return byName.id!;
  for (const [re, name] of LEGACY_MAP) {
    if (re.test(t)) {
      const c = cats.find((x) => x.name === name);
      if (c) return c.id!;
    }
  }
  return (cats.find((c) => c.name === 'Daily') ?? cats[0]).id!;
}

/**
 * Make sure category hubs exist and every task and recurring task belongs to one. Safe to run any
 * number of times (on start-up and after an import). Never deletes or edits anything but categoryId.
 */
export async function ensureTaskCategories(): Promise<void> {
  await db.transaction('rw', db.taskCategories, db.tasks, db.recurring, async () => {
    if ((await db.taskCategories.count()) === 0) {
      await db.taskCategories.bulkAdd(
        DEFAULT_CATEGORIES.map((c, i) => ({ ...c, order: i, createdAt: Date.now() + i })),
      );
    }
    const cats = await db.taskCategories.orderBy('order').toArray();
    const valid = new Set(cats.map((c) => c.id!));
    const fix = (x: { categoryId?: number }) => x.categoryId === undefined || !valid.has(x.categoryId);
    await db.tasks.filter(fix).modify((t: Task) => {
      t.categoryId = legacyTarget(t.category ?? '', cats);
    });
    await db.recurring.filter(fix).modify((r) => {
      r.categoryId = legacyTarget(r.category ?? '', cats);
    });
  });
}

export function useTaskCategories() {
  return useLiveQuery(() => db.taskCategories.orderBy('order').toArray(), []);
}

/** The category a task is shown under (the first hub if its own is missing). */
export function categoryOf(id: number | undefined, cats: TaskCategory[]): TaskCategory | undefined {
  return cats.find((c) => c.id === id) ?? cats[0];
}

export async function addTaskCategory(name: string, color: string): Promise<number> {
  const last = await db.taskCategories.orderBy('order').last();
  return db.taskCategories.add({ name: name.trim(), color, order: (last?.order ?? -1) + 1, createdAt: Date.now() });
}

export const updateTaskCategory = (id: number, patch: Partial<Pick<TaskCategory, 'name' | 'color'>>) =>
  db.taskCategories.update(id, patch);

/** Move a category one place left (-1) or right (+1). */
export async function moveTaskCategory(id: number, dir: -1 | 1) {
  await db.transaction('rw', db.taskCategories, async () => {
    const cats = await db.taskCategories.orderBy('order').toArray();
    const i = cats.findIndex((c) => c.id === id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= cats.length) return;
    [cats[i], cats[j]] = [cats[j], cats[i]];
    await Promise.all(cats.map((c, k) => db.taskCategories.update(c.id!, { order: k })));
  });
}

/**
 * Delete a category. Its tasks (and recurring tasks) move to `moveTo`, or are deleted when moveTo is null.
 * Refuses to delete the last category.
 */
export async function deleteTaskCategory(id: number, moveTo: number | null) {
  await db.transaction('rw', db.taskCategories, db.tasks, db.recurring, async () => {
    if ((await db.taskCategories.count()) <= 1) throw new Error('You need at least one category.');
    if (moveTo !== null) {
      await db.tasks.where('categoryId').equals(id).modify({ categoryId: moveTo });
      await db.recurring.filter((r) => r.categoryId === id).modify({ categoryId: moveTo });
    } else {
      await db.tasks.where('categoryId').equals(id).delete();
      await db.recurring.filter((r) => r.categoryId === id).delete();
    }
    await db.taskCategories.delete(id);
    const rest = await db.taskCategories.orderBy('order').toArray();
    await Promise.all(rest.map((c, k) => db.taskCategories.update(c.id!, { order: k })));
  });
}
