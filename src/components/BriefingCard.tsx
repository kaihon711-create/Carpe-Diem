import { Link } from 'react-router-dom';
import { timeAgo } from '../lib/briefing';
import { formatShort } from '../lib/dates';
import { useBriefing, useBriefingStatus, useCuration } from '../lib/useBriefing';
import { Empty } from './ui';

/** Compact card for the Today page: the top story from each topic. */
export function BriefingCard({ today }: { today: string }) {
  const data = useBriefing(); // most recent briefing
  const status = useBriefingStatus();
  const cur = useCuration();
  const b = data?.briefing;
  const building = status?.state === 'building';

  const rows =
    b && cur
      ? b.topics
          .map((t) => {
            const top = t.storyIds.map((id) => data!.stories.get(id)).find((s) => s && !cur.hidden.has(s.id));
            return { name: t.name, story: top };
          })
          .filter((r) => r.story)
      : [];

  return (
    <section className="card briefing-card">
      <div className="row between">
        <h2>Morning Briefing</h2>
        <span className="muted small">
          {building ? 'Fetching…' : b && b.date !== today ? `from ${formatShort(b.date)}` : ''}
        </span>
      </div>
      {status?.state === 'error' && !building && <p className="err small">{status.message}</p>}
      {rows.length > 0 ? (
        <ul className="briefing-mini">
          {rows.map(({ name, story }) => (
            <li key={name}>
              <span className="briefing-topic">{name}</span>
              <a href={story!.link} target="_blank" rel="noreferrer noopener">
                {story!.title}
              </a>
              <span className="muted small">
                {story!.source} · {timeAgo(story!.publishedAt)}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        data && !building && <Empty>No stories yet.</Empty>
      )}
      <Link to="/briefing" className="link-btn">
        Full briefing →
      </Link>
    </section>
  );
}
