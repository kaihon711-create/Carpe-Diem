import { Link } from 'react-router-dom';
import { CONCEPT_BY_ID, type Concept } from '../lib/daily';
import { markKnown, markSaved, skipConcept, useConceptStatus } from '../lib/concepts';

/** External links always open in a new tab. */
export function ExtLink({ href, children, className }: { href: string; children: React.ReactNode; className?: string }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={className}>
      {children}
    </a>
  );
}

export function fieldClass(field: string) {
  return `field-${field.toLowerCase().replace(/[^a-z]+/g, '-')}`;
}

export function ConceptDetails({ concept }: { concept: Concept }) {
  const related = (concept.relatedConcepts ?? []).map((id) => CONCEPT_BY_ID.get(id)).filter(Boolean) as Concept[];
  return (
    <div className="concept-more">
      {concept.example && (
        <details>
          <summary>Example</summary>
          <p>{concept.example}</p>
        </details>
      )}
      {concept.counterpoint && (
        <details>
          <summary>Counterpoint</summary>
          <p>{concept.counterpoint}</p>
        </details>
      )}
      {(concept.furtherReading?.length || related.length) && (
        <details>
          <summary>Further reading</summary>
          {!!concept.furtherReading?.length && (
            <ul className="reading-list">
              {concept.furtherReading.map((r) => (
                <li key={r.title}>
                  {r.url ? <ExtLink href={r.url}>{r.title}</ExtLink> : <cite>{r.title}</cite>}
                  {(r.author || r.year) && (
                    <span className="muted"> · {[r.author, r.year].filter(Boolean).join(', ')}</span>
                  )}
                </li>
              ))}
            </ul>
          )}
          {related.length > 0 && (
            <p className="small related">
              <span className="muted">Related: </span>
              {related.map((r, i) => (
                <span key={r.id}>
                  {i > 0 && ' · '}
                  <Link to={`/learn/concept/${r.id}`}>{r.title}</Link>
                </span>
              ))}
            </p>
          )}
        </details>
      )}
    </div>
  );
}

/**
 * The concept card. On Today (`date` given and not compact) it shows "I know this, show another";
 * everywhere it shows Save for later and Explore (for concepts in the current bank).
 */
export function ConceptCard({ concept, compact = false, date }: { concept: Concept; compact?: boolean; date?: string }) {
  const status = useConceptStatus(concept.legacy ? undefined : concept.id);
  const saved = !!status?.savedAt;
  const known = !!status?.knownAt;
  return (
    <article className={`card concept-card ${compact ? 'compact' : ''}`}>
      {!compact && <div className="eyebrow">Concept of the day</div>}
      <div className="concept-head">
        <h3>{concept.title}</h3>
        <span className={`chip ${fieldClass(concept.field)}`}>{concept.field}</span>
      </div>
      {concept.originator && <p className="muted small originator">{concept.originator}</p>}
      <p>{concept.explanation}</p>
      <p className="why">
        <strong>Why it matters:</strong> {concept.whyItMatters}
      </p>
      <ConceptDetails concept={concept} />
      {compact && status?.notes && (
        <div className="concept-notes-preview">
          <span className="muted small">Your notes</span>
          <p>{status.notes}</p>
        </div>
      )}
      {concept.legacy ? (
        <p className="muted small">From the original concept collection.</p>
      ) : (
        <div className="card-actions">
          {!compact && date && !known && (
            <button className="btn" onClick={() => void skipConcept(date)}>
              I know this, show another
            </button>
          )}
          <button className={`btn ${saved ? 'btn-on' : ''}`} aria-pressed={saved} onClick={() => void markSaved(concept.id, !saved)}>
            {saved ? 'Saved for later ✓' : 'Save for later'}
          </button>
          <Link className="btn" to={`/learn/concept/${concept.id}`}>
            Explore →
          </Link>
          {known && (
            <span className="muted small">
              Marked known ·{' '}
              <button className="link-btn" onClick={() => void markKnown(concept.id, false)}>
                undo
              </button>
            </span>
          )}
        </div>
      )}
    </article>
  );
}
