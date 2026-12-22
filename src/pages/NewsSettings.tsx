import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type NewsTopic } from '../db';
import { fetchFeeds, restoreDefaultTopics, timeAgo, type FeedResult } from '../lib/briefing';
import { Empty, PageDate } from '../components/ui';
import { Icon } from '../components/Icon';

export default function NewsSettingsPage() {
  const topics = useLiveQuery(() => db.newsTopics.orderBy('order').toArray(), []);
  const [name, setName] = useState('');
  const [open, setOpen] = useState<number | null>(null);
  const [msg, setMsg] = useState('');

  const addTopic = async (e: FormEvent) => {
    e.preventDefault();
    const n = name.trim();
    if (!n) return;
    const order = (topics ?? []).reduce((m, t) => Math.max(m, t.order), -1) + 1;
    const id = await db.newsTopics.add({ name: n, enabled: true, order, sources: [], include: [], exclude: [] });
    setName('');
    setOpen(id);
  };

  const move = async (index: number, dir: -1 | 1) => {
    const list = topics ?? [];
    const j = index + dir;
    if (j < 0 || j >= list.length) return;
    const reordered = [...list];
    [reordered[index], reordered[j]] = [reordered[j], reordered[index]];
    await db.transaction('rw', db.newsTopics, async () => {
      for (let i = 0; i < reordered.length; i++) await db.newsTopics.update(reordered[i].id!, { order: i });
    });
  };

  return (
    <div className="page">
      <header className="page-head">
        <PageDate />
      </header>
      <p className="muted">
          Topics and feeds for your <Link to="/briefing">daily briefing</Link>. Changes apply the next time you press
          Refresh.
      </p>

      <section className="card">
        <h2>Topics</h2>
        <form className="row" onSubmit={addTopic}>
          <input
            className="grow"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="New topic, e.g. Space"
            aria-label="New topic name"
          />
          <button className="btn btn-primary" type="submit">
            <Icon name="plus" size={16} /> Add topic
          </button>
        </form>

        {topics && topics.length === 0 && <Empty>No topics yet.</Empty>}
        <ul className="topic-list">
          {(topics ?? []).map((t, i) => (
            <TopicRow
              key={t.id}
              topic={t}
              first={i === 0}
              last={i === (topics?.length ?? 0) - 1}
              open={open === t.id}
              onToggleOpen={() => setOpen(open === t.id ? null : t.id!)}
              onMove={(d) => move(i, d)}
            />
          ))}
        </ul>
        <button
          className="link-btn"
          onClick={async () => {
            const n = await restoreDefaultTopics();
            setMsg(n ? `Restored ${n} default topic${n > 1 ? 's' : ''}.` : 'All default topics are already here.');
          }}
        >
          Restore missing default topics
        </button>
        {msg && <p className="ok small">{msg}</p>}
      </section>
    </div>
  );
}

function TopicRow({
  topic,
  first,
  last,
  open,
  onToggleOpen,
  onMove,
}: {
  topic: NewsTopic;
  first: boolean;
  last: boolean;
  open: boolean;
  onToggleOpen: () => void;
  onMove: (d: -1 | 1) => void;
}) {
  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft] = useState(topic.name);

  return (
    <li className={`topic-row ${topic.enabled ? '' : 'paused'}`}>
      <div className="row between wrap">
        <div className="row grow">
          <label className="switch" title={topic.enabled ? 'On' : 'Off'}>
            <input
              type="checkbox"
              checked={topic.enabled}
              onChange={() => db.newsTopics.update(topic.id!, { enabled: !topic.enabled })}
              aria-label={`Include ${topic.name} in the briefing`}
            />
            <span />
          </label>
          {renaming ? (
            <form
              className="row grow"
              onSubmit={async (e) => {
                e.preventDefault();
                if (draft.trim()) await db.newsTopics.update(topic.id!, { name: draft.trim() });
                setRenaming(false);
              }}
            >
              <input className="grow" value={draft} onChange={(e) => setDraft(e.target.value)} autoFocus aria-label="Topic name" />
              <button className="btn btn-small btn-primary">Save</button>
              <button type="button" className="btn btn-small" onClick={() => setRenaming(false)}>
                Cancel
              </button>
            </form>
          ) : (
            <button className="topic-name" onClick={onToggleOpen} aria-expanded={open}>
              <strong>{topic.name}</strong>
              <span className="muted small">
                {' '}
                · {topic.sources.length} feed{topic.sources.length === 1 ? '' : 's'}
                {(topic.include.length > 0 || topic.exclude.length > 0) && ' · filtered'}
              </span>
              <span className="caret">{open ? '▾' : '▸'}</span>
            </button>
          )}
        </div>
        {!renaming && (
          <div className="row">
            <button className="icon-btn" disabled={first} onClick={() => onMove(-1)} aria-label={`Move ${topic.name} up`}>
              ↑
            </button>
            <button className="icon-btn" disabled={last} onClick={() => onMove(1)} aria-label={`Move ${topic.name} down`}>
              ↓
            </button>
            <button
              className="icon-btn"
              onClick={() => {
                setDraft(topic.name);
                setRenaming(true);
              }}
              aria-label={`Rename ${topic.name}`}
            >
              <Icon name="edit" size={16} />
            </button>
            <button
              className="icon-btn"
              onClick={() => {
                if (confirm(`Delete the topic "${topic.name}" and its feeds?`)) db.newsTopics.delete(topic.id!);
              }}
              aria-label={`Delete ${topic.name}`}
            >
              <Icon name="trash" size={16} />
            </button>
          </div>
        )}
      </div>
      {open && <TopicDetails topic={topic} />}
    </li>
  );
}

