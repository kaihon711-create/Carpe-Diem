import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type Book, type BookQuote, type BookReflection, type JournalEntry, type Reread } from '../db';
import { useToday } from '../lib/hooks';
import { BOOK_STATUS_LABEL, REREAD_LABEL } from '../lib/books';
import { formatLong, formatShort } from '../lib/dates';
import { BookProgress } from '../components/BookProgress';
import { BookForm } from '../components/BookForm';
import { BookCover } from '../components/BooksNav';
import { TagInput } from '../components/TagInput';
import { Empty, PageDate, Stars } from '../components/ui';
import { Icon } from '../components/Icon';

type Draft = Pick<Book, 'rating' | 'wouldReread' | 'recommendTo' | 'themes' | 'quotes' | 'reflection'>;

const PROMPTS: { key: keyof BookReflection; label: string; hint: string }[] = [
  { key: 'keyIdeas', label: 'Key ideas', hint: 'One idea per line. These show up on the Insights page.' },
  { key: 'disagreed', label: 'What I disagreed with', hint: '' },
  { key: 'changedThinking', label: 'How it changed my thinking', hint: '' },
  { key: 'apply', label: 'How I’ll apply it', hint: '' },
];

export default function BookDetail() {
  const { id } = useParams();
  const bookId = Number(id);
  const today = useToday();
  const book = useLiveQuery(() => db.books.get(bookId), [bookId]);
  const categories = useLiveQuery(() => db.categories.toArray(), []) ?? [];
  const [editing, setEditing] = useState(false);

  if (book === undefined) {
    return (
      <div className="page">
        <Link to="/books" className="link-btn">
          ← Books
        </Link>
        <Empty>Loading… If this stays empty, the book may have been deleted.</Empty>
      </div>
    );
  }

  const catNames = book.categoryIds.map((cid) => categories.find((c) => c.id === cid)?.name).filter(Boolean);

  return (
    <div className="page narrow-wide">
      <header className="page-head">
        <PageDate />
      </header>
      <Link to="/books" className="link-btn">
        ← Books
      </Link>
      <section className="card book-hero">
        <BookCover url={book.coverUrl} title={book.title} size="lg" />
        <div className="grow">
          <div className="row between top">
            <div>
              <h2 className="book-title">{book.title}</h2>
              <div className="muted">
                {book.author}
                {book.publishYear ? ` · ${book.publishYear}` : ''}
                {book.totalPages ? ` · ${book.totalPages} pages` : ''}
              </div>
            </div>
            <button className="btn btn-small" onClick={() => setEditing(true)}>
              <Icon name="edit" size={14} /> Edit
            </button>
          </div>
          <div className="row wrap gap-sm mt-xs">
            <span className={`chip status-${book.status}`}>{BOOK_STATUS_LABEL[book.status]}</span>
            {catNames.map((n) => (
              <span key={n} className="chip chip-cat">
                {n}
              </span>
            ))}
          </div>
          <div className="muted small mt-xs">
            {book.startDate && `Started ${formatShort(book.startDate)}`}
            {book.startDate && book.finishDate && ' · '}
            {book.finishDate && `Finished ${formatShort(book.finishDate)}`}
          </div>
          {book.subjects.length > 0 && <div className="muted small mt-xs">Subjects: {book.subjects.join(', ')}</div>}
          {book.status !== 'finished' && book.status !== 'abandoned' && (
            <div className="mt-xs">
              <BookProgress book={book} today={today} />
            </div>
          )}
          {book.notes && <p className="pre mt-xs">{book.notes}</p>}
        </div>
      </section>

      <Reflection key={book.id} book={book} />
      <Journal bookId={book.id!} today={today} />

      {editing && <BookForm book={book} today={today} onClose={() => setEditing(false)} />}
    </div>
  );
}

