import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import { useSetting } from '../lib/hooks';
import {
  KIND_LABEL,
  RECS_KEY,
  addRecToWantToRead,
  markAlreadyRead,
  markNotInterested,
  recsStatus,
  refreshRecommendations,
  undoRecAction,
  type CachedRec,
  type RecsCache,
} from '../lib/recs';
import { BooksNav } from '../components/BooksNav';
import { Empty, PageDate } from '../components/ui';
import { Icon } from '../components/Icon';

const DONE_LABEL = {
  added: 'Added to Want to Read',
  'already-read': 'Added to your Read shelf',
  'not-interested': 'Not interested — won’t be suggested again',
} as const;

export default function Recommendations() {
  const cache = useSetting<RecsCache | null>(RECS_KEY, null);
  const bookCount = useLiveQuery(() => db.books.count(), []) ?? 0;
  const ratedRead = useLiveQuery(() => db.books.where('status').equals('finished').count(), []) ?? 0;
  const [status, setStatus] = useState<{ configured: boolean; local: boolean } | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [showDone, setShowDone] = useState(false);

  useEffect(() => {
    void recsStatus().then(setStatus);
  }, []);

  const refresh = async () => {
    setBusy(true);
    setError('');
    try {
      await refreshRecommendations();
      setStatus(await recsStatus());
    } catch (e) {
      setError((e as Error).message);
      setStatus(await recsStatus());
    } finally {
      setBusy(false);
    }
  };

  const recs = cache?.recommendations ?? [];
  const open = recs.filter((r) => !r.done);
  const done = recs.filter((r) => r.done);
  const groups = (['loved', 'gap', 'stretch'] as const).map((k) => ({ kind: k, items: open.filter((r) => r.kind === k) }));

  return (
    <div className="page">
      <header className="page-head row between wrap">
        <PageDate />
        <button className="btn btn-primary" onClick={refresh} disabled={busy}>
          {busy ? <span className="spinner" /> : <Icon name="repeat" size={16} />} {busy ? 'Thinking…' : 'Refresh recommendations'}
        </button>
      </header>
      <BooksNav />

      {status === null && <p className="err">Couldn’t reach the local server. Make sure “npm run dev” is running.</p>}
      {status?.configured === false && <SetupCard />}
      {status?.configured && !status.local && (
        <p className="banner">You’re viewing from another device. Refreshing only works from this computer (localhost), so your API key can’t be used by others on your network.</p>
      )}
      {busy && (
        <p className="muted">
          Claude is reading your {bookCount} books, ratings and reflections. This usually takes 30–90 seconds.
        </p>
      )}
      {error && <p className="err">{error}</p>}

      {!cache ? (
        status?.configured && (
          <Empty>
            {ratedRead < 3
              ? 'Tip: rate and reflect on a few books you’ve read first — recommendations get much better. Then press Refresh recommendations.'
              : 'No recommendations yet. Press Refresh recommendations to generate them. They’re saved here until you refresh again.'}
          </Empty>
        )
      ) : (
        <>
          <p className="muted small">
            Generated {new Date(cache.generatedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })} from {cache.bookCount} books
            {cache.model && ` · ${cache.model}`}. These stay until you press Refresh.
          </p>

          <section className="card profile">
            <h2>Your reading profile</h2>
            <p>{cache.profile.summary}</p>
            <div className="profile-grid">
              <div>
                <h3 className="section-label">Recurring themes</h3>
                <div className="row wrap gap-sm">
                  {cache.profile.recurringThemes.map((t) => (
                    <span key={t} className="chip chip-theme">
                      {t}
                    </span>
                  ))}
                </div>
              </div>
              <div>
                <h3 className="section-label">What you rate highly</h3>
                <p>{cache.profile.ratesHighly}</p>
              </div>
              <div>
                <h3 className="section-label">Blind spots</h3>
                <ul className="bullets">
                  {cache.profile.blindSpots.map((b) => (
                    <li key={b}>{b}</li>
                  ))}
                </ul>
              </div>
            </div>
          </section>

          {open.length === 0 && <Empty>You’ve handled every suggestion. Press Refresh recommendations for a new set.</Empty>}
          {groups.map(
            (g) =>
              g.items.length > 0 && (
                <section key={g.kind} className="rec-group">
                  <h2 className={`rec-kind kind-${g.kind}`}>{KIND_LABEL[g.kind]}</h2>
                  <div className="rec-grid">
                    {g.items.map((r) => (
                      <RecCard key={`${r.title}|${r.author}`} rec={r} />
                    ))}
                  </div>
                </section>
              ),
          )}

          {done.length > 0 && (
            <section className="rec-group">
              <button className="link-btn" onClick={() => setShowDone(!showDone)}>
                {showDone ? 'Hide' : 'Show'} {done.length} handled suggestion{done.length > 1 ? 's' : ''}
              </button>
              {showDone && (
                <ul className="plain-list done-list">
                  {done.map((r) => (
                    <li key={`${r.title}|${r.author}`} className="row between wrap">
                      <span>
                        <em>{r.title}</em> — {r.author} <span className="muted small">· {DONE_LABEL[r.done!]}</span>
                      </span>
                      <button className="btn btn-small" onClick={() => undoRecAction(r)}>
                        Undo
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
}

function RecCard({ rec }: { rec: CachedRec }) {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  };
  return (
    <article className={`card rec-card kind-${rec.kind}`}>
      <div>
        <h3>{rec.title}</h3>
        <div className="muted small">{rec.author}</div>
      </div>
      <div className="row wrap gap-sm">
        <span className="chip chip-cat">{rec.category}</span>
        {rec.kind === 'stretch' && <span className="chip chip-warn">Stretch pick</span>}
      </div>
      <p className="rec-why">{rec.why}</p>
      <div className="row wrap gap-sm rec-actions">
        <button className="btn btn-small btn-primary" disabled={busy} onClick={() => act(() => addRecToWantToRead(rec))}>
          <Icon name="plus" size={14} /> Want to Read
        </button>
        <button className="btn btn-small" disabled={busy} onClick={() => act(async () => navigate(`/books/${await markAlreadyRead(rec)}`))}>
          <Icon name="check" size={14} /> Already read
        </button>
        <button className="btn btn-small btn-ghost" disabled={busy} onClick={() => act(() => markNotInterested(rec))}>
          Not interested
        </button>
      </div>
    </article>
  );
}

function SetupCard() {
  return (
    <section className="card setup">
      <h2>Connect Claude to get recommendations</h2>
      <p>Recommendations use the Anthropic API. Your key stays on this computer: the local server reads it and the browser never sees it.</p>
      <ol>
        <li>
          Sign in at <strong>console.anthropic.com</strong> (an Anthropic Console account, separate from claude.ai) and open <strong>Settings → API keys</strong>.
          Click <strong>Create key</strong> and copy it. The account needs API credits (Settings → Billing).
        </li>
        <li>
          In the <code>daily-hub</code> folder, create a file named <code>.env</code> (you can copy <code>.env.example</code>) containing one line:
          <pre>ANTHROPIC_API_KEY=sk-ant-…your key…</pre>
        </li>
        <li>Come back here and press <strong>Refresh recommendations</strong> — no restart needed.</li>
      </ol>
      <p className="muted small">
        Each refresh sends your book list, ratings, themes and reflections to Anthropic to generate suggestions. See the README for details.{' '}
        <Link to="/books">Back to your library</Link>
      </p>
    </section>
  );
}
