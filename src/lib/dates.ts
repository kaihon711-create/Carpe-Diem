// All dates are handled as local-time "YYYY-MM-DD" strings.

export function toISO(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function todayISO(): string {
  return toISO(new Date());
}

export function parseISO(s: string): Date {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(s: string, n: number): string {
  const d = parseISO(s);
  d.setDate(d.getDate() + n);
  return toISO(d);
}

/** Whole days from a to b (b - a). Safe across DST changes. */
export function daysBetween(a: string, b: string): number {
  const utc = (s: string) => {
    const [y, m, d] = s.split('-').map(Number);
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((utc(b) - utc(a)) / 86400000);
}

/** "Saturday, December 19" (no year): the date line at the top of each page. */
export function formatDay(s: string): string {
  return parseISO(s).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
}

export function formatLong(s: string): string {
  return parseISO(s).toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
}

export function formatShort(s: string): string {
  return parseISO(s).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function weekday(s: string): number {
  return parseISO(s).getDay();
}

/** Monday-based start of the week containing s. */
export function startOfWeek(s: string): string {
  const wd = weekday(s);
  const diff = (wd + 6) % 7;
  return addDays(s, -diff);
}

export function startOfMonth(s: string): string {
  return s.slice(0, 8) + '01';
}

export function greeting(): string {
  const h = new Date().getHours();
  if (h < 5) return 'Up late';
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

/** Count consecutive days ending today (or yesterday, if today is not yet done) that are in the set. */
export function streak(days: Set<string>, today: string): number {
  let cursor = days.has(today) ? today : addDays(today, -1);
  let n = 0;
  while (days.has(cursor)) {
    n++;
    cursor = addDays(cursor, -1);
  }
  return n;
}

export const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
