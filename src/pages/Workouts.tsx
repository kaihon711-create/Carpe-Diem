import { useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  db,
  setSetting,
  type Exercise,
  type ExerciseTarget,
  type ExerciseType,
  type WorkoutGroup,
  type WorkoutSession,
} from '../db';
import { useSetting, useToday } from '../lib/hooks';
import { formatShort } from '../lib/dates';
import {
  addExercise,
  addReps,
  addWorkoutGroup,
  counterDays,
  deleteExercise,
  deleteRepEntry,
  deleteWorkoutGroup,
  describeSession,
  describeTarget,
  formatDuration,
  fromUnit,
  hitTarget,
  moveExercise,
  moveExerciseToGroup,
  moveWorkoutGroup,
  parseDuration,
  renameWorkoutGroup,
  sessionMetric,
  suggestNextTarget,
  toUnit,
  TYPE_LABELS,
  unitLabel,
  updateRepEntry,
  useExercises,
  useWeightUnit,
  useWorkoutGroups,
  type WeightUnit,
} from '../lib/workouts';
import { Empty, Modal, PageDate, ProgressBar } from '../components/ui';
import { Icon } from '../components/Icon';

const TAB_KEY = 'workoutsTab';

export default function WorkoutsPage() {
  const today = useToday();
  const groups = useWorkoutGroups();
  const savedTab = useSetting<number | null>(TAB_KEY, null);
  const [dialog, setDialog] = useState<'add' | 'manage' | null>(null);
  const list = groups ?? [];
  const current = list.find((g) => g.id === savedTab) ?? list[0];

  return (
    <div className="page">
      <header className="page-head">
        <PageDate />
      </header>

      <div className="cat-tabs" role="tablist" aria-label="Workout groups">
        {list.map((g) => (
          <button
            key={g.id}
            role="tab"
            aria-selected={g.id === current?.id}
            className={g.id === current?.id ? 'active' : ''}
            onClick={() => void setSetting(TAB_KEY, g.id)}
          >
            {g.name}
          </button>
        ))}
        <button className="cat-tab-tool" onClick={() => setDialog('add')} aria-label="Add a workout group" title="Add a group">
          <Icon name="plus" size={16} />
        </button>
        <button className="cat-tab-tool" onClick={() => setDialog('manage')}>
          Edit
        </button>
      </div>

      {current && <GroupView key={current.id} group={current} groups={list} today={today} />}

      {dialog === 'add' && (
        <AddGroupDialog
          existing={list}
          onClose={() => setDialog(null)}
          onAdded={(id) => {
            void setSetting(TAB_KEY, id);
            setDialog(null);
          }}
        />
      )}
      {dialog === 'manage' && <ManageGroupsDialog groups={list} onClose={() => setDialog(null)} />}
    </div>
  );
}

// ---------- One tab ----------

