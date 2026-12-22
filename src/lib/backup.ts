import { db, TABLE_NAMES } from '../db';
import { migrateLibrary } from './migrate';
import { backfillLegacyConceptDays } from './concepts';
import { ensureTaskCategories } from './taskCategories';
import { ensureWorkouts } from './workouts';
import { todayISO } from './dates';

// Internal format marker inside the file; unchanged so older backups still import.
const FORMAT = 'daily-hub-backup';

export async function exportData(): Promise<void> {
  const data: Record<string, unknown[]> = {};
  for (const name of TABLE_NAMES) {
    data[name] = await db.table(name).toArray();
  }
  const payload = { format: FORMAT, version: 8, exportedAt: new Date().toISOString(), data };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `carpe-diem-backup-${todayISO()}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * Replace all data with the contents of a backup file. Works with backups from any
 * version: tables missing from older files are left empty, and old-style books are migrated.
 */
export async function importData(file: File): Promise<{ counts: Record<string, number> }> {
  const text = await file.text();
  let parsed: { format?: string; data?: Record<string, unknown[]> };
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('That file is not valid JSON.');
  }
  if (parsed.format !== FORMAT || !parsed.data) {
    throw new Error('That file is not a Carpe Diem backup.');
  }
  const data = parsed.data;
  const counts: Record<string, number> = {};
  await db.transaction('rw', TABLE_NAMES.map((n) => db.table(n)), async () => {
    for (const name of TABLE_NAMES) {
      const rows = Array.isArray(data[name]) ? data[name] : [];
      await db.table(name).clear();
      if (rows.length) await db.table(name).bulkAdd(rows);
      counts[name] = rows.length;
    }
    // Backups from before the Books upgrade have the old book shape: bring them up to date.
    await migrateLibrary(db.books, db.categories);
  });
  // Backups from before the concept upgrade have no saved concept days: rebuild the archive's
  // old days from the original concept bank, exactly as the app showed them.
  await db.exploreCache.clear();
  await backfillLegacyConceptDays(todayISO());
  // Backups from before category hubs have no categories: set up the defaults and file every task.
  await ensureTaskCategories();
  // Backups from before workouts have none: set up the default program.
  await ensureWorkouts();
  return { counts };
}
