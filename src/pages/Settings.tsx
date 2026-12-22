import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, setSetting, TABLE_NAMES } from '../db';
import { useWeightUnit } from '../lib/workouts';
import { exportData, importData } from '../lib/backup';
import { useStartDate, useToday } from '../lib/hooks';
import { formatLong } from '../lib/dates';
import { CONCEPTS, WORDS } from '../lib/daily';
import { FACTS } from '../lib/facts';
import { PageDate } from '../components/ui';

export default function SettingsPage({
  theme,
  onTheme,
}: {
  theme: 'light' | 'dark';
  onTheme: (t: 'light' | 'dark') => void;
}) {
  const today = useToday();
  const start = useStartDate(today);
  const unit = useWeightUnit();
  const fileRef = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const counts = useLiveQuery(async () => {
    const out: Record<string, number> = {};
    for (const n of TABLE_NAMES) out[n] = await db.table(n).count();
    return out;
  }, []);

  return (
    <div className="page">
      <header className="page-head">
        <PageDate />
      </header>

      <section className="card">
        <h2>Appearance</h2>
        <div className="row">
          <button className={`btn ${theme === 'light' ? 'btn-primary' : ''}`} onClick={() => onTheme('light')}>
            Light
          </button>
          <button className={`btn ${theme === 'dark' ? 'btn-primary' : ''}`} onClick={() => onTheme('dark')}>
            Dark
          </button>
        </div>
      </section>

      <section className="card">
        <h2>Workouts</h2>
        <p className="muted">Units for weights. Your logs are stored in pounds and converted for display, so switching is safe.</p>
        <div className="row">
          <button className={`btn ${unit === 'lb' ? 'btn-primary' : ''}`} onClick={() => void setSetting('workoutUnit', 'lb')}>
            lbs
          </button>
          <button className={`btn ${unit === 'kg' ? 'btn-primary' : ''}`} onClick={() => void setSetting('workoutUnit', 'kg')}>
            kg
          </button>
        </div>
      </section>

      <section className="card">
        <h2>Backup</h2>
        <p className="muted">
          Everything is stored only in this browser. Export a backup now and then, and import it to restore or move to
          another device.
        </p>
        {counts && (
          <p className="small muted">
            {counts.tasks} tasks · {counts.recurring} recurring · {counts.articles} articles · {counts.books} books · {counts.categories} book categories ·{' '}
            {counts.journal} journal entries ·{' '}
            {counts.readingLog} reading log entries · {counts.wordProgress} word reviews · {counts.newsTopics} news topics ·{' '}
            {counts.stories} cached stories · {counts.conceptDays} concept days · {counts.conceptStatus} concepts with notes or flags ·{' '}
            {counts.savedResearch} saved research links · {counts.conceptAI} AI deep dives · {counts.factDays} fact days ·{' '}
            {counts.factStatus} facts saved or skipped · {counts.taskCategories} task categories ·{' '}
            {counts.workoutGroups} workout groups · {counts.exercises} exercises · {counts.repEntries} rep entries ·{' '}
            {counts.workoutSessions} workout sessions · {counts.storyDays} Stories of the Day
          </p>
        )}
        <div className="row wrap">
          <button className="btn btn-primary" onClick={() => exportData()}>
            Export JSON
          </button>
          <button className="btn" onClick={() => fileRef.current?.click()}>
            Import JSON…
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file) return;
              if (!confirm('Importing replaces ALL current data with the backup. Continue?')) return;
              try {
                const { counts } = await importData(file);
                setMsg({
                  kind: 'ok',
                  text: `Imported ${counts.tasks} tasks, ${counts.articles} articles, ${counts.books} books.`,
                });
              } catch (err) {
                setMsg({ kind: 'err', text: (err as Error).message });
              }
            }}
          />
        </div>
        {msg && <p className={msg.kind === 'ok' ? 'ok' : 'err'}>{msg.text}</p>}
      </section>

      <section className="card">
        <h2>News briefing</h2>
        <p className="muted">
          Choose topics, RSS feeds and keyword filters in <Link to="/news-settings">News settings</Link>.
        </p>
      </section>

      <section className="card">
        <h2>Learning library</h2>
        <p className="muted">
          {WORDS.length} words, {CONCEPTS.length} concepts and {FACTS.length} fun facts. Your archive starts on{' '}
          {formatLong(start)}. To add your own, edit <code>src/data/words.json</code>, <code>src/data/concepts.json</code>{' '}
          and <code>src/data/facts.json</code> (see the README).
        </p>
      </section>

      <section className="card danger-zone">
        <h2>Reset</h2>
        <p className="muted">Delete all tasks, articles, books, and review progress from this browser.</p>
        <button
          className="btn btn-danger"
          onClick={async () => {
            if (!confirm('Delete ALL Carpe Diem data in this browser? Export a backup first if you want to keep it.')) return;
            await db.transaction('rw', TABLE_NAMES.map((n) => db.table(n)), async () => {
              for (const n of TABLE_NAMES) await db.table(n).clear();
            });
            await db.exploreCache.clear();
            setMsg({ kind: 'ok', text: 'All data deleted.' });
          }}
        >
          Delete all data
        </button>
      </section>
    </div>
  );
}