function TopicDetails({ topic }: { topic: NewsTopic }) {
  const [url, setUrl] = useState('');
  const [label, setLabel] = useState('');
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState('');
  const [tests, setTests] = useState<Record<string, FeedResult | 'loading'>>({});

  const addSource = async (e: FormEvent) => {
    e.preventDefault();
    const u = url.trim();
    if (!u) return;
    if (topic.sources.some((s) => s.url === u)) return setError('That feed is already in this topic.');
    setAdding(true);
    setError('');
    try {
      const [r] = await fetchFeeds([u], true);
      if (!r.ok) {
        setError(`Couldn’t read that feed (${r.error}). Check it’s an RSS or Atom URL.`);
        return;
      }
      const name = label.trim() || r.title || new URL(u).hostname;
      await db.newsTopics.update(topic.id!, { sources: [...topic.sources, { url: u, name }] });
      setTests((t) => ({ ...t, [u]: r }));
      setUrl('');
      setLabel('');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setAdding(false);
    }
  };

  const testAll = async () => {
    const urls = topic.sources.map((s) => s.url);
    setTests(Object.fromEntries(urls.map((u) => [u, 'loading'])));
    const results = await fetchFeeds(urls, true).catch(() => []);
    setTests(Object.fromEntries(results.map((r) => [r.url, r])));
  };

  return (
    <div className="topic-details">
      <div className="row between">
        <h3>Feeds</h3>
        {topic.sources.length > 0 && (
          <button className="btn btn-small" onClick={testAll}>
            Test feeds
          </button>
        )}
      </div>
      {topic.sources.length === 0 && <Empty>No feeds yet. Add an RSS or Atom URL below.</Empty>}
      <ul className="plain-list">
        {topic.sources.map((s) => {
          const t = tests[s.url];
          const newest = t && t !== 'loading' ? Math.max(0, ...t.items.map((i) => i.publishedAt ?? 0)) : 0;
          return (
            <li key={s.url} className="row between">
              <div className="grow">
                <div>{s.name}</div>
                <div className="muted small ellipsis">{s.url}</div>
                {t === 'loading' && <div className="muted small">Testing…</div>}
                {t && t !== 'loading' && (
                  <div className={`small ${t.ok ? 'ok' : 'err'}`}>
                    {t.ok ? `✓ ${t.items.length} stories${newest ? `, newest ${timeAgo(newest)}` : ''}` : `✗ ${t.error}`}
                  </div>
                )}
              </div>
              <button
                className="icon-btn"
                aria-label={`Remove ${s.name}`}
                onClick={() => db.newsTopics.update(topic.id!, { sources: topic.sources.filter((x) => x.url !== s.url) })}
              >
                <Icon name="trash" size={16} />
              </button>
            </li>
          );
        })}
      </ul>
      <form className="add-source" onSubmit={addSource}>
        <input type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://example.com/feed.xml" aria-label="Feed URL" required />
        <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Name (optional)" aria-label="Feed name" />
        <button className="btn btn-primary" disabled={adding}>
          {adding ? 'Checking…' : 'Add feed'}
        </button>
      </form>
      {error && <p className="err small">{error}</p>}

      <h3>Keyword filters</h3>
      <p className="muted small">
        Include: only keep stories that mention at least one of these words. Exclude: drop stories that mention any of them. Longer words also match their other forms (“launch” matches “launches”).

      </p>
      <KeywordList topic={topic} field="include" label="Include" />
      <KeywordList topic={topic} field="exclude" label="Exclude" />
    </div>
  );
}

function KeywordList({ topic, field, label }: { topic: NewsTopic; field: 'include' | 'exclude'; label: string }) {
  const [word, setWord] = useState('');
  const words = topic[field];
  const setWords = (next: string[]) =>
    db.newsTopics.update(topic.id!, field === 'include' ? { include: next } : { exclude: next });
  return (
    <div className="keyword-row">
      <span className="keyword-label">{label}</span>
      {words.map((w) => (
        <span key={w} className={`chip ${field === 'exclude' ? 'chip-danger' : 'status-reading'}`}>
          {w}
          <button
            className="chip-x"
            aria-label={`Remove ${w}`}
            onClick={() => setWords(words.filter((x) => x !== w))}
          >
            ×
          </button>
        </span>
      ))}
      <form
        className="row"
        onSubmit={async (e) => {
          e.preventDefault();
          const w = word.trim().toLowerCase();
          if (w && !words.includes(w)) await setWords([...words, w]);
          setWord('');
        }}
      >
        <input className="narrow" value={word} onChange={(e) => setWord(e.target.value)} placeholder="add word" aria-label={`${label} keyword`} />
      </form>
    </div>
  );
}
