import { useState } from 'react';
import type { Book } from '../db';
import { updateBookPage } from '../lib/books';
import { ProgressBar } from './ui';

export function BookProgress({ book, today }: { book: Book; today: string }) {
  const [page, setPage] = useState('');
  const pct = book.totalPages ? Math.round((book.currentPage / book.totalPages) * 100) : 0;
  return (
    <div className="book-progress">
      <ProgressBar value={book.currentPage} max={book.totalPages} label={`${book.title} progress`} />
      <div className="row between wrap">
        <span className="muted small">
          p. {book.currentPage}
          {book.totalPages ? ` of ${book.totalPages} · ${pct}%` : ''}
        </span>
        {book.status !== 'finished' && (
          <form
            className="row page-form"
            onSubmit={async (e) => {
              e.preventDefault();
              const n = Number(page);
              if (!page || Number.isNaN(n)) return;
              await updateBookPage(book, n, today);
              setPage('');
            }}
          >
            <input
              type="number"
              inputMode="numeric"
              min={0}
              max={book.totalPages || undefined}
              value={page}
              onChange={(e) => setPage(e.target.value)}
              placeholder="page"
              aria-label={`Current page of ${book.title}`}
            />
            <button className="btn btn-small" type="submit">
              Update
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
