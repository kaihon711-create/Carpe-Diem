import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type RankedStory, type StoryDay } from '../db';
import { formatShort } from '../lib/dates';
import { timeAgo } from '../lib/briefing';
import {
  currentStory,
  pickStoryOfDay,
  resetStoryPick,
  saveStoryOfDay,
  showNextStory,
  useStoryDay,
  useStoryStatus,
} from '../lib/storyOfDay';

/** "Covered by 84 outlets in 23 countries": GDELT's worldwide count when we have it, else our feeds'. */
export function coverageLine(s: RankedStory): { text: string; title: string } {
  const outlets = Math.max(s.outlets.length, s.gdelt?.sites ?? 0);
  const countries = Math.max(s.countries.length, s.gdelt?.countries ?? 0);
  const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const text = `Covered by ${plural(outlets, 'outlet')} in ${countries} ${countries === 1 ? 'country' : 'countries'}`;
  const title = s.gdelt
    ? `Worldwide count from GDELT (${s.gdelt.articles} articles in ${s.gdelt.languages} languages over 36 hours); ${s.outlets.length} of the outlets are in your feeds.`
    : `Counted from the ${s.outlets.length} outlets in Carpe Diem's global and topic feeds that ran it in the last 36 hours.`;
  return { text, title };
}

function brokeAt(ms: number): string {
  const d = new Date(ms);
  const sameDay = d.toDateString() === new Date().toDateString();
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return sameDay ? `today ${time}` : `${d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })}, ${time}`;
}

/** The Story of the Day banner for a date (top of the Briefing and News pages). */
export function StoryOfDayBanner({ date, today }: { date: string; today: string }) {
  const day = useStoryDay(date);
  const status = useStoryStatus();
  const isToday = date === today;
  const picking = isToday && status?.state === 'picking';

  if (day === undefined) return null; // still loading
  if (!day) {
    if (!isToday) return null;
    return (
      <section className="sotd sotd-empty" aria-label="Story of the Day">
        <div className="sotd-label">Story of the Day</div>
        {picking ? (
          <p className="sotd-wait">
            <span className="spinner" aria-hidden /> Finding the most widely covered story around the world…
          </p>
        ) : (
          <div className="row wrap between">
            <p className="sotd-wait">{status?.state === 'error' ? status.message : 'Today’s story hasn’t been picked yet.'}</p>
            <button className="btn btn-small sotd-btn" onClick={() => void pickStoryOfDay({ fresh: true })}>
              {status?.state === 'error' ? 'Try again' : 'Pick it now'}
            </button>
          </div>
        )}
      </section>
    );
  }

  const s = currentStory(day);
  if (!s) return null;
  return <Banner day={day} s={s} isToday={isToday} picking={picking} error={isToday && status?.state === 'error' ? status.message : ''} />;
}

