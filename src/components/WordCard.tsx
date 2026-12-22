import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import type { Word } from '../lib/daily';
import { markGotIt, markReviewAgain } from '../lib/srs';
import { formatShort } from '../lib/dates';

export function WordCard({ word, compact = false }: { word: Word; compact?: boolean }) {
  const progress = useLiveQuery(() => db.wordProgress.get(word.id), [word.id]);

  let status: string | null = null;
  if (progress?.status === 'known') status = 'Got it ✓';
  else if (progress?.status === 'learning')
    status = `Review on ${progress.nextReview ? formatShort(progress.nextReview) : '—'}`;

  return (
    <article className={`card word-card ${compact ? 'compact' : ''}`}>
      {!compact && <div className="eyebrow">Word of the day</div>}
      <div className="word-head">
        <h3 className="word">{word.word}</h3>
        <span className="pron">/{word.pronunciation}/</span>
        <span className="pos">{word.partOfSpeech}</span>
      </div>
      <p className="definition">{word.definition}</p>
      <p className="example">“{word.example}”</p>
      <div className="card-actions">
        <button
          className={`btn ${progress?.status === 'known' ? 'btn-primary' : ''}`}
          onClick={() => markGotIt(word.id)}
        >
          Got it
        </button>
        <button
          className={`btn ${progress?.status === 'learning' ? 'btn-accent' : ''}`}
          onClick={() => markReviewAgain(word.id)}
        >
          Review again
        </button>
        {status && <span className="muted small">{status}</span>}
      </div>
    </article>
  );
}
