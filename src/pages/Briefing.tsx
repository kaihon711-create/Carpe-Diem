import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import { useToday } from '../lib/hooks';
import { formatShort } from '../lib/dates';
import { buildBriefing, toggleSignal, WINDOW_HOURS } from '../lib/briefing';
import { useBriefing, useBriefingStatus, useCuration } from '../lib/useBriefing';
import { StoryCard } from '../components/StoryCard';
import { Empty, PageDate } from '../components/ui';
import { StoryOfDayBanner } from '../components/StoryOfDay';

export default function BriefingPage() {
  const today = useToday();
  const [date, setDate] = useState(today);
  const dates = useLiveQuery(() => db.briefings.orderBy('date').reverse().primaryKeys(), []);
  const data = useBriefing(date);
  const status = useBriefingStatus();
  const cur = useCuration();
  const [showErrors, setShowErrors] = useState(false);

  const building = status?.state === 'building';
  const b = data?.briefing;
  const options = [...new Set([today, ...(dates ?? [])])];

  return (
    <div className="page">
      <header className="page-head row between wrap">
        <PageDate date={date} />
        <div className="row wrap">
          <select value={date} onChange={(e) => setDate(e.target.value)} aria-label="Briefing date">
            {options.map((d) => (
              <option key={d} value={d}>
                {d === today ? 'Today' : formatShort(d)}
              </option>
            ))}
          </select>
          <button
            className="btn btn-primary"
            disabled={building}
            onClick={() => {
              setDate(today);
              void buildBriefing({ fresh: true });
            }}
          >
            {building ? 'Fetching…' : 'Refresh'}
          </button>
        </div>
      </header>

      <StoryOfDayBanner date={date} today={today} />

      <div className="briefing-status muted small">
        {building && <span className="spinner" aria-hidden />}
        {building
          ? 'Fetching the latest stories…'
          : status?.state === 'error'
            ? <span className="err">{status.message}</span>
            : b && `Updated ${new Date(b.builtAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} · stories from the last ${WINDOW_HOURS} hours`}
        {b && b.errors.length > 0 && (
          <>
            {' · '}
            <button className="link-btn inline" onClick={() => setShowErrors(!showErrors)}>
              {b.errors.length} feed{b.errors.length > 1 ? 's' : ''} failed
            </button>
          </>
        )}
        {' · '}
        <Link to="/news-settings">News settings</Link>
      </div>
      {showErrors && b && (
        <ul className="card small error-list">
          {b.errors.map((e) => (
            <li key={e.url}>
              <strong>{e.source}</strong>: {e.error} <span className="muted">({e.url})</span>
            </li>
          ))}
        </ul>
      )}

      {!b || !cur ? (
        data && !building && (
          <Empty>
            {date === today
              ? 'No briefing yet for today. Press Refresh to fetch the news.'
              : 'No briefing saved for that day.'}
            {dates && dates.length > 0 && dates[0] !== date && (
              <>
                {' '}
                <button className="link-btn inline" onClick={() => setDate(dates[0])}>
                  View the latest saved briefing ({formatShort(dates[0])}) →
                </button>
              </>
            )}
          </Empty>
        )
      ) : b.topics.length === 0 ? (
        <Empty>
          No topics are turned on. <Link to="/news-settings">Add or enable topics →</Link>
        </Empty>
      ) : (
        b.topics.map((t) => {
          const stories = t.storyIds.map((id) => data!.stories.get(id)).filter((s) => !!s);
          const visible = stories.filter((s) => !cur.hidden.has(s.id));
          const hidden = stories.filter((s) => cur.hidden.has(s.id));
          return (
            <section key={t.topicId} className="card topic-section">
              <h2>{t.name}</h2>
              {visible.length === 0 ? (
                <Empty>No fresh stories for this topic in the last {WINDOW_HOURS} hours.</Empty>
              ) : (
                visible.map((s) => <StoryCard key={s.id} story={s} topicName={t.name} cur={cur} />)
              )}
              {hidden.length > 0 && (
                <div className="hidden-row muted small">
                  {hidden.length} hidden:{' '}
                  {hidden.map((s, i) => (
                    <span key={s.id}>
                      {i > 0 && ', '}
                      <button className="link-btn inline" onClick={() => toggleSignal('hide', s)} title={s.title}>
                        undo “{s.title.length > 40 ? s.title.slice(0, 40) + '…' : s.title}”
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </section>
          );
        })
      )}
    </div>
  );
}