function Banner({ day, s, isToday, picking, error }: { day: StoryDay; s: RankedStory; isToday: boolean; picking: boolean; error: string }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const saved = useLiveQuery(() => db.articles.filter((a) => a.url === s.lead.link).count(), [s.lead.link]);
  const rank = day.stories.indexOf(s) + 1;
  const badge = coverageLine(s);
  const left = day.stories.filter((x) => x.key !== s.key && !day.dismissed.includes(x.key)).length;

  return (
    <section className="sotd" aria-labelledby={`sotd-${day.date}`}>
      <div className="sotd-top">
        <span className="sotd-label">Story of the Day{!isToday && ` · ${formatShort(day.date)}`}</span>
        <span className="sotd-badge" title={badge.title}>
          {badge.text}
        </span>
      </div>

      <h2 className="sotd-headline" id={`sotd-${day.date}`}>
        <a href={s.lead.link} target="_blank" rel="noreferrer noopener">
          {s.headline}
        </a>
      </h2>
      <p className="sotd-meta">
        Broke {brokeAt(s.brokeAt)} · {s.regions.length} region{s.regions.length === 1 ? '' : 's'}
        {s.topics.length > 0 && ` · ${s.topics.join(', ')}`}
        {rank > 1 && ` · story #${rank} today`}
      </p>

      {s.summary && <p className="sotd-summary">{s.summary}</p>}
      {s.whyItMatters && (
        <p className="sotd-section">
          <strong>Why it matters.</strong> {s.whyItMatters}
        </p>
      )}
      {s.reactions && (
        <p className="sotd-section">
          <strong>Reactions so far.</strong> {s.reactions}
        </p>
      )}
      {!s.ai && (
        <p className="sotd-note">
          Summary from {s.lead.source}’s feed.{' '}
          {day.ai.note && /ANTHROPIC_API_KEY/.test(day.ai.note)
            ? 'Add an Anthropic API key to .env for a neutral summary, why it matters and reactions.'
            : day.ai.note
              ? `Claude check unavailable: ${day.ai.note}`
              : ''}
        </p>
      )}

      <div className="sotd-actions">
        <a className="btn btn-small sotd-btn-primary" href={s.lead.link} target="_blank" rel="noreferrer noopener">
          Read at {s.lead.source} ↗
        </a>
        <button className="btn btn-small sotd-btn" aria-expanded={open} onClick={() => setOpen(!open)}>
          Coverage ({s.coverage.length}) {open ? '▴' : '▾'}
        </button>
        <button className="btn btn-small sotd-btn" disabled={!!saved} onClick={() => saveStoryOfDay(s, day.date)}>
          {saved ? 'Saved ✓' : 'Save'}
        </button>
        {isToday && (
          <button
            className="btn btn-small sotd-btn"
            disabled={left === 0}
            title={left === 0 ? 'No other stories ranked today' : undefined}
            onClick={async () => {
              setNote('');
              if (!(await showNextStory(day.date))) setNote('That was the last ranked story for today.');
            }}
          >
            Not significant to me, show next
          </button>
        )}
        {isToday && (
          <button className="btn btn-small sotd-btn" disabled={picking} onClick={() => void pickStoryOfDay({ fresh: true })}>
            {picking ? 'Checking…' : 'Refresh'}
          </button>
        )}
      </div>
      {(note || error || (isToday && day.dismissed.length > 0)) && (
        <p className="sotd-note">
          {note || error}
          {isToday && day.dismissed.length > 0 && (
            <>
              {(note || error) && ' '}
              <button className="link-btn inline sotd-link" onClick={() => resetStoryPick(day.date)}>
                Back to the top story
              </button>
            </>
          )}
        </p>
      )}

      {open && (
        <ul className="sotd-coverage">
          {s.coverage.map((a) => (
            <li key={a.link}>
              <a href={a.link} target="_blank" rel="noreferrer noopener">
                {a.title}
              </a>
              <span className="sotd-cov-meta">
                {a.source}
                {a.region ? ` · ${a.region}` : ' · your feeds'} · {timeAgo(a.publishedAt)}
              </span>
            </li>
          ))}
        </ul>
      )}

      {isToday && day.developing && !sameHeadline(day.developing.headline, s.headline) && (
        <p className="sotd-developing">
          <strong>Developing:</strong>{' '}
          <a href={day.developing.link} target="_blank" rel="noreferrer noopener">
            {day.developing.headline}
          </a>{' '}
          <span className="sotd-cov-meta">({day.developing.outlets} outlets, {day.developing.source})</span>
        </p>
      )}
    </section>
  );
}

const sameHeadline = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Past Stories of the Day (News page). */
export function StoryArchive({ today }: { today: string }) {
  const [limit, setLimit] = useState(10);
  const days = useLiveQuery(() => db.storyDays.where('date').below(today).reverse().toArray(), [today]);
  if (!days?.length) return null;
  return (
    <section className="sotd-archive">
      <h2>Past Stories of the Day</h2>
      <ul className="plain-list">
        {days.slice(0, limit).map((d) => {
          const s = currentStory(d);
          if (!s) return null;
          return (
            <li key={d.date} className="card sotd-archive-item">
              <div className="muted small">
                {formatShort(d.date)} · {coverageLine(s).text}
              </div>
              <h3>
                <a href={s.lead.link} target="_blank" rel="noreferrer noopener">
                  {s.headline}
                </a>
              </h3>
              {s.summary && <p className="small">{s.summary}</p>}
              <div className="muted small">{s.outlets.slice(0, 6).join(', ')}{s.outlets.length > 6 ? ` and ${s.outlets.length - 6} more` : ''}</div>
            </li>
          );
        })}
      </ul>
      {days.length > limit && (
        <button className="btn btn-small" onClick={() => setLimit(limit + 20)}>
          Show older
        </button>
      )}
    </section>
  );
}
