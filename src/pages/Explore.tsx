import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type ResearchKind } from '../db';
import { CONCEPT_BY_ID, type Concept } from '../lib/daily';
import { markSaved, saveNotes, useConceptStatus } from '../lib/concepts';
import {
  addBookToWantToRead,
  CACHE_DAYS,
  cachedSection,
  fetchBooks,
  fetchNews,
  fetchPapers,
  fetchPodcasts,
  fetchReference,
  goDeeper,
  referenceHints,
  searchTerm,
  toggleSaved,
  videoLinks,
  type BookHit,
  type Cached,
  type DeeperResult,
  type NewsItem,
  type Paper,
  type PodcastEpisode,
  type ReferenceResult,
} from '../lib/explore';
import { coverUrl } from '../lib/openLibrary';
import { formatShort, toISO } from '../lib/dates';
import { ConceptDetails, ExtLink, fieldClass } from '../components/ConceptCard';
import { Empty, PageDate, Tabs } from '../components/ui';

/** Load one section with its own loading/error state, so one failing source never breaks the page. */
function useSection<T>(conceptId: string, section: string, fetcher: () => Promise<T>) {
  const [state, setState] = useState<{ loading: boolean; error?: string; result?: Cached<T> }>({ loading: true });
  const run = useCallback(
    (force = false) => {
      setState((s) => ({ ...s, loading: true, error: undefined }));
      cachedSection(conceptId, section, fetcher, force)
        .then((result) => setState({ loading: false, result }))
        .catch((e: Error) => setState({ loading: false, error: e.message }));
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [conceptId, section],
  );
  useEffect(() => run(), [run]);
  return { ...state, refresh: () => run(true) };
}

function Section({
  title,
  children,
  state,
  count,
  onRefresh,
}: {
  title: string;
  children: ReactNode;
  state?: { loading: boolean; error?: string; result?: Cached<unknown> };
  count?: number;
  onRefresh?: () => void;
}) {
  return (
    <section className="card explore-section">
      <div className="row between explore-section-head">
        <h2>{title}</h2>
        {state?.result && onRefresh && (
          <span className="muted small">
            {state.result.stale ? 'Offline copy from ' : 'Updated '}
            {formatShort(toISO(new Date(state.result.fetchedAt)))} ·{' '}
            <button className="link-btn" onClick={onRefresh} disabled={state.loading}>
              Refresh
            </button>
          </span>
        )}
      </div>
      {state?.loading && !state.result ? (
        <p className="muted loading-line">
          <span className="spinner" /> Loading…
        </p>
      ) : state?.error && !state.result ? (
        <div className="explore-error">
          <p className="muted">This source isn’t available right now: {state.error}</p>
          {onRefresh && (
            <button className="btn btn-small" onClick={onRefresh}>
              Try again
            </button>
          )}
        </div>
      ) : count === 0 ? null : (
        children
      )}
      {count === 0 && !state?.loading && children}
    </section>
  );
}

function SaveButton({ conceptId, kind, title, url, detail }: { conceptId: string; kind: ResearchKind; title: string; url: string; detail?: string }) {
  const saved = useLiveQuery(
    () => db.savedResearch.where('url').equals(url).filter((r) => r.conceptId === conceptId).count(),
    [url, conceptId],
  );
  return (
    <button
      className={`btn btn-small ${saved ? 'btn-on' : ''}`}
      aria-pressed={!!saved}
      onClick={() => void toggleSaved(conceptId, { kind, title, url, detail })}
    >
      {saved ? 'Saved ✓' : 'Save'}
    </button>
  );
}

export default function ExplorePage() {
  const { id = '' } = useParams();
  const concept = CONCEPT_BY_ID.get(id);
  if (!concept) {
    return (
      <div className="page">
        <header className="page-head">
          <PageDate />
        </header>
        <Empty>
          That concept isn’t in the library. <Link to="/learn">Back to Learn</Link>
        </Empty>
      </div>
    );
  }
  return <ExploreConcept key={concept.id} concept={concept} />;
}

function ExploreConcept({ concept }: { concept: Concept }) {
  const q = searchTerm(concept);
  const status = useConceptStatus(concept.id);
  const saved = !!status?.savedAt;
  return (
    <div className="page explore">
      <header className="page-head">
        <PageDate />
      </header>
      <p className="small">
        <Link to="/learn">← Learn</Link>
      </p>

      <article className="card concept-card explore-hero">
        <div className="eyebrow">Explore this concept</div>
        <div className="concept-head">
          <h1 className="explore-title">{concept.title}</h1>
          <span className={`chip ${fieldClass(concept.field)}`}>{concept.field}</span>
        </div>
        {concept.originator && <p className="muted small originator">{concept.originator}</p>}
        <p>{concept.explanation}</p>
        <p className="why">
          <strong>Why it matters:</strong> {concept.whyItMatters}
        </p>
        <ConceptDetails concept={concept} />
        <div className="card-actions">
          <button className={`btn ${saved ? 'btn-on' : ''}`} aria-pressed={saved} onClick={() => void markSaved(concept.id, !saved)}>
            {saved ? 'Saved for later ✓' : 'Save for later'}
          </button>
        </div>
      </article>

      <Notes conceptId={concept.id} />

      <Papers concept={concept} q={q} />
      <Reference concept={concept} q={q} />
      <Books concept={concept} q={q} />
      <Media concept={concept} q={q} />
      <News concept={concept} q={q} />
      <Deeper concept={concept} notes={status?.notes} />

      <p className="muted small">
        Search results come from free public services and are cached on this device for {CACHE_DAYS} days. Searched for “{q}”.
      </p>
    </div>
  );
}

// ---------- notes ----------

function Notes({ conceptId }: { conceptId: string }) {
  const [text, setText] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<'idle' | 'saving' | 'saved'>('idle');
  const lastSaved = useRef<string>('');

  // Read the stored notes once; after that the textarea is the source of truth.
  useEffect(() => {
    void db.conceptStatus.get(conceptId).then((st) => {
      lastSaved.current = st?.notes ?? '';
      setText(st?.notes ?? '');
    });
  }, [conceptId]);

  useEffect(() => {
    if (text === null || text === lastSaved.current) return;
    setSavedAt('saving');
    const t = setTimeout(() => {
      lastSaved.current = text;
      void saveNotes(conceptId, text).then(() => setSavedAt('saved'));
    }, 600);
    return () => clearTimeout(t);
  }, [text, conceptId]);

  return (
    <section className="card explore-section">
      <div className="row between explore-section-head">
        <h2>My notes</h2>
        <span className="muted small">{savedAt === 'saving' ? 'Saving…' : savedAt === 'saved' ? 'Saved' : 'Saves automatically'}</span>
      </div>
      <textarea
        className="notes-box"
        rows={5}
        value={text ?? ''}
        disabled={text === null}
        placeholder="Your own thoughts: where you’ve seen this, whether you agree, what it changes…"
        onChange={(e) => setText(e.target.value)}
        aria-label="My notes on this concept"
      />
    </section>
  );
}

// ---------- 1. papers ----------

function Papers({ concept, q }: { concept: Concept; q: string }) {
  const [mode, setMode] = useState<'foundational' | 'recent'>('foundational');
  const foundational = useSection(concept.id, 'papers-foundational', () => fetchPapers(q, 'foundational'));
  const recent = useSection(concept.id, 'papers-recent', () => fetchPapers(q, 'recent'));
  const cur = mode === 'foundational' ? foundational : recent;
  const list = cur.result?.data.papers ?? [];
  return (
    <Section title="Research papers" state={cur} onRefresh={cur.refresh}>
      <Tabs
        value={mode}
        onChange={setMode}
        options={[
          { value: 'foundational', label: 'Foundational' },
          { value: 'recent', label: 'Recent (last 5 years)' },
        ]}
      />
      {cur.loading && !cur.result ? null : list.length === 0 ? (
        <p className="muted">
          No papers found for “{q}”.{' '}
          <ExtLink href={`https://scholar.google.com/scholar?q=${encodeURIComponent(`"${q}"`)}`}>Try Google Scholar</ExtLink>.
        </p>
      ) : (
        <ul className="result-list">
          {list.map((p) => (
            <PaperRow key={p.url} paper={p} conceptId={concept.id} />
          ))}
        </ul>
      )}
      <p className="muted small">
        {mode === 'foundational' ? 'Most cited papers older than five years.' : 'Most cited papers from the last five years.'} From{' '}
        {list[0]?.source ?? 'OpenAlex'}.
      </p>
    </Section>
  );
}

function PaperRow({ paper: p, conceptId }: { paper: Paper; conceptId: string }) {
  const authors = p.authors.length > 3 ? `${p.authors.slice(0, 3).join(', ')} et al.` : p.authors.join(', ');
  const detail = [authors, p.year, `${p.citations.toLocaleString()} citations`].filter(Boolean).join(' · ');
  return (
    <li className="result">
      <div className="result-main">
        <ExtLink href={p.pdfUrl ?? p.url} className="result-title">
          {p.title}
        </ExtLink>
        {p.pdfUrl && <span className="chip chip-free">Free PDF</span>}
        <div className="muted small">{detail}</div>
        {p.abstract && <p className="small result-snippet">{p.abstract}</p>}
        {p.pdfUrl && (
          <ExtLink href={p.url} className="small">
            Publisher page
          </ExtLink>
        )}
      </div>
      <SaveButton conceptId={conceptId} kind="paper" title={p.title} url={p.pdfUrl ?? p.url} detail={detail} />
    </li>
  );
}

// ---------- 2. encyclopedias ----------

function Reference({ concept, q }: { concept: Concept; q: string }) {
  const hints = referenceHints(concept);
  const s = useSection(concept.id, 'reference', () => fetchReference(q, hints.wiki, hints.sep));
  const d = s.result?.data as (ReferenceResult & { errors: string[] }) | undefined;
  const enc = encodeURIComponent(q);
  return (
    <Section title="Encyclopedia and explainers" state={s} onRefresh={s.refresh}>
      {d && (
        <div className="stack-sm">
          {d.wikipedia ? (
            <div className="wiki-summary">
              {d.wikipedia.thumbnail && <img src={d.wikipedia.thumbnail} alt="" className="wiki-thumb" loading="lazy" />}
              <div>
                <div className="row between">
                  <strong>Wikipedia: {d.wikipedia.title}</strong>
                  <SaveButton conceptId={concept.id} kind="reference" title={`Wikipedia: ${d.wikipedia.title}`} url={d.wikipedia.url} />
                </div>
                <p className="small">{d.wikipedia.extract}</p>
                <ExtLink href={d.wikipedia.url} className="small">
                  Read on Wikipedia →
                </ExtLink>
              </div>
            </div>
          ) : hints.wikiSectionUrl ? (
            <RefRow conceptId={concept.id} label="Wikipedia" title="Section on Wikipedia" url={hints.wikiSectionUrl} />
          ) : (
            <p className="muted small">
              No Wikipedia article with this title. <ExtLink href={`https://en.wikipedia.org/w/index.php?search=${enc}`}>Search Wikipedia</ExtLink>
            </p>
          )}
          {d.sep.length ? (
            d.sep.map((e) => <RefRow key={e.url} conceptId={concept.id} label="Stanford Encyclopedia" title={e.title} url={e.url} />)
          ) : (
            <p className="muted small">
              No Stanford Encyclopedia of Philosophy entry with this name.{' '}
              <ExtLink href={`https://plato.stanford.edu/search/searcher.py?query=${enc}`}>Search the SEP</ExtLink>
            </p>
          )}
          {d.iep.length ? (
            d.iep.map((e) => <RefRow key={e.url} conceptId={concept.id} label="Internet Encyclopedia" title={e.title} url={e.url} />)
          ) : (
            <p className="muted small">
              No Internet Encyclopedia of Philosophy entry with this name.{' '}
              <ExtLink href={`https://iep.utm.edu/?s=${enc}`}>Search the IEP</ExtLink>
            </p>
          )}
          {d.errors.length > 0 && <p className="muted small">Some sources didn’t respond: {d.errors.join('; ')}</p>}
        </div>
      )}
    </Section>
  );
}

function RefRow({ conceptId, label, title, url }: { conceptId: string; label: string; title: string; url: string }) {
  return (
    <div className="result ref-row">
      <div className="result-main">
        <span className="muted small">{label}</span>
        <div>
          <ExtLink href={url} className="result-title">
            {title === 'Linked entry' ? url.replace('https://', '') : title}
          </ExtLink>
        </div>
      </div>
      <SaveButton conceptId={conceptId} kind="reference" title={`${label}: ${title}`} url={url} />
    </div>
  );
}

// ---------- 3. books ----------

function Books({ concept, q }: { concept: Concept; q: string }) {
  const s = useSection(concept.id, 'books', () => fetchBooks(concept, q));
  const list = s.result?.data ?? [];
  return (
    <Section title="Books" state={s} onRefresh={s.refresh}>
      {list.length === 0 ? (
        <p className="muted">
          No books found on Open Library for “{q}”.{' '}
          <ExtLink href={`https://openlibrary.org/search?q=${encodeURIComponent(q)}`}>Search Open Library</ExtLink>
        </p>
      ) : (
        <ul className="result-list">
          {list.map((b) => (
            <BookRow key={b.olKey} book={b} conceptId={concept.id} />
          ))}
        </ul>
      )}
    </Section>
  );
}

function BookRow({ book: b, conceptId }: { book: BookHit; conceptId: string }) {
  const [state, setState] = useState<'idle' | 'added' | 'exists'>('idle');
  const url = `https://openlibrary.org${b.olKey}`;
  const detail = [b.author, b.year].filter(Boolean).join(' · ');
  const cover = coverUrl(b.coverId, 'S');
  return (
    <li className="result book-hit">
      {cover ? <img src={cover} alt="" className="cover" width={40} height={60} loading="lazy" /> : <div className="cover-ph" style={{ width: 40, height: 60 }}>{b.title[0]}</div>}
      <div className="result-main">
        <ExtLink href={url} className="result-title">
          {b.title}
        </ExtLink>
        <div className="muted small">{detail}</div>
      </div>
      <div className="result-actions">
        <button
          className={`btn btn-small ${state !== 'idle' ? 'btn-on' : ''}`}
          disabled={state !== 'idle'}
          onClick={() => void addBookToWantToRead(b).then(setState)}
        >
          {state === 'added' ? 'Added ✓' : state === 'exists' ? 'In your books' : 'Add to Want to Read'}
        </button>
        <SaveButton conceptId={conceptId} kind="book" title={b.title} url={url} detail={detail} />
      </div>
    </li>
  );
}

// ---------- 4. videos & podcasts ----------

function Media({ concept, q }: { concept: Concept; q: string }) {
  const s = useSection(concept.id, 'podcasts', () => fetchPodcasts(q));
  const episodes: PodcastEpisode[] = s.result?.data ?? [];
  return (
    <Section title="Videos and podcasts">
      <div className="link-grid">
        {videoLinks(q).map((l) => (
          <div key={l.url} className="link-tile">
            <ExtLink href={l.url}>{l.label} ↗</ExtLink>
            <SaveButton conceptId={concept.id} kind={l.label.startsWith('YouTube') ? 'video' : 'podcast'} title={`${l.label}: ${q}`} url={l.url} />
          </div>
        ))}
      </div>
      <h3 className="subhead">Podcast episodes</h3>
      {s.loading && !s.result ? (
        <p className="muted loading-line">
          <span className="spinner" /> Loading…
        </p>
      ) : s.error && !s.result ? (
        <p className="muted small">Apple Podcasts search isn’t available right now: {s.error}</p>
      ) : episodes.length === 0 ? (
        <p className="muted small">No episodes found. Use the podcast searches above.</p>
      ) : (
        <ul className="result-list">
          {episodes.map((e) => {
            const detail = [e.show, e.date && formatShort(e.date), e.minutes && `${e.minutes} min`].filter(Boolean).join(' · ');
            return (
              <li key={e.url} className="result">
                <div className="result-main">
                  <ExtLink href={e.url} className="result-title">
                    {e.title}
                  </ExtLink>
                  <div className="muted small">{detail}</div>
                </div>
                <SaveButton conceptId={concept.id} kind="podcast" title={e.title} url={e.url} detail={detail} />
              </li>
            );
          })}
        </ul>
      )}
      <p className="muted small">Episodes from Apple Podcasts search; titles matching the phrase aren’t always about the idea.</p>
    </Section>
  );
}

// ---------- 5. news ----------

function News({ concept, q }: { concept: Concept; q: string }) {
  const s = useSection(concept.id, 'news', () => fetchNews(q));
  const list: NewsItem[] = s.result?.data ?? [];
  return (
    <Section title="In the news" state={s} onRefresh={s.refresh}>
      {list.length === 0 ? (
        <p className="muted">No recent articles mention “{q}”.</p>
      ) : (
        <ul className="result-list">
          {list.map((n) => {
            const detail = [n.source, n.publishedAt && formatShort(toISO(new Date(n.publishedAt)))].filter(Boolean).join(' · ');
            return (
              <li key={n.url} className="result">
                <div className="result-main">
                  <ExtLink href={n.url} className="result-title">
                    {n.title}
                  </ExtLink>
                  <div className="muted small">{detail}</div>
                </div>
                <SaveButton conceptId={concept.id} kind="article" title={n.title} url={n.url} detail={detail} />
              </li>
            );
          })}
        </ul>
      )}
      <p className="muted small">From a Google News search for the exact phrase.</p>
    </Section>
  );
}

// ---------- 6. Go deeper with AI ----------

function Deeper({ concept, notes }: { concept: Concept; notes?: string }) {
  const cached = useLiveQuery(() => db.conceptAI.get(concept.id), [concept.id]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; code?: string } | null>(null);
  const result = cached?.result as DeeperResult | undefined;

  const run = () => {
    setBusy(true);
    setError(null);
    goDeeper(concept, notes)
      .catch((e: Error & { code?: string }) => setError({ message: e.message, code: e.code }))
      .finally(() => setBusy(false));
  };

  return (
    <section className="card explore-section deeper">
      <div className="row between explore-section-head">
        <h2>Go deeper with AI</h2>
        {result && (
          <span className="muted small">
            Generated {formatShort(toISO(new Date(cached!.generatedAt)))} ·{' '}
            <button className="link-btn" onClick={run} disabled={busy}>
              Regenerate
            </button>
          </span>
        )}
      </div>
      {!result && !busy && (
        <>
          <p className="muted">
            Claude writes a deeper explanation, the main schools of thought, how this connects to books you’ve read and reflected on, and
            three questions to think about. It runs only when you click, and the result is saved here.
          </p>
          <button className="btn btn-primary" onClick={run}>
            Go deeper
          </button>
        </>
      )}
      {busy && (
        <p className="muted loading-line">
          <span className="spinner" /> Thinking it through… this can take a minute.
        </p>
      )}
      {error && (
        <div className="explore-error">
          <p>{error.message}</p>
          {error.code === 'no-key' && (
            <p className="muted small">
              It uses the same key as <Link to="/books/recommended">Recommended for me</Link>; see the README section “Setting up the API key”.
            </p>
          )}
        </div>
      )}
      {result && !busy && (
        <div className="deeper-body">
          {result.deeperExplanation.split(/\n\s*\n/).map((p, i) => (
            <p key={i}>{p}</p>
          ))}
          <h3 className="subhead">Schools of thought and debates</h3>
          <ul className="deeper-list">
            {result.debates.map((d) => (
              <li key={d.position}>
                <strong>{d.position}.</strong> {d.summary}
              </li>
            ))}
          </ul>
          <h3 className="subhead">Connections to your books</h3>
          {result.connections.length ? (
            <ul className="deeper-list">
              {result.connections.map((c) => (
                <li key={c.book}>
                  <strong>{c.book}:</strong> {c.connection}
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted small">No clear connections to the books you’ve read yet.</p>
          )}
          <h3 className="subhead">Questions to think about</h3>
          <ol className="deeper-list">
            {result.questions.map((qq) => (
              <li key={qq}>{qq}</li>
            ))}
          </ol>
          <p className="muted small">Written by {cached?.model || 'Claude'}. AI can make mistakes: check claims against the sources above.</p>
        </div>
      )}
    </section>
  );
}
