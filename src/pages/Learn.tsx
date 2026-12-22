import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import { useStartDate, useToday } from '../lib/hooks';
import { formatShort, toISO } from '../lib/dates';
import { CONCEPT_BY_ID, CONCEPTS, datesBack, WORD_BY_ID, WORDS, wordForDate, type Word } from '../lib/daily';
import { conceptOfDay, markKnown, markSaved } from '../lib/concepts';
import { RESEARCH_KIND_LABEL } from '../lib/explore';
import { dueWords, markReviewAgain, passReview, REVIEW_INTERVALS } from '../lib/srs';
import { WordCard } from '../components/WordCard';
import { ConceptCard, ExtLink } from '../components/ConceptCard';
import { FactCard } from '../components/FactCard';
import { FACT_BY_ID, FACTS } from '../lib/facts';
import { Empty, PageDate, Stat, Tabs } from '../components/ui';
import { Icon } from '../components/Icon';

type Tab = 'review' | 'quiz' | 'words' | 'concepts' | 'saved' | 'known' | 'facts';

export default function LearnPage() {
  const today = useToday();
  const start = useStartDate(today);
  const [tab, setTab] = useState<Tab>('review');
  const dates = useMemo(() => datesBack(start, today), [start, today]);
  const progress = useLiveQuery(() => db.wordProgress.toArray(), []);
  const due = useLiveQuery(() => dueWords(today), [today, progress]);

  const known = progress?.filter((p) => p.status === 'known').length ?? 0;
  const learning = progress?.filter((p) => p.status === 'learning').length ?? 0;

  return (
    <div className="page">
      <header className="page-head">
        <PageDate />
      </header>
      <p className="muted">
          {WORDS.length} words and {CONCEPTS.length} concepts in your library. You’ve been learning here for {dates.length}{" "}
          day{dates.length === 1 ? "" : "s"}.
      </p>

      <div className="stats-row">
        <Stat value={due?.length ?? 0} label="due for review" />
        <Stat value={learning} label="learning" />
        <Stat value={known} label="known" />
      </div>

      <Tabs<Tab>
        value={tab}
        onChange={setTab}
        options={[
          { value: 'review', label: `Review${due?.length ? ` (${due.length})` : ''}` },
          { value: 'quiz', label: 'Quiz' },
          { value: 'words', label: 'Word archive' },
          { value: 'concepts', label: 'Concept archive' },
          { value: 'saved', label: 'Saved' },
          { value: 'known', label: 'Known concepts' },
          { value: 'facts', label: 'Fun facts' },
        ]}
      />

      {tab === 'review' && <Review dueIds={(due ?? []).map((d) => d.wordId)} upcoming={learning - (due?.length ?? 0)} />}
      {tab === 'quiz' && <Quiz dates={dates} progressIds={(progress ?? []).map((p) => p.wordId)} />}
      {tab === 'words' && <WordArchive dates={dates} />}
      {tab === 'concepts' && <ConceptArchive />}
      {tab === 'saved' && <SavedConcepts />}
      {tab === 'known' && <KnownConcepts />}
      {tab === 'facts' && <FunFacts />}
    </div>
  );
}

function Review({ dueIds, upcoming }: { dueIds: string[]; upcoming: number }) {
  const [revealed, setRevealed] = useState(false);
  const word = dueIds.length ? WORD_BY_ID.get(dueIds[0]) : undefined;

  if (!word) {
    return (
      <section className="card">
        <h2>All caught up</h2>
        <p className="muted">
          No words are due right now.
          {upcoming > 0 && ` ${upcoming} word${upcoming === 1 ? ' is' : 's are'} scheduled for later.`} Words you mark
          “Review again” come back after {REVIEW_INTERVALS.join(', ')} days.
        </p>
      </section>
    );
  }

  return (
    <section className="card flashcard">
      <div className="eyebrow">
        {dueIds.length} to review
      </div>
      <h3 className="word">{word.word}</h3>
      <div className="muted">
        /{word.pronunciation}/ · {word.partOfSpeech}
      </div>
      {revealed ? (
        <>
          <p className="definition">{word.definition}</p>
          <p className="example">“{word.example}”</p>
          <div className="card-actions">
            <button
              className="btn btn-primary"
              onClick={async () => {
                setRevealed(false);
                await passReview(word.id);
              }}
            >
              Got it
            </button>
            <button
              className="btn"
              onClick={async () => {
                setRevealed(false);
                await markReviewAgain(word.id);
              }}
            >
              Review again
            </button>
          </div>
        </>
      ) : (
        <>
          <p className="muted">Do you remember what it means?</p>
          <button className="btn btn-primary" onClick={() => setRevealed(true)}>
            Show definition
          </button>
        </>
      )}
    </section>
  );
}

