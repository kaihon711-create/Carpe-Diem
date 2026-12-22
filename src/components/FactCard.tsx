import { markFactSaved, skipFact, useFactStatus, type Fact } from '../lib/facts';
import { ExtLink } from './ConceptCard';

/** Fun fact card. On Today (`date` given) it offers "I knew this, show another". */
export function FactCard({ fact, date, compact = false }: { fact: Fact; date?: string; compact?: boolean }) {
  const status = useFactStatus(fact.id);
  const saved = !!status?.savedAt;
  return (
    <article className={`card fact-card ${compact ? 'compact' : ''}`}>
      {!compact && (
        <div className="fact-top">
          <h3 className="fact-title">Fun fact</h3>
          <span className="chip">{fact.category}</span>
        </div>
      )}
      <p className="fact-text">{fact.fact}</p>
      {fact.why && <p className="muted small fact-why">{fact.why}</p>}
      <div className="card-actions fact-actions">
        {date && !compact && (
          <button className="btn" onClick={() => void skipFact(date)}>
            I knew this, show another
          </button>
        )}
        <button className={`btn ${saved ? 'btn-on' : ''}`} aria-pressed={saved} onClick={() => void markFactSaved(fact.id, !saved)}>
          {saved ? 'Saved ✓' : 'Save'}
        </button>
        {compact && <span className="chip">{fact.category}</span>}
        <ExtLink href={fact.source.url} className="small fact-source">
          Source ↗
        </ExtLink>
      </div>
    </article>
  );
}