function Reflection({ book }: { book: Book }) {
  const [d, setD] = useState<Draft>(() => ({
    rating: book.rating,
    wouldReread: book.wouldReread,
    recommendTo: book.recommendTo,
    themes: book.themes,
    quotes: book.quotes,
    reflection: book.reflection,
  }));
  const [saved, setSaved] = useState<'idle' | 'saving' | 'saved'>('idle');
  const lastSaved = useRef(JSON.stringify(d));
  const allThemes = useLiveQuery(async () => {
    const set = new Set<string>();
    await db.books.each((b) => b.themes.forEach((t) => set.add(t)));
    return [...set].sort();
  }, []);

  // Autosave half a second after the last change.
  useEffect(() => {
    const json = JSON.stringify(d);
    if (json === lastSaved.current) return;
    setSaved('saving');
    const t = setTimeout(async () => {
      lastSaved.current = json;
      const quotes = d.quotes.filter((q) => q.text.trim()).map((q) => ({ text: q.text.trim(), ...(q.page ? { page: q.page } : {}) }));
      await db.books.update(book.id!, { ...d, quotes, updatedAt: Date.now() });
      setSaved('saved');
    }, 500);
    return () => clearTimeout(t);
  }, [d, book.id]);

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((p) => ({ ...p, [k]: v }));
  const setPrompt = (k: keyof BookReflection, v: string) => setD((p) => ({ ...p, reflection: { ...p.reflection, [k]: v } }));
  const setQuote = (i: number, q: BookQuote) => set('quotes', d.quotes.map((x, j) => (j === i ? q : x)));

  return (
    <section className="card reflection">
      <div className="row between">
        <h2>Reflection</h2>
        <span className="muted small" aria-live="polite">
          {saved === 'saving' ? 'Saving…' : saved === 'saved' ? 'Saved' : 'Changes save automatically'}
        </span>
      </div>
      {book.status !== 'finished' && <p className="muted small">You can reflect any time; this is most useful once you’ve finished the book.</p>}

      <div className="reflect-grid">
        <div className="field">
          <span>My rating</span>
          <Stars value={d.rating} onChange={(v) => set('rating', v)} />
        </div>
        <div className="field">
          <span>Would I reread it?</span>
          <div className="seg" role="group" aria-label="Would I reread it?">
            {(Object.keys(REREAD_LABEL) as Exclude<Reread, null>[]).map((k) => (
              <button
                key={k}
                type="button"
                className={d.wouldReread === k ? 'on' : ''}
                aria-pressed={d.wouldReread === k}
                onClick={() => set('wouldReread', d.wouldReread === k ? null : k)}
              >
                {REREAD_LABEL[k]}
              </button>
            ))}
          </div>
        </div>
      </div>
      <label className="field-block">
        Who would I recommend it to?
        <input value={d.recommendTo} onChange={(e) => set('recommendTo', e.target.value)} placeholder="e.g. first-time managers, anyone who likes hard sci-fi" />
      </label>
      <div className="field-block">
        <span>Themes</span>
        <TagInput value={d.themes} onChange={(v) => set('themes', v)} suggestions={allThemes} placeholder="habits, leadership, climate… (Enter to add)" />
      </div>

      <h3 className="section-label">Prompts <span className="muted small">(all optional)</span></h3>
      {PROMPTS.map((p) => (
        <label key={p.key} className="field-block">
          {p.label}
          {p.hint && <span className="muted small">{p.hint}</span>}
          <textarea rows={p.key === 'keyIdeas' ? 4 : 3} value={d.reflection[p.key]} onChange={(e) => setPrompt(p.key, e.target.value)} />
        </label>
      ))}

      <div className="field-block">
        <span>Favorite quotes</span>
        {d.quotes.map((q, i) => (
          <div key={i} className="quote-row">
            <textarea rows={2} value={q.text} onChange={(e) => setQuote(i, { ...q, text: e.target.value })} aria-label={`Quote ${i + 1}`} />
            <input
              type="number"
              min={1}
              className="tiny"
              placeholder="p."
              value={q.page ?? ''}
              onChange={(e) => setQuote(i, { ...q, page: e.target.value ? Number(e.target.value) : undefined })}
              aria-label={`Page for quote ${i + 1}`}
            />
            <button type="button" className="icon-btn" onClick={() => set('quotes', d.quotes.filter((_, j) => j !== i))} aria-label={`Remove quote ${i + 1}`}>
              <Icon name="trash" size={16} />
            </button>
          </div>
        ))}
        <button type="button" className="btn btn-small" onClick={() => set('quotes', [...d.quotes, { text: '' }])}>
          <Icon name="plus" size={14} /> Add quote
        </button>
      </div>
    </section>
  );
}

function Journal({ bookId, today }: { bookId: number; today: string }) {
  const entries = useLiveQuery(
    () => db.journal.where('bookId').equals(bookId).toArray().then((l) => l.sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt)),
    [bookId],
  );
  const [date, setDate] = useState(today);
  const [text, setText] = useState('');
  const [editId, setEditId] = useState<number | null>(null);

  return (
    <section className="card">
      <h2>Journal</h2>
      <p className="muted small">Dated thoughts you add over time — while reading, right after, or months later.</p>
      <form
        className="form journal-form"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!text.trim()) return;
          await db.journal.add({ bookId, date: date || today, text: text.trim(), createdAt: Date.now() });
          setText('');
          setDate(today);
        }}
      >
        <textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder="What’s on your mind about this book?" aria-label="New journal entry" />
        <div className="row between">
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-label="Entry date" />
          <button className="btn btn-primary" disabled={!text.trim()}>
            Add entry
          </button>
        </div>
      </form>
      {entries && entries.length === 0 && <p className="muted small">No entries yet.</p>}
      <ol className="journal">
        {entries?.map((en) =>
          editId === en.id ? (
            <JournalEdit key={en.id} entry={en} onDone={() => setEditId(null)} />
          ) : (
            <li key={en.id}>
              <div className="row between">
                <strong className="small">{formatLong(en.date)}</strong>
                <span className="row gap-sm">
                  <button className="icon-btn" onClick={() => setEditId(en.id!)} aria-label="Edit entry">
                    <Icon name="edit" size={14} />
                  </button>
                  <button
                    className="icon-btn"
                    onClick={() => confirm('Delete this journal entry?') && db.journal.delete(en.id!)}
                    aria-label="Delete entry"
                  >
                    <Icon name="trash" size={14} />
                  </button>
                </span>
              </div>
              <p className="pre">{en.text}</p>
            </li>
          ),
        )}
      </ol>
    </section>
  );
}

function JournalEdit({ entry, onDone }: { entry: JournalEntry; onDone: () => void }) {
  const [text, setText] = useState(entry.text);
  const [date, setDate] = useState(entry.date);
  const valid = useMemo(() => text.trim().length > 0, [text]);
  return (
    <li>
      <form
        className="form"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!valid) return;
          await db.journal.update(entry.id!, { text: text.trim(), date });
          onDone();
        }}
      >
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-label="Entry date" />
        <textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} aria-label="Edit journal entry" autoFocus />
        <div className="row">
          <button type="button" className="btn btn-small" onClick={onDone}>
            Cancel
          </button>
          <button className="btn btn-small btn-primary" disabled={!valid}>
            Save
          </button>
        </div>
      </form>
    </li>
  );
}