interface Question {
  word: Word;
  mode: 'def-to-word' | 'word-to-def';
  choices: Word[];
}

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function buildQuiz(pool: Word[]): Question[] {
  return shuffle(pool)
    .slice(0, 5)
    .map((word, i) => {
      const distractors = shuffle(WORDS.filter((w) => w.id !== word.id)).slice(0, 3);
      return { word, mode: i % 2 === 0 ? 'def-to-word' : 'word-to-def', choices: shuffle([word, ...distractors]) };
    });
}

function Quiz({ dates, progressIds }: { dates: string[]; progressIds: string[] }) {
  const pool = useMemo(() => {
    const ids = new Set([...dates.map((d) => wordForDate(d).id), ...progressIds]);
    return [...ids].map((id) => WORD_BY_ID.get(id)).filter((w): w is Word => !!w);
  }, [dates, progressIds]);

  const [questions, setQuestions] = useState<Question[] | null>(null);
  const [index, setIndex] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const [missed, setMissed] = useState<Word[]>([]);
  const [score, setScore] = useState(0);
  const [queued, setQueued] = useState(false);

  const start = () => {
    setQuestions(buildQuiz(pool));
    setIndex(0);
    setPicked(null);
    setMissed([]);
    setScore(0);
    setQueued(false);
  };

  if (!questions) {
    return (
      <section className="card">
        <h2>Quick quiz</h2>
        <p className="muted">
          Up to 5 questions drawn from the {pool.length} word{pool.length === 1 ? '' : 's'} you’ve seen so far.
          {pool.length < 5 && ' The quiz grows as you see more words.'}
        </p>
        <button className="btn btn-primary" onClick={start} disabled={pool.length === 0}>
          Start quiz
        </button>
      </section>
    );
  }

  if (index >= questions.length) {
    return (
      <section className="card">
        <h2>
          You scored {score} / {questions.length}
        </h2>
        {missed.length > 0 ? (
          <>
            <p className="muted">Missed: {missed.map((w) => w.word).join(', ')}</p>
            <button
              className="btn"
              disabled={queued}
              onClick={async () => {
                for (const w of missed) await markReviewAgain(w.id);
                setQueued(true);
              }}
            >
              {queued ? 'Added to review ✓' : 'Add missed words to review'}
            </button>
          </>
        ) : (
          <p className="muted">Perfect score.</p>
        )}
        <div className="card-actions">
          <button className="btn btn-primary" onClick={start}>
            Try another
          </button>
        </div>
      </section>
    );
  }

  const q = questions[index];
  const answer = (id: string) => {
    if (picked) return;
    setPicked(id);
    if (id === q.word.id) setScore((s) => s + 1);
    else setMissed((m) => [...m, q.word]);
  };

  return (
    <section className="card quiz">
      <div className="eyebrow">
        Question {index + 1} of {questions.length}
      </div>
      {q.mode === 'def-to-word' ? (
        <>
          <p className="muted small">Which word means…</p>
          <p className="quiz-prompt">{q.word.definition}</p>
        </>
      ) : (
        <>
          <p className="muted small">What does this word mean?</p>
          <p className="quiz-prompt word">{q.word.word}</p>
        </>
      )}
      <div className="choices">
        {q.choices.map((c) => {
          const state = !picked ? '' : c.id === q.word.id ? 'correct' : c.id === picked ? 'wrong' : 'dim';
          return (
            <button key={c.id} className={`choice ${state}`} onClick={() => answer(c.id)} disabled={!!picked}>
              {q.mode === 'def-to-word' ? c.word : c.definition}
            </button>
          );
        })}
      </div>
      {picked && (
        <div className="card-actions">
          <span className="muted small">{picked === q.word.id ? 'Correct!' : `Answer: ${q.word.word}`}</span>
          <button
            className="btn btn-primary"
            onClick={() => {
              setPicked(null);
              setIndex((i) => i + 1);
            }}
          >
            {index + 1 === questions.length ? 'See score' : 'Next'}
          </button>
        </div>
      )}
    </section>
  );
}

function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <label className="search">
      <Icon name="search" size={16} />
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder} />
    </label>
  );
}