function GroupView({ group, groups, today }: { group: WorkoutGroup; groups: WorkoutGroup[]; today: string }) {
  const exercises = useExercises(group.id);
  const unit = useWeightUnit();
  const [editing, setEditing] = useState<Exercise | 'new' | null>(null);
  const [arrange, setArrange] = useState(false);
  const isCounter = group.kind === 'counter';
  const items = exercises ?? [];
  const noun = isCounter ? 'movement' : 'exercise';

  return (
    <>
      {exercises && items.length === 0 && (
        <section className="card">
          <Empty>No {noun}s in {group.name} yet.</Empty>
        </section>
      )}
      <div className={isCounter ? 'counter-grid' : 'exercise-list'}>
        {items.map((ex, i) => {
          const tools = arrange ? (
            <span className="row arrange-tools">
              <button className="icon-btn" aria-label={`Move ${ex.name} up`} disabled={i === 0} onClick={() => void moveExercise(ex.id!, -1)}>
                ↑
              </button>
              <button
                className="icon-btn"
                aria-label={`Move ${ex.name} down`}
                disabled={i === items.length - 1}
                onClick={() => void moveExercise(ex.id!, 1)}
              >
                ↓
              </button>
            </span>
          ) : (
            <button className="icon-btn" aria-label={`Edit ${ex.name}`} title="Edit" onClick={() => setEditing(ex)}>
              <Icon name="edit" size={16} />
            </button>
          );
          return isCounter ? (
            <CounterCard key={ex.id} ex={ex} today={today} tools={tools} />
          ) : (
            <ExerciseCard key={ex.id} ex={ex} today={today} unit={unit} tools={tools} />
          );
        })}
      </div>
      <div className="row wrap workout-foot">
        <button className="btn" onClick={() => setEditing('new')}>
          <Icon name="plus" size={16} /> Add {noun}
        </button>
        {items.length > 1 && (
          <button className={`btn ${arrange ? 'btn-primary' : ''}`} onClick={() => setArrange((a) => !a)} aria-pressed={arrange}>
            {arrange ? 'Done reordering' : 'Reorder'}
          </button>
        )}
      </div>
      {editing && (
        <ExerciseDialog
          group={group}
          groups={groups}
          exercise={editing === 'new' ? null : editing}
          unit={unit}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
}

// ---------- Everyday: daily rep counter ----------

const timeOf = (at: number) => new Date(at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

function CounterCard({ ex, today, tools }: { ex: Exercise; today: string; tools: ReactNode }) {
  const entries = useLiveQuery(
    () => db.repEntries.where('exerciseId').equals(ex.id!).filter((e) => e.date === today).sortBy('at'),
    [ex.id, today],
  );
  const days = useLiveQuery(() => counterDays(ex.id!), [ex.id, today]);
  const [custom, setCustom] = useState('');
  const [showEntries, setShowEntries] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [targetOpen, setTargetOpen] = useState(false);

  const total = (entries ?? []).reduce((a, e) => a + e.reps, 0);
  const target = ex.target?.total ?? 0;
  const hit = target > 0 && total >= target;
  const last = (days ?? []).find((d) => d.date < today && d.total !== 0);

  const add = (n: number) => void addReps(ex, today, n);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const n = Number(custom);
    if (!Number.isFinite(n) || n === 0) return;
    add(n);
    setCustom('');
  };
  const lastEntry = entries?.[entries.length - 1];

  return (
    <article className={`card counter-card ${hit ? 'is-hit' : ''}`}>
      <div className="row between">
        <h3 className="ex-name">{ex.name}</h3>
        {tools}
      </div>
      <div className="counter-number" aria-live="polite">
        <strong>{total}</strong>
        <span className="muted"> / {target || '—'}</span>
        {hit && <span className="hit-chip">Target hit ✓</span>}
      </div>
      <ProgressBar value={total} max={target} label={`${ex.name} progress`} />
      <p className="muted small last-line">
        {last ? `Last session: ${last.total} reps (${formatShort(last.date)})` : 'No earlier sessions yet.'}
      </p>

      <div className="rep-buttons">
        {[1, 5, 10].map((n) => (
          <button key={n} className="btn rep-btn" onClick={() => add(n)} aria-label={`Add ${n} ${ex.name}`}>
            +{n}
          </button>
        ))}
      </div>
      <form className="rep-custom" onSubmit={submit}>
        <input
          type="number"
          inputMode="numeric"
          value={custom}
          onChange={(e) => setCustom(e.target.value)}
          placeholder="Reps, e.g. 25"
          aria-label={`Reps of ${ex.name} to add (negative to subtract)`}
        />
        <button className="btn btn-primary rep-add" type="submit">
          Add
        </button>
      </form>
      <div className="row wrap counter-links">
        <button className="link-btn small" disabled={!lastEntry} onClick={() => lastEntry && void deleteRepEntry(lastEntry.id!)}>
          Undo last{lastEntry ? ` (${lastEntry.reps > 0 ? '+' : ''}${lastEntry.reps})` : ''}
        </button>
        <button className="link-btn small" onClick={() => setShowEntries((s) => !s)} aria-expanded={showEntries}>
          Today’s entries ({entries?.length ?? 0})
        </button>
        <button className="link-btn small" onClick={() => setTargetOpen((s) => !s)} aria-expanded={targetOpen}>
          {total > 0 ? 'Set next target' : 'Edit target'}
        </button>
        <button className="link-btn small" onClick={() => setShowHistory((s) => !s)} aria-expanded={showHistory}>
          History
        </button>
      </div>

      {hit && !targetOpen && (
        <NextTargetBox ex={ex} unit="lb" suggestion={suggestNextTarget(ex, 'lb', { total })} onDone={() => undefined} compact />
      )}
      {targetOpen && (
        <NextTargetBox
          ex={ex}
          unit="lb"
          suggestion={total > 0 ? suggestNextTarget(ex, 'lb', { total }) : ex.target}
          title={total > 0 ? 'Set next target' : 'Target'}
          onDone={() => setTargetOpen(false)}
        />
      )}

      {showEntries && (
        <ul className="plain-list entry-list">
          {(entries ?? []).length === 0 && <li className="muted small">Nothing logged today.</li>}
          {(entries ?? []).map((e) => (
            <li key={e.id} className="row between">
              <span className="muted small entry-time">{timeOf(e.at)}</span>
              <input
                type="number"
                inputMode="numeric"
                className="entry-input"
                defaultValue={e.reps}
                aria-label={`Reps logged at ${timeOf(e.at)}`}
                onBlur={(ev) => {
                  const n = Number(ev.target.value);
                  if (Number.isFinite(n) && n !== 0 && n !== e.reps) void updateRepEntry(e.id!, { reps: Math.round(n) });
                  else ev.target.value = String(e.reps);
                }}
                onKeyDown={(ev) => ev.key === 'Enter' && (ev.target as HTMLInputElement).blur()}
              />
              <button className="icon-btn" aria-label={`Delete entry from ${timeOf(e.at)}`} onClick={() => void deleteRepEntry(e.id!)}>
                <Icon name="trash" size={15} />
              </button>
            </li>
          ))}
        </ul>
      )}

      {showHistory && days && (
        <div className="ex-history">
          <LineChart
            points={[...days].reverse().map((d) => ({ date: d.date, value: d.total }))}
            label="Reps per day"
            format={(v) => String(v)}
          />
          <ul className="plain-list history-list">
            {days.length === 0 && <li className="muted small">No history yet.</li>}
            {days.map((d) => {
              const ok = d.target ? d.total >= d.target : undefined;
              return (
                <li key={d.date} className={`row between ${ok ? 'is-hit' : ''}`}>
                  <span>{d.date === today ? 'Today' : formatShort(d.date)}</span>
                  <span>
                    {d.total} reps{d.target ? <span className="muted small"> / {d.target}</span> : null}
                    {ok && ' ✓'}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </article>
  );
}

// ---------- Pull / Push / Legs: exercise logs ----------

function ExerciseCard({ ex, today, unit, tools }: { ex: Exercise; today: string; unit: WeightUnit; tools: ReactNode }) {
  const sessions = useLiveQuery(
    () => db.workoutSessions.where('exerciseId').equals(ex.id!).toArray().then((s) => s.sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt)),
    [ex.id],
  );
  const [logging, setLogging] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [confirmId, setConfirmId] = useState<number | null>(null);
  const last = sessions?.[0];
  const target = describeTarget(ex, unit);

  return (
    <article className={`card exercise-card ${last?.hit ? 'is-hit' : ''}`}>
      <div className="row between top">
        <div className="grow">
          <h3 className="ex-name">{ex.name}</h3>
          <p className="ex-target">
            <span className="muted small">Target </span>
            {target ? <strong>{target}</strong> : <span className="muted">none yet</span>}
          </p>
        </div>
        {tools}
      </div>
      {ex.notes && <p className="muted small ex-notes">{ex.notes}</p>}
      <p className={`small last-line ${last?.hit ? 'hit-text' : 'muted'}`}>
        {last ? (
          <>
            Last session: {describeSession(ex, last, unit)} ({last.date === today ? 'today' : formatShort(last.date)})
            {last.hit && ' ✓'}
          </>
        ) : (
          'Not logged yet.'
        )}
      </p>
      <div className="row wrap">
        <button className="btn btn-primary log-btn" onClick={() => setLogging(true)}>
          Log session
        </button>
        {sessions && sessions.length > 0 && (
          <button className="link-btn small" onClick={() => setShowHistory((s) => !s)} aria-expanded={showHistory}>
            {showHistory ? 'Hide history' : `History (${sessions.length})`}
          </button>
        )}
      </div>

      {showHistory && sessions && (
        <div className="ex-history">
          <LineChart
            points={[...sessions].reverse().map((s) => ({ date: s.date, value: chartValue(ex, s, unit) }))}
            label={chartLabel(ex, sessions[0], unit)}
            format={(v) => (ex.type === 'hold' ? formatDuration(v) : String(v))}
          />
          <ul className="plain-list history-list">
            {sessions.map((s) => (
              <li key={s.id} className={`row between ${s.hit ? 'is-hit' : ''}`}>
                <span className="history-date">{s.date === today ? 'Today' : formatShort(s.date)}</span>
                <span className="grow">
                  {describeSession(ex, s, unit)}
                  {s.hit && ' ✓'}
                  {s.notes && <span className="muted small"> · {s.notes}</span>}
                </span>
                {confirmId === s.id ? (
                  <button className="link-btn small danger-text" onClick={() => void db.workoutSessions.delete(s.id!)}>
                    Delete?
                  </button>
                ) : (
                  <button className="icon-btn" aria-label={`Delete session from ${formatShort(s.date)}`} onClick={() => setConfirmId(s.id!)}>
                    <Icon name="trash" size={15} />
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {logging && <LogSessionDialog ex={ex} today={today} unit={unit} last={last} onClose={() => setLogging(false)} />}
    </article>
  );
}

function chartValue(ex: Exercise, s: WorkoutSession, unit: WeightUnit) {
  const m = sessionMetric(ex, s);
  return m.label === 'Best set weight' ? toUnit(m.value, unit) : m.value;
}

function chartLabel(ex: Exercise, s: WorkoutSession, unit: WeightUnit) {
  const m = sessionMetric(ex, s);
  return m.label === 'Best set weight' ? `Best set weight (${unitLabel(unit)})` : m.label;
}

/** Text shown in a duration field: "45" or "1:15". */
const clock = (sec: number | undefined) => (sec === undefined ? '' : sec < 60 ? String(sec) : formatDuration(sec));

type Row = { reps: string; weight: string; time: string };

function LogSessionDialog({
  ex,
  today,
  unit,
  last,
  onClose,
}: {
  ex: Exercise;
  today: string;
  unit: WeightUnit;
  last?: WorkoutSession;
  onClose: () => void;
}) {
  const t = ex.target;
  const hasWeight = ex.type === 'sets' && ex.weightMode !== 'none';
  // Pre-fill with the target, so hitting it exactly is one tap. With no target, start from the last session.
  const initialRows = (): Row[] => {
    if (ex.type === 'hold') {
      const n = t?.sets || last?.sets.length || 1;
      return Array.from({ length: n }, (_, i) => ({ reps: '', weight: '', time: clock(t?.seconds ?? last?.sets[i]?.seconds) }));
    }
    if (t?.sets && t.reps) {
      return Array.from({ length: t.sets }, () => ({
        reps: String(t.reps),
        weight: t.weight !== undefined ? String(toUnit(t.weight, unit)) : '',
        time: '',
      }));
    }
    if (last?.sets.length) {
      return last.sets.map((s) => ({ reps: String(s.reps ?? ''), weight: s.weight !== undefined ? String(toUnit(s.weight, unit)) : '', time: '' }));
    }
    return [{ reps: '', weight: '', time: '' }];
  };
  const [rows, setRows] = useState<Row[]>(initialRows);
  const [total, setTotal] = useState(t?.total ? String(t.total) : '');
  const [date, setDate] = useState(today);
  const [notes, setNotes] = useState('');
  const [err, setErr] = useState('');
  const [saved, setSaved] = useState<WorkoutSession | null>(null);

  const setRow = (i: number, patch: Partial<Row>) => setRows((r) => r.map((x, k) => (k === i ? { ...x, ...patch } : x)));

  const save = async (e: FormEvent) => {
    e.preventDefault();
    let session: Omit<WorkoutSession, 'id'>;
    const base = { exerciseId: ex.id!, date, target: t, notes: notes.trim(), createdAt: Date.now() };
    if (ex.type === 'total') {
      const n = Number(total);
      if (!total.trim() || !Number.isFinite(n) || n < 0) return setErr('Enter the number of reps.');
      session = { ...base, sets: [], total: Math.round(n) };
    } else if (ex.type === 'hold') {
      const secs = rows.map((r) => parseDuration(r.time));
      if (secs.some((s) => !Number.isFinite(s) || s <= 0)) return setErr('Enter each hold as seconds (45) or minutes:seconds (1:15).');
      session = { ...base, sets: secs.map((s) => ({ seconds: s })) };
    } else {
      const sets = rows.map((r) => ({
        reps: Number(r.reps),
        weight: hasWeight && r.weight.trim() !== '' ? fromUnit(Number(r.weight), unit) : undefined,
      }));
      if (sets.some((s) => !Number.isFinite(s.reps) || s.reps <= 0 || (s.weight !== undefined && !Number.isFinite(s.weight))))
        return setErr('Enter the reps (and weight, if any) for each set.');
      session = { ...base, sets: sets.map((s) => (s.weight === undefined ? { reps: s.reps } : s)) };
    }
    session.hit = hitTarget(ex, session, t);
    const id = await db.workoutSessions.add(session);
    setSaved({ ...session, id });
  };

  if (saved) {
    const suggestion = saved.hit ? suggestNextTarget(ex, unit, saved) : (t ?? suggestNextTarget(ex, unit, saved));
    return (
      <Modal title={ex.name} onClose={onClose}>
        <p className={saved.hit ? 'hit-banner' : 'muted'}>
          {saved.hit ? 'Target hit ✓ ' : saved.hit === false ? 'Logged. Not quite the target this time. ' : 'Logged. '}
          <span className="small">{describeSession(ex, saved, unit)}</span>
        </p>
        <NextTargetBox ex={ex} unit={unit} suggestion={suggestion} title="Set next target" onDone={onClose} keepLabel="Keep current target" />
      </Modal>
    );
  }

  return (
    <Modal title={`Log ${ex.name}`} onClose={onClose}>
      <form className="stack log-form" onSubmit={save}>
        {describeTarget(ex, unit) && (
          <p className="muted small">
            Target: <strong>{describeTarget(ex, unit)}</strong>. Pre-filled: change anything you did differently.
          </p>
        )}
        {ex.type === 'total' ? (
          <label className="cat-field">
            <span>Total reps{ex.perSide ? ` (each ${ex.perSide})` : ''}</span>
            <input type="number" inputMode="numeric" value={total} onChange={(e) => setTotal(e.target.value)} autoFocus />
          </label>
        ) : (
          <div className="set-rows">
            {rows.map((r, i) => (
              <div key={i} className="set-row">
                <span className="set-label">{ex.type === 'hold' ? 'Hold' : 'Set'} {i + 1}</span>
                {ex.type === 'hold' ? (
                  <input
                    value={r.time}
                    onChange={(e) => setRow(i, { time: e.target.value })}
                    placeholder="45 or 1:15"
                    inputMode="numeric"
                    aria-label={`Hold ${i + 1} duration`}
                  />
                ) : (
                  <>
                    <input
                      type="number"
                      inputMode="numeric"
                      value={r.reps}
                      onChange={(e) => setRow(i, { reps: e.target.value })}
                      aria-label={`Set ${i + 1} reps`}
                      placeholder="reps"
                    />
                    <span className="muted small">reps</span>
                    {hasWeight && (
                      <>
                        <input
                          type="number"
                          inputMode="decimal"
                          step="any"
                          value={r.weight}
                          onChange={(e) => setRow(i, { weight: e.target.value })}
                          aria-label={`Set ${i + 1} weight in ${unitLabel(unit)}`}
                          placeholder={unitLabel(unit)}
                        />
                        <span className="muted small">{ex.weightMode === 'added' ? `+${unitLabel(unit)}` : unitLabel(unit)}</span>
                      </>
                    )}
                  </>
                )}
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={`Remove ${ex.type === 'hold' ? 'hold' : 'set'} ${i + 1}`}
                  disabled={rows.length <= 1}
                  onClick={() => setRows((rs) => rs.filter((_, k) => k !== i))}
                >
                  <Icon name="x" size={15} />
                </button>
              </div>
            ))}
            <button type="button" className="link-btn small" onClick={() => setRows((rs) => [...rs, { ...(rs[rs.length - 1] ?? { reps: '', weight: '', time: '' }) }])}>
              + Add {ex.type === 'hold' ? 'hold' : 'set'}
            </button>
          </div>
        )}
        <div className="row wrap">
          <label className="cat-field">
            <span>Date</span>
            <input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value || today)} />
          </label>
          <label className="cat-field grow">
            <span>Notes (optional)</span>
            <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. felt strong" />
          </label>
        </div>
        {err && <p className="err small">{err}</p>}
        <div className="row">
          <button className="btn btn-primary btn-big" type="submit">
            Save
          </button>
          <button className="btn" type="button" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </Modal>
  );
}

// ---------- Targets ----------

type Draft = { sets: string; reps: string; weight: string; time: string; total: string };

function toDraft(t: ExerciseTarget | null, unit: WeightUnit): Draft {
  return {
    sets: t?.sets ? String(t.sets) : '',
    reps: t?.reps ? String(t.reps) : '',
    weight: t?.weight !== undefined ? String(toUnit(t.weight, unit)) : '',
    time: clock(t?.seconds),
    total: t?.total ? String(t.total) : '',
  };
}

/** Turn the form back into a target. null = no target; 'bad' = something unreadable was typed. */
function fromDraft(d: Draft, type: ExerciseType, weightMode: Exercise['weightMode'], unit: WeightUnit): ExerciseTarget | null | 'bad' {
  const num = (s: string) => (s.trim() === '' ? NaN : Number(s));
  const blank = (...xs: string[]) => xs.every((x) => x.trim() === '');
  if (type === 'counter' || type === 'total') {
    if (blank(d.total)) return null;
    const n = num(d.total);
    return n > 0 ? { total: Math.round(n) } : 'bad';
  }
  if (type === 'hold') {
    if (blank(d.time)) return null;
    const s = parseDuration(d.time);
    const sets = blank(d.sets) ? 1 : num(d.sets);
    return s > 0 && sets > 0 ? { sets: Math.round(sets), seconds: Math.round(s) } : 'bad';
  }
  if (blank(d.sets, d.reps, d.weight)) return null;
  const sets = num(d.sets);
  const reps = num(d.reps);
  if (!(sets > 0 && reps > 0)) return 'bad';
  const t: ExerciseTarget = { sets: Math.round(sets), reps: Math.round(reps) };
  if (weightMode !== 'none' && !blank(d.weight)) {
    const w = num(d.weight);
    if (!Number.isFinite(w) || w < 0) return 'bad';
    t.weight = fromUnit(w, unit);
  }
  return t;
}

function TargetFields({
  type,
  weightMode,
  perSide,
  unit,
  draft,
  onChange,
}: {
  type: ExerciseType;
  weightMode: Exercise['weightMode'];
  perSide: Exercise['perSide'];
  unit: WeightUnit;
  draft: Draft;
  onChange: (d: Draft) => void;
}) {
  const set = (k: keyof Draft) => (e: { target: { value: string } }) => onChange({ ...draft, [k]: e.target.value });
  const side = perSide ? <span className="muted small">each {perSide}</span> : null;
  if (type === 'counter' || type === 'total')
    return (
      <div className="target-fields">
        <input type="number" inputMode="numeric" value={draft.total} onChange={set('total')} aria-label="Target reps" placeholder="reps" />
        <span className="muted small">reps</span>
        {side}
      </div>
    );
  if (type === 'hold')
    return (
      <div className="target-fields">
        <input type="number" inputMode="numeric" value={draft.sets} onChange={set('sets')} aria-label="Target holds" placeholder="1" />
        <span className="muted small">×</span>
        <input value={draft.time} onChange={set('time')} aria-label="Target hold time" placeholder="45 or 1:15" inputMode="numeric" />
        <span className="muted small">seconds or m:ss</span>
        {side}
      </div>
    );
  return (
    <div className="target-fields">
      <input type="number" inputMode="numeric" value={draft.sets} onChange={set('sets')} aria-label="Target sets" placeholder="sets" />
      <span className="muted small">×</span>
      <input type="number" inputMode="numeric" value={draft.reps} onChange={set('reps')} aria-label="Target reps per set" placeholder="reps" />
      {side}
      {weightMode !== 'none' && (
        <>
          <span className="muted small">at {weightMode === 'added' ? '+' : ''}</span>
          <input
            type="number"
            inputMode="decimal"
            step="any"
            value={draft.weight}
            onChange={set('weight')}
            aria-label={`Target weight in ${unitLabel(unit)}`}
            placeholder={unitLabel(unit)}
          />
          <span className="muted small">{unitLabel(unit)}</span>
        </>
      )}
    </div>
  );
}

/** "Set next target", pre-filled with a suggestion. Saving replaces the exercise's target. */
function NextTargetBox({
  ex,
  unit,
  suggestion,
  title = 'Set next target',
  keepLabel = 'Not now',
  onDone,
  compact,
}: {
  ex: Exercise;
  unit: WeightUnit;
  suggestion: ExerciseTarget | null;
  title?: string;
  keepLabel?: string;
  onDone: () => void;
  compact?: boolean;
}) {
  const [draft, setDraft] = useState(() => toDraft(suggestion, unit));
  const [err, setErr] = useState('');
  const [dismissed, setDismissed] = useState(false);
  const [done, setDone] = useState(false);
  if (dismissed) return null;
  if (done && compact) return <p className="ok small">Target saved.</p>;
  return (
    <form
      className="next-target"
      onSubmit={async (e) => {
        e.preventDefault();
        const t = fromDraft(draft, ex.type, ex.weightMode, unit);
        if (t === 'bad') return setErr('That target doesn’t look right.');
        await db.exercises.update(ex.id!, { target: t });
        setDone(true);
        onDone();
      }}
    >
      <span className="next-target-title">{title}</span>
      <TargetFields type={ex.type} weightMode={ex.weightMode} perSide={ex.perSide} unit={unit} draft={draft} onChange={setDraft} />
      {err && <p className="err small">{err}</p>}
      <div className="row">
        <button className="btn btn-primary" type="submit">
          Save target
        </button>
        <button
          className="btn"
          type="button"
          onClick={() => {
            setDismissed(true);
            onDone();
          }}
        >
          {keepLabel}
        </button>
      </div>
    </form>
  );
}

// ---------- Chart ----------

function LineChart({ points, label, format }: { points: { date: string; value: number }[]; label: string; format: (v: number) => string }) {
  if (points.length < 2) return <p className="muted small">The chart appears after two sessions.</p>;
  const W = 320;
  const H = 130;
  const pad = { l: 34, r: 10, t: 12, b: 22 };
  const vals = points.map((p) => p.value);
  let lo = Math.min(...vals);
  let hi = Math.max(...vals);
  if (lo === hi) {
    lo = Math.max(0, lo - 1);
    hi = hi + 1;
  }
  const x = (i: number) => pad.l + (i * (W - pad.l - pad.r)) / (points.length - 1);
  const y = (v: number) => pad.t + (1 - (v - lo) / (hi - lo)) * (H - pad.t - pad.b);
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join(' ');
  return (
    <figure className="line-chart">
      <figcaption className="muted small">{label}</figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${label}: ${points.map((p) => `${formatShort(p.date)} ${format(p.value)}`).join(', ')}`}>
        <line x1={pad.l} x2={W - pad.r} y1={y(hi)} y2={y(hi)} className="chart-grid" />
        <line x1={pad.l} x2={W - pad.r} y1={y(lo)} y2={y(lo)} className="chart-grid" />
        <text x={pad.l - 4} y={y(hi) + 4} className="chart-label" textAnchor="end">
          {format(hi)}
        </text>
        <text x={pad.l - 4} y={y(lo) + 4} className="chart-label" textAnchor="end">
          {format(lo)}
        </text>
        <path d={d} className="chart-line" />
        {points.map((p, i) => (
          <circle key={i} cx={x(i)} cy={y(p.value)} r={3} className="chart-dot" />
        ))}
        <text x={pad.l} y={H - 4} className="chart-label">
          {formatShort(points[0].date)}
        </text>
        <text x={W - pad.r} y={H - 4} className="chart-label" textAnchor="end">
          {formatShort(points[points.length - 1].date)}
        </text>
      </svg>
    </figure>
  );
}

// ---------- Add / edit an exercise ----------

function ExerciseDialog({
  group,
  groups,
  exercise,
  unit,
  onClose,
}: {
  group: WorkoutGroup;
  groups: WorkoutGroup[];
  exercise: Exercise | null;
  unit: WeightUnit;
  onClose: () => void;
}) {
  const isCounter = group.kind === 'counter';
  const [name, setName] = useState(exercise?.name ?? '');
  const [type, setType] = useState<ExerciseType>(exercise?.type ?? (isCounter ? 'counter' : 'sets'));
  const [perSide, setPerSide] = useState<Exercise['perSide']>(exercise?.perSide ?? '');
  const [weightMode, setWeightMode] = useState<Exercise['weightMode']>(exercise?.weightMode ?? 'none');
  const [notes, setNotes] = useState(exercise?.notes ?? '');
  const [groupId, setGroupId] = useState(exercise?.groupId ?? group.id!);
  const [draft, setDraft] = useState(() => toDraft(exercise?.target ?? null, unit));
  const [err, setErr] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const logged = useLiveQuery(
    async () =>
      exercise
        ? (await db.workoutSessions.where('exerciseId').equals(exercise.id!).count()) +
          (await db.repEntries.where('exerciseId').equals(exercise.id!).count())
        : 0,
    [exercise?.id],
  );
  const sameKind = groups.filter((g) => g.kind === group.kind);
  const noun = isCounter ? 'movement' : 'exercise';

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return setErr('Give it a name.');
    const target = fromDraft(draft, type, type === 'sets' ? weightMode : 'none', unit);
    if (target === 'bad') return setErr('The target doesn’t look right.');
    const data = {
      name: name.trim(),
      type,
      target,
      perSide: isCounter ? ('' as const) : perSide,
      weightMode: type === 'sets' ? weightMode : ('none' as const),
      notes: notes.trim(),
    };
    if (exercise) {
      await db.exercises.update(exercise.id!, data);
      if (groupId !== exercise.groupId) await moveExerciseToGroup(exercise.id!, groupId);
    } else {
      await addExercise(group.id!, data);
    }
    onClose();
  };

  return (
    <Modal title={exercise ? `Edit ${exercise.name}` : `New ${noun} in ${group.name}`} onClose={onClose}>
      <form className="stack" onSubmit={save}>
        <label className="cat-field">
          <span>Name</span>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder={isCounter ? 'e.g. Dips' : 'e.g. Barbell rows'} autoFocus={!exercise} />
        </label>
        {!isCounter && (
          <label className="cat-field">
            <span>How it’s logged</span>
            <select value={type} onChange={(e) => setType(e.target.value as ExerciseType)}>
              {(['sets', 'total', 'hold'] as const).map((t) => (
                <option key={t} value={t}>
                  {TYPE_LABELS[t]}
                </option>
              ))}
            </select>
          </label>
        )}
        {!isCounter && (
          <div className="row wrap">
            <label className="cat-field">
              <span>Per side</span>
              <select value={perSide} onChange={(e) => setPerSide(e.target.value as Exercise['perSide'])}>
                <option value="">No</option>
                <option value="arm">Each arm</option>
                <option value="leg">Each leg</option>
              </select>
            </label>
            {type === 'sets' && (
              <label className="cat-field">
                <span>Weight</span>
                <select value={weightMode} onChange={(e) => setWeightMode(e.target.value as Exercise['weightMode'])}>
                  <option value="none">Bodyweight / none</option>
                  <option value="added">Added weight (+45 {unitLabel(unit)})</option>
                  <option value="load">Load (195 {unitLabel(unit)})</option>
                </select>
              </label>
            )}
          </div>
        )}
        <div className="cat-field">
          <span>Target {isCounter ? '(reps per day)' : '(leave empty for none)'}</span>
          <TargetFields type={type} weightMode={type === 'sets' ? weightMode : 'none'} perSide={perSide} unit={unit} draft={draft} onChange={setDraft} />
        </div>
        {!isCounter && (
          <label className="cat-field">
            <span>Notes</span>
            <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. or 15 reps in a session" />
          </label>
        )}
        {exercise && sameKind.length > 1 && (
          <label className="cat-field">
            <span>Group</span>
            <select value={groupId} onChange={(e) => setGroupId(Number(e.target.value))}>
              {sameKind.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {err && <p className="err small">{err}</p>}
        <div className="row wrap">
          <button className="btn btn-primary" type="submit">
            {exercise ? 'Save' : `Add ${noun}`}
          </button>
          <button className="btn" type="button" onClick={onClose}>
            Cancel
          </button>
          {exercise &&
            (confirmDelete ? (
              <button
                className="btn btn-danger"
                type="button"
                onClick={async () => {
                  await deleteExercise(exercise.id!);
                  onClose();
                }}
              >
                Delete {exercise.name}
                {logged ? ` and ${logged} log entr${logged === 1 ? 'y' : 'ies'}` : ''}?
              </button>
            ) : (
              <button className="btn btn-danger" type="button" onClick={() => setConfirmDelete(true)}>
                <Icon name="trash" size={15} /> Delete
              </button>
            ))}
        </div>
      </form>
    </Modal>
  );
}

// ---------- Groups ----------

function AddGroupDialog({ existing, onClose, onAdded }: { existing: WorkoutGroup[]; onClose: () => void; onAdded: (id: number) => void }) {
  const [name, setName] = useState('');
  const [kind, setKind] = useState<WorkoutGroup['kind']>('log');
  const [err, setErr] = useState('');
  return (
    <Modal title="New workout group" onClose={onClose}>
      <form
        className="stack"
        onSubmit={async (e) => {
          e.preventDefault();
          const n = name.trim();
          if (!n) return setErr('Give it a name.');
          if (existing.some((g) => g.name.toLowerCase() === n.toLowerCase())) return setErr('You already have a group with that name.');
          onAdded(await addWorkoutGroup(n, kind));
        }}
      >
        <label className="cat-field">
          <span>Name</span>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Core, Mobility" autoFocus />
        </label>
        <fieldset className="cat-field plain-fieldset">
          <span>Kind</span>
          <label className="radio-row">
            <input type="radio" name="kind" checked={kind === 'log'} onChange={() => setKind('log')} />
            <span>Exercise log (sets, totals, holds), like Pull / Push / Legs</span>
          </label>
          <label className="radio-row">
            <input type="radio" name="kind" checked={kind === 'counter'} onChange={() => setKind('counter')} />
            <span>Daily rep counter, like Everyday</span>
          </label>
        </fieldset>
        {err && <p className="err small">{err}</p>}
        <div className="row">
          <button className="btn btn-primary" type="submit">
            Add group
          </button>
          <button className="btn" type="button" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </Modal>
  );
}

function ManageGroupsDialog({ groups, onClose }: { groups: WorkoutGroup[]; onClose: () => void }) {
  const [deleting, setDeleting] = useState<WorkoutGroup | null>(null);
  const counts = useLiveQuery(async () => {
    const m = new Map<number, number>();
    for (const e of await db.exercises.toArray()) m.set(e.groupId, (m.get(e.groupId) ?? 0) + 1);
    return m;
  }, []);

  if (deleting)
    return <DeleteGroupDialog group={deleting} groups={groups} count={counts?.get(deleting.id!) ?? 0} onClose={() => setDeleting(null)} />;

  return (
    <Modal title="Edit workout groups" onClose={onClose}>
      <p className="muted small">Rename, reorder or delete. Changes save as you go.</p>
      <ul className="plain-list manage-cats">
        {groups.map((g, i) => (
          <li key={g.id}>
            <div className="row">
              <input
                className="grow"
                defaultValue={g.name}
                aria-label={`Rename ${g.name}`}
                onBlur={(e) => {
                  const v = e.target.value.trim();
                  const clash = groups.some((x) => x.id !== g.id && x.name.toLowerCase() === v.toLowerCase());
                  if (v && v !== g.name && !clash) void renameWorkoutGroup(g.id!, v);
                  else e.target.value = g.name;
                }}
                onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
              />
              <button className="icon-btn" aria-label={`Move ${g.name} earlier`} disabled={i === 0} onClick={() => void moveWorkoutGroup(g.id!, -1)}>
                ↑
              </button>
              <button
                className="icon-btn"
                aria-label={`Move ${g.name} later`}
                disabled={i === groups.length - 1}
                onClick={() => void moveWorkoutGroup(g.id!, 1)}
              >
                ↓
              </button>
              <button
                className="icon-btn"
                aria-label={`Delete ${g.name}`}
                title={groups.length <= 1 ? 'You need at least one group' : `Delete ${g.name}`}
                disabled={groups.length <= 1}
                onClick={() => setDeleting(g)}
              >
                <Icon name="trash" size={16} />
              </button>
            </div>
            <p className="muted small manage-cat-meta">
              {g.kind === 'counter' ? 'Daily rep counter' : 'Exercise log'} · {counts?.get(g.id!) ?? 0}{' '}
              {g.kind === 'counter' ? 'movement' : 'exercise'}
              {(counts?.get(g.id!) ?? 0) === 1 ? '' : 's'}
            </p>
          </li>
        ))}
      </ul>
      <div className="row">
        <button className="btn btn-primary" onClick={onClose}>
          Done
        </button>
      </div>
    </Modal>
  );
}

function DeleteGroupDialog({ group, groups, count, onClose }: { group: WorkoutGroup; groups: WorkoutGroup[]; count: number; onClose: () => void }) {
  const others = groups.filter((g) => g.id !== group.id && g.kind === group.kind);
  const [mode, setMode] = useState<'move' | 'delete'>(others.length ? 'move' : 'delete');
  const [target, setTarget] = useState(others[0]?.id);
  const [err, setErr] = useState('');
  const noun = group.kind === 'counter' ? 'movement' : 'exercise';
  return (
    <Modal title={`Delete “${group.name}”?`} onClose={onClose}>
      {count > 0 ? (
        <div className="stack">
          <p>
            {group.name} has {count} {noun}
            {count === 1 ? '' : 's'}. What should happen to them and their history?
          </p>
          {others.length > 0 ? (
            <label className="radio-row">
              <input type="radio" name="del-mode" checked={mode === 'move'} onChange={() => setMode('move')} />
              <span>Move them to</span>
              <select
                value={target}
                onChange={(e) => {
                  setTarget(Number(e.target.value));
                  setMode('move');
                }}
              >
                {others.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <p className="muted small">There’s no other {group.kind === 'counter' ? 'rep counter' : 'exercise log'} group to move them to.</p>
          )}
          <label className="radio-row">
            <input type="radio" name="del-mode" checked={mode === 'delete'} onChange={() => setMode('delete')} />
            <span>Delete them and their history permanently</span>
          </label>
        </div>
      ) : (
        <p>{group.name} is empty.</p>
      )}
      {err && <p className="err small">{err}</p>}
      <div className="row">
        <button
          className="btn btn-danger"
          onClick={async () => {
            try {
              await deleteWorkoutGroup(group.id!, count > 0 && mode === 'move' && target !== undefined ? target : null);
              onClose();
            } catch (e) {
              setErr((e as Error).message);
            }
          }}
        >
          Delete group
        </button>
        <button className="btn" onClick={onClose}>
          Cancel
        </button>
      </div>
    </Modal>
  );
}

/** Small "Today's workout" card for the Today page: progress on the daily rep counters. */
export function TodaysWorkoutCard({ today }: { today: string }) {
  const data = useLiveQuery(async () => {
    const groups = await db.workoutGroups.orderBy('order').filter((g) => g.kind === 'counter').toArray();
    if (!groups.length) return [];
    const ids = new Set(groups.map((g) => g.id!));
    const order = new Map(groups.map((g, i) => [g.id!, i]));
    const exs = (await db.exercises.filter((e) => ids.has(e.groupId)).toArray()).sort(
      (a, b) => order.get(a.groupId)! - order.get(b.groupId)! || a.order - b.order,
    );
    const entries = await db.repEntries.where('date').equals(today).toArray();
    return exs.map((e) => ({ ex: e, total: entries.filter((x) => x.exerciseId === e.id).reduce((a, x) => a + x.reps, 0) }));
  }, [today]);
  if (!data || data.length === 0) return null;
  return (
    <section className="card todays-workout">
      <div className="row between">
        <h2>Today’s workout</h2>
        <Link to="/workouts" className="link-btn small">
          Log reps →
        </Link>
      </div>
      <ul className="plain-list workout-mini">
        {data.map(({ ex, total }) => {
          const target = ex.target?.total ?? 0;
          return (
            <li key={ex.id} className={target && total >= target ? 'is-hit' : ''}>
              <div className="row between">
                <span>{ex.name}</span>
                <span className="small">
                  <strong>{total}</strong>
                  <span className="muted"> / {target || '—'}</span>
                  {target > 0 && total >= target && ' ✓'}
                </span>
              </div>
              <ProgressBar value={total} max={target} label={`${ex.name} progress`} />
            </li>
          );
        })}
      </ul>
    </section>
  );
}
