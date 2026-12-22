import { db, type Task } from '../db';
import { todayISO, weekday } from './dates';

let running: Promise<void> | null = null;

/**
 * Bring the task list up to date for today:
 *  - unfinished one-off tasks from earlier days move to today, marked carried over
 *  - recurring tasks that are due today get an instance (once)
 * Safe to call many times; concurrent calls share one run.
 */
export function syncTasks(today = todayISO()): Promise<void> {
  if (!running) {
    running = doSync(today).finally(() => {
      running = null;
    });
  }
  return running;
}

async function doSync(today: string) {
  await db.transaction('rw', db.tasks, db.recurring, async () => {
    const stale = await db.tasks.where('date').below(today).filter((t) => !t.completed).toArray();
    for (const t of stale) {
      if (t.recurringId) continue; // a missed recurring instance stays on its day; a new one is made
      await db.tasks.update(t.id!, { date: today, carriedOver: true });
    }

    const wd = weekday(today);
    const templates = await db.recurring.filter((r) => r.active).toArray();
    const todays = await db.tasks.where('date').equals(today).toArray();
    for (const r of templates) {
      const due = r.kind === 'daily' || r.weekdays.includes(wd);
      if (!due) continue;
      if (todays.some((t) => t.recurringId === r.id)) continue;
      const task: Task = {
        title: r.title,
        priority: r.priority,
        category: r.category,
        categoryId: r.categoryId,
        date: today,
        originalDate: today,
        carriedOver: false,
        completed: false,
        recurringId: r.id,
        createdAt: Date.now(),
      };
      await db.tasks.add(task);
    }
  });
}

export const PRIORITY_ORDER = { high: 0, med: 1, low: 2 } as const;

export function sortTasks(tasks: Task[]): Task[] {
  return [...tasks].sort(
    (a, b) =>
      Number(a.completed) - Number(b.completed) ||
      PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority] ||
      (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999') ||
      a.createdAt - b.createdAt,
  );
}
