import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type Book, type BookStatus } from '../db';
import { BOOK_STATUS_LABEL, deleteBook, ensureCategory } from '../lib/books';
import { searchOpenLibrary, type OLResult } from '../lib/openLibrary';
import { Modal, Stars } from './ui';
import { Icon } from './Icon';

/** Toggle chips for assigning a book to any number of categories, plus "new category". */
export function CategoryPicker({ value, onChange }: { value: number[]; onChange: (ids: number[]) => void }) {
  const cats = useLiveQuery(() => db.categories.orderBy('name').toArray(), []) ?? [];
  const [name, setName] = useState('');
  const toggle = (id: number) => onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id]);
  const create = async () => {
    if (!name.trim()) return;
    const id = await ensureCategory(name);
    if (!value.includes(id)) onChange([...value, id]);
    setName('');
  };
  return (
    <div className="cat-picker">
      {cats.map((c) => (
        <button
          type="button"
          key={c.id}
          className={`chip chip-btn chip-toggle ${value.includes(c.id!) ? 'on' : ''}`}
          aria-pressed={value.includes(c.id!)}
          onClick={() => toggle(c.id!)}
        >
          {value.includes(c.id!) && <Icon name="check" size={12} />} {c.name}
        </button>
      ))}
      <span className="new-cat">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void create();
            }
          }}
          placeholder="New category"
          aria-label="New category name"
        />
        <button type="button" className="btn btn-small" onClick={create} disabled={!name.trim()}>
          Add
        </button>
      </span>
    </div>
  );
}