function WordArchive({ dates }: { dates: string[] }) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const needle = q.trim().toLowerCase();
  const items = dates
    .map((d) => ({ date: d, word: wordForDate(d) }))
    .filter(({ word }) => !needle || `${word.word} ${word.definition} ${word.example}`.toLowerCase().includes(needle));
  return (
    <section>
      <div className="filters">
        <SearchBox value={q} onChange={setQ} placeholder="Search past words…" />
      </div>
      {items.length === 0 ? (
        <Empty>No matches.</Empty>
      ) : (
        <ul className="archive">
          {items.map(({ date, word }) =>
            open === date ? (
              <li key={date}>
                <div className="archive-date">{formatShort(date)}</div>
                <WordCard word={word} compact />
                <button className="link-btn" onClick={() => setOpen(null)}>
                  Collapse
                </button>
              </li>
            ) : (
              <li key={date}>
                <button className="archive-row" onClick={() => setOpen(date)}>
                  <span className="archive-date">{formatShort(date)}</span>
                  <strong>{word.word}</strong>
                  <span className="muted ellipsis">{word.definition}</span>
                </button>
              </li>
            ),
          )}
        </ul>
      )}
    </section>
  );
}

function ConceptArchive() {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const days = useLiveQuery(() => db.conceptDays.reverse().toArray(), []);
  const statuses = useLiveQuery(() => db.conceptStatus.toArray(), []);
  const notesBy = new Map((statuses ?? []).map((st) => [st.conceptId, st.notes ?? '']));
  const needle = q.trim().toLowerCase();
  const items = (days ?? [])
    .map((d) => ({ date: d.date, concept: conceptOfDay(d) }))
    .filter((x): x is { date: string; concept: NonNullable<ReturnType<typeof conceptOfDay>> } => Boolean(x.concept))
    .filter(
      ({ concept: c }) =>
        !needle ||
        `${c.title} ${c.field} ${c.explanation} ${c.whyItMatters} ${notesBy.get(c.id) ?? ''}`.toLowerCase().includes(needle),
    );
  return (
    <section>
      <div className="filters">
        <SearchBox value={q} onChange={setQ} placeholder="Search past concepts and your notes…" />
      </div>
      {days === undefined ? null : items.length === 0 ? (
        <Empty>{needle ? 'No matches.' : 'Your concepts will appear here day by day.'}</Empty>
      ) : (
        <ul className="archive">
          {items.map(({ date, concept }) =>
            open === date ? (
              <li key={date}>
                <div className="archive-date">{formatShort(date)}</div>
                <ConceptCard concept={concept} compact />
                <button className="link-btn" onClick={() => setOpen(null)}>
                  Collapse
                </button>
              </li>
            ) : (
              <li key={date}>
                <button className="archive-row" onClick={() => setOpen(date)}>
                  <span className="archive-date">{formatShort(date)}</span>
                  <strong>{concept.title}</strong>
                  <span className="muted ellipsis">
                    {concept.field}
                    {notesBy.get(concept.id) ? ' · has notes' : ''}
                  </span>
                </button>
              </li>
            ),
          )}
        </ul>
      )}
    </section>
  );
}

