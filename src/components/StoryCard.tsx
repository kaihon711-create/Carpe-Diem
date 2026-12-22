import type { Story } from '../db';
import { saveStory, timeAgo, toggleSignal } from '../lib/briefing';
import type { Curation } from '../lib/useBriefing';

export function StoryCard({ story, topicName, cur }: { story: Story; topicName: string; cur: Curation }) {
  const saved = cur.savedUrls.has(story.link);
  const more = cur.more.has(story.id);
  const less = cur.less.has(story.id);
  const when = new Date(story.publishedAt);

  return (
    <article className="story">
      <h3 className="story-title">
        <a href={story.link} target="_blank" rel="noreferrer noopener">
          {story.title}
        </a>
      </h3>
      <div className="story-meta">
        <span className="story-source">{story.source}</span>
        <span aria-hidden>·</span>
        <time dateTime={when.toISOString()} title={when.toLocaleString()}>
          {timeAgo(story.publishedAt)}
        </time>
        {cur.lessSources.has(story.source) && !less && <span className="chip">fewer from this source</span>}
      </div>
      {story.summary && <p className="story-summary">{story.summary}</p>}
      <div className="story-actions">
        <a className="btn btn-small btn-primary" href={story.link} target="_blank" rel="noreferrer noopener">
          Read ↗
        </a>
        <button className="btn btn-small" disabled={saved} onClick={() => saveStory(story, topicName)}>
          {saved ? 'Saved ✓' : 'Save'}
        </button>
        <button className={`btn btn-small ${more ? 'btn-on' : ''}`} aria-pressed={more} onClick={() => toggleSignal('more', story)}>
          More like this
        </button>
        <button className={`btn btn-small ${less ? 'btn-on-neg' : ''}`} aria-pressed={less} onClick={() => toggleSignal('less-source', story)}>
          Less from {story.source}
        </button>
        <button className="btn btn-small btn-ghost" onClick={() => toggleSignal('hide', story)}>
          Hide
        </button>
      </div>
    </article>
  );
}
