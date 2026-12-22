import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type Book } from '../db';
import { splitIdeas } from '../lib/books';
import { BooksNav } from '../components/BooksNav';
import { Empty, PageDate, Tabs } from '../components/ui';
import { Icon } from '../components/Icon';

type Kind = 'all' | 'idea' | 'quote';

interface Insight {
  kind: 'idea' | 'quote';
  text: string;
  page?: number;
  book: Book;
}

export default function Insights() {
  const books = useLiveQuery(() => db.books.toArray(), []);
  const categories = useLiveQuery(() => db.categories.orderBy('name').toArray(), []) ?? [];
  const [q, setQ] = useState('');
  const [kind, setKind] = useState<Kind>('all');
  const [theme, setTheme] = useState('');
  const [cat, setCat] = useState<number | ''>('');

  const all = useMemo(() => {
    const out: Insight[] = [];
    for (const book of books ?? []) {
      for (const text of splitIdeas(book.reflection.keyIdeas)) out.push({ kind: 'idea', text, book });
      for (const qt of book.quotes) out.push({ kind: 'quote', text: qt.text, page: qt.page, book });
    }
    return out.sort((a, b) => (b.book.finishDate ?? '').localeCompare(a.book.finishDate ?? '') || a.book.title.localeCompare(b.book.title));
  }, [books]);

  const themes = useMemo(() => {
    const counts = new Map<string, number>();
    for (const i of all) for (const t of i.book.themes) counts.set(t, (counts.get(t) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [all]);

  const needle = q.trim().toLowerCase();
  const shown = all.filter(
    (i) =>
      (kind === 'all' || i.kind === kind) &&
      (!theme || i.book.themes.includes(theme)) &&
      (cat === '' || i.book.categoryIds.includes(cat)) &&
      (!needle || `${i.text} ${i.book.title} ${i.book.author}`.toLowerCase().includes(needle)),
  );
  const ideaCount = all.filter((i) => i.kind === 'idea').length;

  return (
    <div className="page">
      <header className="page-head">
        <PageDate />
      </header>
      <BooksNav />
      <p className="muted">
        Every key idea and favorite quote from your reflections, in one place. {ideaCount} ideas · {all.length - ideaCount} quotes from{' '}
        {new Set(all.map((i) => i.book.id)).size} books.
      </p>

      <div className="filters">
        <label className="search">
          <Icon name="search" size={16} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search ideas and quotes…" aria-label="Search insights" />
        </label>
        <select value={cat} onChange={(e) => setCat(e.target.value ? Number(e.target.value) : '')} aria-label="Filter by category">
          <option value="">All categories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </div>
      <Tabs<Kind>
        value={kind}
        onChange={setKind}
        options={[
          { value: 'all', label: 'All' },
          { value: 'idea', label: 'Key ideas' },
          { value: 'quote', label: 'Quotes' },
        ]}
      />
      {themes.length > 0 && (
        <div className="row wrap gap-sm theme-filter" role="group" aria-label="Filter by theme">
          <span className="muted small">Themes:</span>
          {themes.map(([t, n]) => (
            <button key={t} className={`chip chip-btn chip-theme ${theme === t ? 'on' : ''}`} aria-pressed={theme === t} onClick={() => setTheme(theme === t ? '' : t)}>
              #{t} <span className="muted">{n}</span>
            </button>
          ))}
        </div>
      )}

      {shown.length === 0 ? (
        <Empty>
          {all.length === 0 ? (
            <>
              Nothing yet. Open a book you’ve read and fill in <strong>Key ideas</strong> or add a quote — they’ll collect here.
            </>
          ) : (
            'Nothing matches these filters.'
          )}
        </Empty>
      ) : (
        <ul className="insight-list">
          {shown.map((i, n) => (
            <li key={n} className={`card insight insight-${i.kind}`}>
              {i.kind === 'quote' ? <blockquote>“{i.text}”</blockquote> : <p className="idea">{i.text}</p>}
              <div className="row between wrap small">
                <span className="muted">
                  {i.kind === 'quote' ? 'Quote' : 'Key idea'} ·{' '}
                  <Link to={`/books/${i.book.id}`}>
                    <em>{i.book.title}</em>
                  </Link>
                  {i.book.author && `, ${i.book.author}`}
                  {i.page ? ` · p. ${i.page}` : ''}
                </span>
                <span className="row wrap gap-sm">
                  {i.book.themes.map((t) => (
                    <button key={t} className="chip chip-btn chip-theme" onClick={() => setTheme(t)}>
                      #{t}
                    </button>
                  ))}
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