/** Concepts saved for later, plus links saved from Explore pages, grouped by concept. */
function SavedConcepts() {
  const saved = useLiveQuery(() => db.conceptStatus.where('savedAt').above(0).reverse().sortBy('savedAt'), []);
  const research = useLiveQuery(() => db.savedResearch.reverse().sortBy('savedAt'), []);
  const groups = new Map<string, NonNullable<typeof research>>();
  for (const r of research ?? []) groups.set(r.conceptId, [...(groups.get(r.conceptId) ?? []), r]);
  return (
    <section className="stack">
      <h2 className="section-title">Saved for later</h2>
      {saved?.length ? (
        <ul className="archive">
          {saved.map((st) => {
            const c = CONCEPT_BY_ID.get(st.conceptId);
            if (!c) return null;
            return (
              <li key={st.conceptId} className="saved-row">
                <Link className="archive-row no-date" to={`/learn/concept/${c.id}`}>
                  <strong>{c.title}</strong>
                  <span className="muted ellipsis">{c.field}</span>
                </Link>
                <button className="link-btn" onClick={() => void markSaved(c.id, false)}>
                  Remove
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <Empty>Use “Save for later” on a concept card to keep it here.</Empty>
      )}

      <h2 className="section-title">Saved research</h2>
      {groups.size ? (
        [...groups.entries()].map(([conceptId, items]) => {
          const c = CONCEPT_BY_ID.get(conceptId);
          return (
            <div key={conceptId} className="card research-group">
              <h3>
                <Link to={`/learn/concept/${conceptId}`}>{c?.title ?? conceptId}</Link>
              </h3>
              <ul className="research-list">
                {items.map((r) => (
                  <li key={r.id}>
                    <span className="chip">{RESEARCH_KIND_LABEL[r.kind]}</span>
                    <div>
                      <ExtLink href={r.url}>{r.title}</ExtLink>
                      {r.detail && <div className="muted small">{r.detail}</div>}
                    </div>
                    <button className="link-btn" onClick={() => void db.savedResearch.delete(r.id!)}>
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          );
        })
      ) : (
        <Empty>Use “Save” on any paper, book, video or article on a concept’s Explore page.</Empty>
      )}
    </section>
  );
}

/** Concepts marked "I know this": they won't be picked as concept of the day until brought back. */
function KnownConcepts() {
  const known = useLiveQuery(() => db.conceptStatus.where('knownAt').above(0).reverse().sortBy('knownAt'), []);
  return (
    <section>
      <p className="muted small">
        These won’t come up as concept of the day. {known?.length ?? 0} of {CONCEPTS.length} concepts.
      </p>
      {known?.length ? (
        <ul className="archive">
          {known.map((st) => {
            const c = CONCEPT_BY_ID.get(st.conceptId);
            if (!c) return null;
            return (
              <li key={st.conceptId} className="saved-row">
                <Link className="archive-row" to={`/learn/concept/${c.id}`}>
                  <span className="archive-date">{formatShort(toISO(new Date(st.knownAt!)))}</span>
                  <strong>{c.title}</strong>
                  <span className="muted ellipsis">{c.field}</span>
                </Link>
                <button className="link-btn" onClick={() => void markKnown(c.id, false)}>
                  Undo / bring it back
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <Empty>Nothing here yet. Use “I know this, show another” on today’s concept.</Empty>
      )}
    </section>
  );
}

/** Saved fun facts, plus every fact shown so far (one per day). */
function FunFacts() {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const saved = useLiveQuery(() => db.factStatus.where('savedAt').above(0).reverse().sortBy('savedAt'), []);
  const days = useLiveQuery(() => db.factDays.reverse().toArray(), []);
  const needle = q.trim().toLowerCase();
  const past = (days ?? [])
    .map((d) => ({ date: d.date, fact: FACT_BY_ID.get(d.factId) }))
    .filter((x): x is { date: string; fact: NonNullable<typeof x.fact> } => !!x.fact)
    .filter(({ fact: f }) => !needle || `${f.fact} ${f.category} ${f.why ?? ''}`.toLowerCase().includes(needle));
  return (
    <section className="stack">
      <h2 className="section-title">Saved facts</h2>
      {saved?.length ? (
        <div className="stack">
          {saved.map((st) => {
            const f = FACT_BY_ID.get(st.factId);
            return f ? <FactCard key={f.id} fact={f} compact /> : null;
          })}
        </div>
      ) : (
        <Empty>Use “Save” on the fun fact of the day to keep it here.</Empty>
      )}

      <h2 className="section-title">Past facts</h2>
      <p className="muted small">
        {days?.length ?? 0} of {FACTS.length} facts seen so far.
      </p>
      <div className="filters">
        <SearchBox value={q} onChange={setQ} placeholder="Search past facts…" />
      </div>
      {days === undefined ? null : past.length === 0 ? (
        <Empty>{needle ? 'No matches.' : 'Your facts will appear here day by day.'}</Empty>
      ) : (
        <ul className="archive">
          {past.map(({ date, fact }) =>
            open === date ? (
              <li key={date}>
                <div className="archive-date">{formatShort(date)}</div>
                <FactCard fact={fact} compact />
                <button className="link-btn" onClick={() => setOpen(null)}>
                  Collapse
                </button>
              </li>
            ) : (
              <li key={date}>
                <button className="archive-row" onClick={() => setOpen(date)}>
                  <span className="archive-date">{formatShort(date)}</span>
                  <strong>{fact.category}</strong>
                  <span className="muted ellipsis">{fact.fact}</span>
                </button>
              </li>
            ),
          )}
        </ul>
      )}
    </section>
  );
}
