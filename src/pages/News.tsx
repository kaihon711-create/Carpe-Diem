import { useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type Article, type ArticleStatus } from '../db';
import { useToday } from '../lib/hooks';
import { formatShort, startOfMonth, startOfWeek } from '../lib/dates';
import { Empty, Modal, PageDate, parseTags, Stars, Stat } from '../components/ui';
import { Icon } from '../components/Icon';
import { StoryArchive, StoryOfDayBanner } from '../components/StoryOfDay';

const blankArticle = (today: string): Article => ({
  title: '',
  url: '',
  source: '',
  tags: [],
  date: today,
  status: 'to-read',
  rating: 0,
  notes: '',
  createdAt: Date.now(),
});

function sourceFromUrl(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

export async function setArticleStatus(a: Article, status: ArticleStatus, today: string) {
  await db.articles.update(a.id!, { status, readDate: status === 'read' ? a.readDate ?? today : undefined });
}

export default function NewsPage() {
  const today = useToday();
  const articles = useLiveQuery(() => db.articles.toArray(), []);
  const [editing, setEditing] = useState<Article | null>(null);
  const [q, setQ] = useState('');
  const [tag, setTag] = useState('');
  const [source, setSource] = useState('');
  const [status, setStatus] = useState<'' | ArticleStatus>('');

  const all = articles ?? [];
  const tags = useMemo(() => Array.from(new Set(all.flatMap((a) => a.tags))).sort(), [all]);
  const sources = useMemo(() => Array.from(new Set(all.map((a) => a.source).filter(Boolean))).sort(), [all]);

  const stats = useMemo(() => {
    const week = startOfWeek(today);
    const month = startOfMonth(today);
    const read = all.filter((a) => a.status === 'read' && a.readDate);
    const tagCounts = new Map<string, number>();
    for (const a of all.filter((x) => x.status === 'read')) for (const t of a.tags) tagCounts.set(t, (tagCounts.get(t) ?? 0) + 1);
    return {
      week: read.filter((a) => a.readDate! >= week).length,
      month: read.filter((a) => a.readDate! >= month).length,
      queue: all.filter((a) => a.status === 'to-read').length,
      topTags: [...tagCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5),
    };
  }, [all, today]);

  const needle = q.trim().toLowerCase();
  const shown = all
    .filter((a) => !tag || a.tags.includes(tag))
    .filter((a) => !source || a.source === source)
    .filter((a) => !status || a.status === status)
    .filter(
      (a) =>
        !needle ||
        [a.title, a.url, a.source, a.notes, a.tags.join(' ')].some((s) => s.toLowerCase().includes(needle)),
    )
    .sort((a, b) => (b.readDate ?? b.date).localeCompare(a.readDate ?? a.date) || b.createdAt - a.createdAt);

  const maxTag = stats.topTags[0]?.[1] ?? 1;

  return (
    <div className="page">
      <header className="page-head row between wrap">
        <PageDate />
        <button className="btn btn-primary" onClick={() => setEditing(blankArticle(today))}>
          <Icon name="plus" size={16} /> Add article
        </button>
      </header>
      <StoryOfDayBanner date={today} today={today} />
      <p className="muted small page-links">
        <Link to="/briefing">Today’s briefing</Link> · <Link to="/news-settings">News settings</Link>
      </p>

      <div className="stats-row">
        <Stat value={stats.week} label="read this week" />
        <Stat value={stats.month} label="read this month" />
        <Stat value={stats.queue} label="in your queue" />
      </div>

      {stats.topTags.length > 0 && (
        <section className="card">
          <h2>Top topics</h2>
          <ul className="bars">
            {stats.topTags.map(([t, n]) => (
              <li key={t}>
                <button className="link-btn" onClick={() => setTag(t)}>
                  {t}
                </button>
                <span className="bar">
                  <span style={{ width: `${(n / maxTag) * 100}%` }} />
                </span>
                <span className="muted small">{n}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="filters">
        <label className="search">
          <Icon name="search" size={16} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search titles, notes, tags…" aria-label="Search articles" />
        </label>
        <select value={status} onChange={(e) => setStatus(e.target.value as '' | ArticleStatus)} aria-label="Filter by status">
          <option value="">Any status</option>
          <option value="to-read">To read</option>
          <option value="read">Read</option>
        </select>
        <select value={tag} onChange={(e) => setTag(e.target.value)} aria-label="Filter by tag">
          <option value="">All tags</option>
          {tags.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
        <select value={source} onChange={(e) => setSource(e.target.value)} aria-label="Filter by source">
          <option value="">All sources</option>
          {sources.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </div>

      {shown.length === 0 ? (
        <Empty>{all.length === 0 ? 'Save an article to start tracking what you read.' : 'No articles match these filters.'}</Empty>
      ) : (
        <ul className="article-list">
          {shown.map((a) => (
            <ArticleRow key={a.id} a={a} today={today} onEdit={() => setEditing(a)} onTag={setTag} />
          ))}
        </ul>
      )}

      <StoryArchive today={today} />

      {editing && <ArticleForm article={editing} today={today} onClose={() => setEditing(null)} />}
    </div>
  );
}

function ArticleRow({ a, today, onEdit, onTag }: { a: Article; today: string; onEdit: () => void; onTag: (t: string) => void }) {
  return (
    <li className={`card article ${a.status === 'read' ? 'is-read' : ''}`}>
      <div className="row between top">
        <div className="grow">
          <h3>
            {a.url ? (
              <a href={a.url} target="_blank" rel="noreferrer noopener">
                {a.title}
              </a>
            ) : (
              a.title
            )}
          </h3>
          <div className="muted small">
            {a.source && `${a.source} · `}
            {a.status === 'read' && a.readDate ? `read ${formatShort(a.readDate)}` : `added ${formatShort(a.date)}`}
          </div>
        </div>
        <div className="row">
          <button
            className={`btn btn-small ${a.status === 'read' ? '' : 'btn-primary'}`}
            onClick={() => setArticleStatus(a, a.status === 'read' ? 'to-read' : 'read', today)}
          >
            {a.status === 'read' ? 'Mark unread' : 'Mark read'}
          </button>
          <button className="icon-btn" onClick={onEdit} aria-label="Edit article">
            <Icon name="edit" size={16} />
          </button>
        </div>
      </div>
      {a.notes && <p className="notes pre">{a.notes}</p>}
      <div className="row wrap gap-sm">
        {a.tags.map((t) => (
          <button key={t} className="chip chip-btn" onClick={() => onTag(t)}>
            #{t}
          </button>
        ))}
        {a.rating > 0 && <Stars value={a.rating} />}
      </div>
    </li>
  );
}

function ArticleForm({ article, today, onClose }: { article: Article; today: string; onClose: () => void }) {
  const [a, setA] = useState(article);
  const [tagText, setTagText] = useState(article.tags.join(', '));
  const isNew = article.id === undefined;
  const set = <K extends keyof Article>(k: K, v: Article[K]) => setA((prev) => ({ ...prev, [k]: v }));

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!a.title.trim()) return;
    const row: Article = {
      ...a,
      title: a.title.trim(),
      url: a.url.trim(),
      source: a.source.trim() || sourceFromUrl(a.url.trim()),
      tags: parseTags(tagText),
      readDate: a.status === 'read' ? a.readDate ?? today : undefined,
    };
    if (isNew) await db.articles.add(row);
    else await db.articles.put(row);
    onClose();
  };

  return (
    <Modal title={isNew ? 'Add article' : 'Edit article'} onClose={onClose}>
      <form className="form" onSubmit={save}>
        <label>
          Title
          <input value={a.title} onChange={(e) => set('title', e.target.value)} required autoFocus />
        </label>
        <label>
          URL
          <input
            type="url"
            value={a.url}
            onChange={(e) => set('url', e.target.value)}
            onBlur={() => !a.source && set('source', sourceFromUrl(a.url))}
            placeholder="https://"
          />
        </label>
        <div className="form-row">
          <label>
            Source
            <input value={a.source} onChange={(e) => set('source', e.target.value)} placeholder="e.g. The Atlantic" />
          </label>
          <label>
            Date
            <input type="date" value={a.date} onChange={(e) => set('date', e.target.value)} />
          </label>
        </div>
        <label>
          Topic tags <span className="muted small">(comma separated)</span>
          <input value={tagText} onChange={(e) => setTagText(e.target.value)} placeholder="climate, economy" />
        </label>
        <div className="form-row">
          <label>
            Status
            <select value={a.status} onChange={(e) => set('status', e.target.value as ArticleStatus)}>
              <option value="to-read">To read</option>
              <option value="read">Read</option>
            </select>
          </label>
          <div className="field">
            <span>Rating</span>
            <Stars value={a.rating} onChange={(v) => set('rating', v)} />
          </div>
        </div>
        <label>
          Notes / key takeaway
          <textarea rows={4} value={a.notes} onChange={(e) => set('notes', e.target.value)} />
        </label>
        <div className="row between">
          {!isNew ? (
            <button
              type="button"
              className="btn btn-danger"
              onClick={async () => {
                if (!confirm(`Delete "${article.title}"?`)) return;
                await db.articles.delete(article.id!);
                onClose();
              }}
            >
              Delete
            </button>
          ) : (
            <span />
          )}
          <div className="row">
            <button type="button" className="btn" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary">
              Save
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
