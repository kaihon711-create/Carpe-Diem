import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, setSetting, type Book, type BookStatus, type Category } from '../db';
import { useSetting, useToday } from '../lib/hooks';
import { BOOK_STATUS_LABEL, blankBook, deleteCategory, readingStats } from '../lib/books';
import { formatShort } from '../lib/dates';
import { BookProgress } from '../components/BookProgress';
import { BookForm } from '../components/BookForm';
import { BookCover, BooksNav } from '../components/BooksNav';
import { Empty, Modal, PageDate, ProgressBar, Stars, Stat, Tabs } from '../components/ui';
import { Icon } from '../components/Icon';

type Shelf = BookStatus | 'all';
type Sort = 'recent' | 'finished' | 'rating' | 'author' | 'title' | 'added';

const SORTS: { value: Sort; label: string }[] = [
  { value: 'recent', label: 'Recently active' },
  { value: 'finished', label: 'Date finished' },
  { value: 'rating', label: 'Rating' },
  { value: 'author', label: 'Author (A–Z)' },
  { value: 'title', label: 'Title (A–Z)' },
  { value: 'added', label: 'Date added' },
];

const lastName = (a: string) => a.split(',')[0].trim().split(' ').pop()?.toLowerCase() ?? '';

function sortBooks(list: Book[], sort: Sort) {
  const byDate = (a?: string, b?: string) => (b ?? '').localeCompare(a ?? '');
  return [...list].sort((a, b) => {
    switch (sort) {
      case 'finished':
        return byDate(a.finishDate, b.finishDate) || a.title.localeCompare(b.title);
      case 'rating':
        return b.rating - a.rating || byDate(a.finishDate, b.finishDate);
      case 'author':
        return lastName(a.author).localeCompare(lastName(b.author)) || a.title.localeCompare(b.title);
      case 'title':
        return a.title.localeCompare(b.title);
      case 'added':
        return b.createdAt - a.createdAt;
      default:
        return byDate(a.finishDate ?? a.startDate, b.finishDate ?? b.startDate) || b.updatedAt - a.updatedAt;
    }
  });
}

