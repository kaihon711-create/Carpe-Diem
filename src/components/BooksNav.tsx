import { NavLink } from 'react-router-dom';

/** Sub-navigation shared by the Books pages. */
export function BooksNav() {
  return (
    <nav className="subnav" aria-label="Books sections">
      <NavLink to="/books" end>
        Library
      </NavLink>
      <NavLink to="/books/insights">Insights</NavLink>
      <NavLink to="/books/recommended">Recommended for me</NavLink>
    </nav>
  );
}

export function BookCover({ url, title, size = 'sm' }: { url?: string; title: string; size?: 'sm' | 'md' | 'lg' }) {
  return url ? (
    <img className={`cover cover-${size}`} src={url} alt={`Cover of ${title}`} loading="lazy" />
  ) : (
    <span className={`cover-ph cover-${size}`} aria-hidden="true">
      {title.slice(0, 1).toUpperCase()}
    </span>
  );
}