function OpenLibrarySearch({ initial, onPick }: { initial: string; onPick: (r: OLResult) => void }) {
  const [q, setQ] = useState(initial);
  const [results, setResults] = useState<OLResult[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const ctrl = useRef<AbortController | null>(null);
  useEffect(() => () => ctrl.current?.abort(), []);

  const run = async () => {
    if (!q.trim()) return;
    ctrl.current?.abort();
    ctrl.current = new AbortController();
    setBusy(true);
    setError('');
    try {
      const r = await searchOpenLibrary(q.trim(), '', 8, ctrl.current.signal);
      setResults(r);
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="ol-search">
      <div className="row">
        <label className="search grow">
          <Icon name="search" size={16} />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void run();
              }
            }}
            placeholder="Search Open Library by title…"
            aria-label="Search Open Library by title"
            autoFocus
          />
        </label>
        <button type="button" className="btn" onClick={run} disabled={busy || !q.trim()}>
          {busy && <span className="spinner" />} Search
        </button>
      </div>
      {error && <p className="err small">{error}</p>}
      {results && results.length === 0 && <p className="muted small">No matches. Try fewer words, or fill in the details below.</p>}
      {results && results.length > 0 && (
        <ul className="ol-results">
          {results.map((r) => (
            <li key={r.key}>
              <button
                type="button"
                onClick={() => {
                  onPick(r);
                  setResults(null);
                }}
              >
                {r.coverUrl ? <img src={r.coverUrl} alt="" loading="lazy" /> : <span className="cover-ph small-ph" />}
                <span>
                  <strong>{r.title}</strong>
                  <span className="muted small">
                    {r.author || 'Unknown author'}
                    {r.year ? ` · ${r.year}` : ''}
                    {r.pages ? ` · ${r.pages} pages` : ''}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function BookForm({ book, today, onClose, onSaved }: { book: Book; today: string; onClose: () => void; onSaved?: (id: number) => void }) {
  const [b, setB] = useState<Book>(book);
  const [subjectsText, setSubjectsText] = useState(book.subjects.join(', '));
  const isNew = book.id === undefined;
  const set = <K extends keyof Book>(k: K, v: Book[K]) => setB((prev) => ({ ...prev, [k]: v }));

  const setStatus = (status: BookStatus) => {
    const next: Book = { ...b, status };
    if (status === 'reading' && !next.startDate) next.startDate = today;
    if (status === 'finished') {
      next.finishDate = next.finishDate ?? today;
      if (next.totalPages) next.currentPage = next.totalPages;
    }
    setB(next);
  };

  const pick = (r: OLResult) => {
    setSubjectsText(r.subjects.join(', '));
    setB((prev) => ({
      ...prev,
      title: r.title,
      author: r.author || prev.author,
      totalPages: r.pages ?? prev.totalPages,
      subjects: r.subjects,
      coverUrl: r.coverUrl ?? prev.coverUrl,
      olKey: r.key,
      publishYear: r.year,
    }));
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!b.title.trim()) return;
    const row: Book = {
      ...b,
      title: b.title.trim(),
      author: b.author.trim(),
      totalPages: Math.max(0, Number(b.totalPages) || 0),
      currentPage: Math.max(0, Number(b.currentPage) || 0),
      startDate: b.startDate || undefined,
      finishDate: b.finishDate || undefined,
      coverUrl: b.coverUrl?.trim() || undefined,
      subjects: subjectsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      updatedAt: Date.now(),
    };
    let id = row.id;
    if (isNew) {
      id = await db.books.add(row);
      if (row.currentPage > 0) await db.readingLog.add({ bookId: id, date: today, pages: row.currentPage });
    } else {
      const delta = row.currentPage - book.currentPage;
      await db.books.put(row);
      if (delta > 0) await db.readingLog.add({ bookId: row.id!, date: today, pages: delta });
    }
    onSaved?.(id!);
    onClose();
  };

  return (
    <Modal title={isNew ? 'Add book' : 'Edit book'} onClose={onClose}>
      <form className="form" onSubmit={save}>
        {isNew && <OpenLibrarySearch initial="" onPick={pick} />}
        <div className="form-cover-row">
          {b.coverUrl ? <img className="cover cover-md" src={b.coverUrl} alt={`Cover of ${b.title}`} /> : <span className="cover-ph cover-md" />}
          <div className="grow form">
            <label>
              Title
              <input value={b.title} onChange={(e) => set('title', e.target.value)} required />
            </label>
            <label>
              Author
              <input value={b.author} onChange={(e) => set('author', e.target.value)} />
            </label>
          </div>
        </div>
        <div className="form-row">
          <label>
            Shelf
            <select value={b.status} onChange={(e) => setStatus(e.target.value as BookStatus)}>
              {(Object.keys(BOOK_STATUS_LABEL) as BookStatus[]).map((v) => (
                <option key={v} value={v}>
                  {BOOK_STATUS_LABEL[v]}
                </option>
              ))}
            </select>
          </label>
          <label>
            Total pages
            <input type="number" min={0} value={b.totalPages || ''} onChange={(e) => set('totalPages', Number(e.target.value))} />
          </label>
          <label>
            Current page
            <input type="number" min={0} value={b.currentPage || ''} onChange={(e) => set('currentPage', Number(e.target.value))} />
          </label>
        </div>
        <div className="form-row">
          <label>
            Started
            <input type="date" value={b.startDate ?? ''} onChange={(e) => set('startDate', e.target.value)} />
          </label>
          <label>
            Finished
            <input type="date" value={b.finishDate ?? ''} onChange={(e) => set('finishDate', e.target.value)} />
          </label>
        </div>
        <div className="field">
          <span>Categories</span>
          <CategoryPicker value={b.categoryIds} onChange={(ids) => set('categoryIds', ids)} />
        </div>
        <label>
          Subjects <span className="muted small">(from Open Library; comma-separated)</span>
          <input value={subjectsText} onChange={(e) => setSubjectsText(e.target.value)} />
        </label>
        <label>
          Cover image URL
          <input value={b.coverUrl ?? ''} onChange={(e) => set('coverUrl', e.target.value)} placeholder="https://…" />
        </label>
        <div className="field">
          <span>Rating</span>
          <Stars value={b.rating} onChange={(v) => set('rating', v)} />
        </div>
        <label>
          Notes
          <textarea rows={3} value={b.notes} onChange={(e) => set('notes', e.target.value)} />
        </label>
        {!isNew && <p className="muted small">Quotes, key ideas, themes and the journal are on the book’s page.</p>}
        <div className="row between">
          {!isNew ? (
            <button
              type="button"
              className="btn btn-danger"
              onClick={async () => {
                if (!confirm(`Delete "${book.title}", its reading log and its journal? This can’t be undone.`)) return;
                await deleteBook(book);
                onClose();
                if (location.hash.startsWith('#/books/')) location.hash = '#/books';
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