export default function BooksPage() {
  const today = useToday();
  const year = today.slice(0, 4);
  const books = useLiveQuery(() => db.books.toArray(), []);
  const categories = useLiveQuery(() => db.categories.orderBy('name').toArray(), []) ?? [];
  const stats = useLiveQuery(() => readingStats(today), [today]);
  const goal = useSetting<number>(`readingGoal-${year}`, 12);
  const [shelf, setShelf] = useState<Shelf>('reading');
  const [cat, setCat] = useState<number | ''>('');
  const [author, setAuthor] = useState('');
  const [minRating, setMinRating] = useState(0);
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<Sort>('recent');
  const [editing, setEditing] = useState<Book | null>(null);
  const [goalEdit, setGoalEdit] = useState(false);
  const [manageCats, setManageCats] = useState(false);

  const catName = useMemo(() => new Map(categories.map((c) => [c.id!, c.name])), [categories]);
  const authors = useMemo(
    () => Array.from(new Set((books ?? []).map((b) => b.author).filter(Boolean))).sort((a, b) => lastName(a).localeCompare(lastName(b))),
    [books],
  );
  const counts = (s: BookStatus) => books?.filter((b) => b.status === s).length ?? 0;
  const needle = q.trim().toLowerCase();
  const shown = sortBooks(
    (books ?? []).filter(
      (b) =>
        (shelf === 'all' || b.status === shelf) &&
        (cat === '' || b.categoryIds.includes(cat)) &&
        (!author || b.author === author) &&
        b.rating >= minRating &&
        (!needle || `${b.title} ${b.author} ${b.themes.join(' ')} ${b.subjects.join(' ')}`.toLowerCase().includes(needle)),
    ),
    sort,
  );
  const filtered = cat !== '' || author || minRating > 0 || needle;

  return (
    <div className="page">
      <header className="page-head row between">
        <PageDate />
        <button className="btn btn-primary" onClick={() => setEditing(blankBook())}>
          <Icon name="plus" size={16} /> Add book
        </button>
      </header>
      <BooksNav />

      <section className="card goal-card">
        <div className="row between wrap">
          <h2>{year} reading goal</h2>
          {goalEdit ? (
            <form
              className="row"
              onSubmit={(e) => {
                e.preventDefault();
                const v = Number(new FormData(e.currentTarget).get('goal'));
                if (v > 0) void setSetting(`readingGoal-${year}`, Math.round(v));
                setGoalEdit(false);
              }}
            >
              <input name="goal" type="number" min={1} defaultValue={goal} aria-label="Books goal" className="tiny" autoFocus />
              <button className="btn btn-small btn-primary">Save</button>
            </form>
          ) : (
            <button className="btn btn-small" onClick={() => setGoalEdit(true)}>
              Edit goal
            </button>
          )}
        </div>
        <div className="goal-number">
          <strong>{stats?.finishedThisYear ?? 0}</strong> / {goal} books
        </div>
        <ProgressBar value={stats?.finishedThisYear ?? 0} max={goal} label="Reading goal" />
      </section>

      <div className="stats-row">
        <Stat value={stats?.finishedThisYear ?? 0} label={`finished in ${year}`} />
        <Stat value={(stats?.pagesThisYear ?? 0).toLocaleString()} label="pages read this year" />
        <Stat
          value={
            <span className="streak">
              <Icon name="flame" /> {stats?.streak ?? 0}
            </span>
          }
          label="reading streak (days)"
        />
      </div>

      <Tabs<Shelf>
        value={shelf}
        onChange={setShelf}
        options={[
          { value: 'reading', label: `${BOOK_STATUS_LABEL.reading} (${counts('reading')})` },
          { value: 'want', label: `${BOOK_STATUS_LABEL.want} (${counts('want')})` },
          { value: 'finished', label: `${BOOK_STATUS_LABEL.finished} (${counts('finished')})` },
          { value: 'abandoned', label: `Abandoned (${counts('abandoned')})` },
          { value: 'all', label: `All (${books?.length ?? 0})` },
        ]}
      />

      <div className="filters">
        <label className="search">
          <Icon name="search" size={16} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search title, author, theme…" aria-label="Search books" />
        </label>
        <select value={cat} onChange={(e) => setCat(e.target.value ? Number(e.target.value) : '')} aria-label="Filter by category">
          <option value="">All categories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <select value={author} onChange={(e) => setAuthor(e.target.value)} aria-label="Filter by author">
          <option value="">All authors</option>
          {authors.map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </select>
        <select value={minRating} onChange={(e) => setMinRating(Number(e.target.value))} aria-label="Minimum rating">
          <option value={0}>Any rating</option>
          {[5, 4, 3, 2, 1].map((n) => (
            <option key={n} value={n}>
              {n === 5 ? '★★★★★ only' : `${'★'.repeat(n)} & up`}
            </option>
          ))}
        </select>
        <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort books">
          {SORTS.map((s) => (
            <option key={s.value} value={s.value}>
              Sort: {s.label}
            </option>
          ))}
        </select>
        <button className="btn" onClick={() => setManageCats(true)}>
          Categories
        </button>
      </div>

      {shown.length === 0 ? (
        <Empty>{filtered ? 'No books match these filters.' : 'No books on this shelf yet.'}</Empty>
      ) : (
        <div className="book-grid">
          {shown.map((b) => (
            <BookCard key={b.id} book={b} today={today} catName={catName} onEdit={() => setEditing(b)} onCat={setCat} />
          ))}
        </div>
      )}

      {editing && <BookForm book={editing} today={today} onClose={() => setEditing(null)} />}
      {manageCats && <CategoryManager categories={categories} books={books ?? []} onClose={() => setManageCats(false)} />}
    </div>
  );
}

function BookCard({
  book,
  today,
  catName,
  onEdit,
  onCat,
}: {
  book: Book;
  today: string;
  catName: Map<number, string>;
  onEdit: () => void;
  onCat: (id: number) => void;
}) {
  const reflections = book.quotes.length + (book.reflection.keyIdeas.trim() ? 1 : 0);
  return (
    <article className="card book-card">
      <div className="book-card-top">
        <Link to={`/books/${book.id}`} className="cover-link" tabIndex={-1} aria-hidden="true">
          <BookCover url={book.coverUrl} title={book.title} />
        </Link>
        <div className="grow">
          <div className="row between top">
            <h3>
              <Link to={`/books/${book.id}`}>{book.title}</Link>
            </h3>
            <button className="icon-btn" onClick={onEdit} aria-label={`Edit ${book.title}`}>
              <Icon name="edit" size={16} />
            </button>
          </div>
          <div className="muted small">{book.author}</div>
          <div className="row wrap gap-sm mt-xs">
            <span className={`chip status-${book.status}`}>{BOOK_STATUS_LABEL[book.status]}</span>
            {book.rating > 0 && <Stars value={book.rating} />}
          </div>
        </div>
      </div>
      {(book.categoryIds.length > 0 || book.themes.length > 0) && (
        <div className="row wrap gap-sm">
          {book.categoryIds.map((id) =>
            catName.has(id) ? (
              <button key={id} className="chip chip-btn chip-cat" onClick={() => onCat(id)} title="Filter by this category">
                {catName.get(id)}
              </button>
            ) : null,
          )}
          {book.themes.slice(0, 4).map((t) => (
            <span key={t} className="chip chip-theme">
              #{t}
            </span>
          ))}
        </div>
      )}
      <div className="muted small">
        {book.startDate && `Started ${formatShort(book.startDate)}`}
        {book.startDate && book.finishDate && ' · '}
        {book.finishDate && `Finished ${formatShort(book.finishDate)}`}
      </div>
      {(book.status === 'reading' || (book.status === 'want' && book.currentPage > 0)) && <BookProgress book={book} today={today} />}
      {book.status === 'finished' && (
        <Link to={`/books/${book.id}`} className="link-btn">
          {reflections > 0 ? 'Open reflection' : 'Add a reflection'} →
        </Link>
      )}
    </article>
  );
}

function CategoryManager({ categories, books, onClose }: { categories: Category[]; books: Book[]; onClose: () => void }) {
  const [name, setName] = useState('');
  const count = (id: number) => books.filter((b) => b.categoryIds.includes(id)).length;
  return (
    <Modal title="Categories" onClose={onClose}>
      <p className="muted small">Group books however you like. A book can be in several categories.</p>
      <form
        className="row"
        onSubmit={async (e) => {
          e.preventDefault();
          const n = name.trim();
          if (!n || categories.some((c) => c.name.toLowerCase() === n.toLowerCase())) return;
          await db.categories.add({ name: n, createdAt: Date.now() });
          setName('');
        }}
      >
        <input className="grow" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Business, Philosophy, Fiction" aria-label="New category" autoFocus />
        <button className="btn btn-primary">Add</button>
      </form>
      <ul className="plain-list cat-list">
        {categories.length === 0 && <li className="muted">No categories yet.</li>}
        {categories.map((c) => (
          <li key={c.id} className="row between">
            <input
              defaultValue={c.name}
              aria-label={`Rename ${c.name}`}
              onBlur={(e) => {
                const v = e.target.value.trim();
                if (v && v !== c.name) void db.categories.update(c.id!, { name: v });
                else e.target.value = c.name;
              }}
            />
            <span className="muted small">{count(c.id!)} books</span>
            <button
              className="icon-btn"
              aria-label={`Delete ${c.name}`}
              onClick={async () => {
                if (confirm(`Delete the category "${c.name}"? Books stay in your library; they’re just removed from this category.`)) await deleteCategory(c);
              }}
            >
              <Icon name="trash" size={16} />
            </button>
          </li>
        ))}
      </ul>
    </Modal>
  );
}
