import { createContext, useContext, useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import { todayISO } from './dates';
import { syncTasks } from './tasks';

/** Today's date, kept fresh across midnight and when the tab regains focus. */
export function useTodayClock(): string {
  const [today, setToday] = useState(todayISO());
  useEffect(() => {
    const tick = () => setToday(todayISO());
    const id = window.setInterval(tick, 30_000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', tick);
    };
  }, []);
  useEffect(() => {
    void syncTasks(today);
  }, [today]);
  return today;
}

export const TodayContext = createContext<string>(todayISO());

export function useToday(): string {
  return useContext(TodayContext);
}

/** The first day the app was opened; the learning archive starts here. */
export function useStartDate(today: string): string {
  const row = useLiveQuery(() => db.settings.get('startDate'), []);
  const v = row?.value;
  return typeof v === 'string' && v <= today ? v : today;
}

export function useSetting<T>(key: string, fallback: T): T {
  const row = useLiveQuery(() => db.settings.get(key), [key]);
  return row === undefined ? fallback : (row.value as T);
}
