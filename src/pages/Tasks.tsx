import { useState, type FormEvent } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, setSetting, type Priority, type RecurringTask, type Task, type TaskCategory } from '../db';
import { useSetting, useToday } from '../lib/hooks';
import { formatShort, streak, WEEKDAY_NAMES } from '../lib/dates';
import { sortTasks, syncTasks } from '../lib/tasks';
import {
  addTaskCategory,
  categoryOf,
  deleteTaskCategory,
  moveTaskCategory,
  TASK_COLORS,
  updateTaskCategory,
  useTaskCategories,
} from '../lib/taskCategories';
import { CatDot, CategorySelect, QuickAddTask, TaskItem, useCompletion } from '../components/TaskItem';
import { Empty, Modal, PageDate } from '../components/ui';
import { Icon } from '../components/Icon';

/** Tasks done today and the day streak. No longer shown on the Tasks page; Today still uses it. */
export function useTaskStats(today: string) {
  return useLiveQuery(async () => {
    const done = await db.tasks.where('completedDate').above('').toArray();
    const days = new Set(done.map((t) => t.completedDate!));
    return {
      doneToday: done.filter((t) => t.completedDate === today).length,
      streak: streak(days, today),
    };
  }, [today]);
}

const TAB_KEY = 'tasksTab';

export default function TasksPage() {
  const today = useToday();
  const categories = useTaskCategories();
  const savedTab = useSetting<number | null>(TAB_KEY, null);
  const tasks = useLiveQuery(() => db.tasks.where('date').equals(today).toArray(), [today]);
  const { complete, fading, visible, toastEl } = useCompletion(today);
  const [dialog, setDialog] = useState<'add' | 'manage' | null>(null);

  const cats = categories ?? [];
  const current = categoryOf(savedTab ?? undefined, cats);
  const tabId = current?.id;
  const inCat = (t: { categoryId?: number }) => categoryOf(t.categoryId, cats)?.id === tabId;

  const openCount = (id: number) =>
    (tasks ?? []).filter((t) => !t.completed && categoryOf(t.categoryId, cats)?.id === id).length;
  const list = visible(sortTasks((tasks ?? []).filter(inCat)));

  return (
    <div className="page">
      <header className="page-head">
        <PageDate />
      </header>

      <div className="cat-tabs" role="tablist" aria-label="Task categories">
        {cats.map((c) => (
          <button
            key={c.id}
            role="tab"
            aria-selected={c.id === tabId}
            className={c.id === tabId ? 'active' : ''}
            onClick={() => void setSetting(TAB_KEY, c.id)}
          >
            <CatDot color={c.color} />
            <span>{c.name}</span>
            <span className="cat-count">{openCount(c.id!)}</span>
          </button>
        ))}
        <button className="cat-tab-tool" onClick={() => setDialog('add')} aria-label="Add a category" title="Add a category">
          <Icon name="plus" size={16} />
        </button>
        <button className="cat-tab-tool" onClick={() => setDialog('manage')}>
          Edit
        </button>
      </div>

      {current && (
        <section className="card">
          <h2>{current.name}</h2>
          <QuickAddTask today={today} categories={cats} defaultCategoryId={tabId} />
          {list.length === 0 ? (
            <Empty>Nothing open in {current.name}. Add something above.</Empty>
          ) : (
            <ul className="task-list">
              {list.map((t) => (
                <TaskItem
                  key={t.id}
                  task={t}
                  today={today}
                  categories={cats}
                  editable
                  leaving={fading.has(t.id!)}
                  onComplete={complete}
                />
              ))}
            </ul>
          )}
          <CompletedList category={current} categories={cats} today={today} />
        </section>
      )}

      {current && <RecurringSection today={today} category={current} categories={cats} />}

      {toastEl}
      {dialog === 'add' && (
        <AddCategoryDialog
          onClose={() => setDialog(null)}
          onAdded={(id) => {
            void setSetting(TAB_KEY, id);
            setDialog(null);
          }}
          existing={cats}
        />
      )}
      {dialog === 'manage' && <ManageCategoriesDialog categories={cats} onClose={() => setDialog(null)} />}
    </div>
  );
}

/** Small "Show completed" link at the bottom of a tab: completed tasks can be restored or deleted for good. */
function CompletedList({ category, categories, today }: { category: TaskCategory; categories: TaskCategory[]; today: string }) {
  const [open, setOpen] = useState(false);
  const [confirmId, setConfirmId] = useState<number | null>(null);
  const done = useLiveQuery(
    () =>
      open
        ? db.tasks
            .where('completedDate')
            .above('')
            .filter((t) => categoryOf(t.categoryId, categories)?.id === category.id)
            .reverse()
            .sortBy('completedDate')
        : [],
    [open, category.id, categories],
  );

  const restore = (t: Task) => {
    // A one-off task comes back onto today's list. A recurring instance stays on its own day,
    // since that day's repeat may already have a fresh copy.
    const patch: Partial<Task> = { completed: false, completedDate: undefined };
    if (!t.recurringId && t.date < today) Object.assign(patch, { date: today, carriedOver: true });
    return db.tasks.update(t.id!, patch);
  };

  return (
    <div className="completed-block">
      <button className="link-btn small muted" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        {open ? 'Hide completed' : 'Show completed'}
      </button>
      {open &&
        (done && done.length > 0 ? (
          <ul className="plain-list completed-list">
            {done.map((t) => (
              <li key={t.id} className="row between">
                <span className="strike-soft grow">{t.title}</span>
                <span className="muted small">{formatShort(t.completedDate!)}</span>
                {(!t.recurringId || t.date === today) && (
                  <button className="link-btn small" onClick={() => void restore(t)}>
                    Restore
                  </button>
                )}
                {confirmId === t.id ? (
                  <button className="link-btn small danger-text" onClick={() => void db.tasks.delete(t.id!)}>
                    Delete for good?
                  </button>
                ) : (
                  <button className="icon-btn" aria-label={`Delete "${t.title}" permanently`} onClick={() => setConfirmId(t.id!)}>
                    <Icon name="trash" size={15} />
                  </button>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted small">No completed tasks in {category.name} yet.</p>
        ))}
    </div>
  );
}

function ColorPicker({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  return (
    <div className="color-picker" role="radiogroup" aria-label="Color">
      <button
        type="button"
        role="radio"
        aria-checked={value === ''}
        aria-label="No color"
        title="No color"
        className={`swatch none ${value === '' ? 'on' : ''}`}
        onClick={() => onChange('')}
      >
        <Icon name="x" size={12} />
      </button>
      {TASK_COLORS.map((c) => (
        <button
          type="button"
          key={c.key}
          role="radio"
          aria-checked={value === c.key}
          aria-label={c.label}
          title={c.label}
          className={`swatch ${value === c.key ? 'on' : ''}`}
          style={{ background: `var(--cat-${c.key})` }}
          onClick={() => onChange(c.key)}
        />
      ))}
    </div>
  );
}

function AddCategoryDialog({
  existing,
  onClose,
  onAdded,
}: {
  existing: TaskCategory[];
  onClose: () => void;
  onAdded: (id: number) => void;
}) {
  const [name, setName] = useState('');
  const [color, setColor] = useState('');
  const [err, setErr] = useState('');
  return (
    <Modal title="New category" onClose={onClose}>
      <form
        className="stack"
        onSubmit={async (e) => {
          e.preventDefault();
          const n = name.trim();
          if (!n) return setErr('Give it a name.');
          if (existing.some((c) => c.name.toLowerCase() === n.toLowerCase()))
            return setErr('You already have a category with that name.');
          onAdded(await addTaskCategory(n, color));
        }}
      >
        <label className="cat-field">
          <span>Name</span>
          <input
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setErr('');
            }}
            placeholder="e.g. Health, Side project"
            autoFocus
          />
        </label>
        <div className="cat-field">
          <span>Color (optional)</span>
          <ColorPicker value={color} onChange={setColor} />
        </div>
        {err && <p className="err small">{err}</p>}
        <div className="row">
          <button className="btn btn-primary" type="submit">
            Add category
          </button>
          <button className="btn" type="button" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </Modal>
  );
}

function ManageCategoriesDialog({ categories, onClose }: { categories: TaskCategory[]; onClose: () => void }) {
  const [deleting, setDeleting] = useState<TaskCategory | null>(null);
  const counts = useLiveQuery(async () => {
    const all = await db.tasks.toArray();
    const m = new Map<number, number>();
    for (const t of all) {
      const id = categoryOf(t.categoryId, categories)?.id;
      if (id !== undefined) m.set(id, (m.get(id) ?? 0) + 1);
    }
    return m;
  }, [categories]);

  if (deleting) {
    return (
      <DeleteCategoryDialog
        category={deleting}
        categories={categories}
        taskCount={counts?.get(deleting.id!) ?? 0}
        onClose={() => setDeleting(null)}
      />
    );
  }

  return (
    <Modal title="Edit categories" onClose={onClose}>
      <p className="muted small">Rename, recolor, reorder or delete. Changes save as you go.</p>
      <ul className="plain-list manage-cats">
        {categories.map((c, i) => (
          <li key={c.id}>
            <div className="row">
              <input
                className="grow"
                defaultValue={c.name}
                aria-label={`Rename ${c.name}`}
                onBlur={(e) => {
                  const v = e.target.value.trim();
                  const clash = categories.some((x) => x.id !== c.id && x.name.toLowerCase() === v.toLowerCase());
                  if (v && v !== c.name && !clash) void updateTaskCategory(c.id!, { name: v });
                  else e.target.value = c.name;
                }}
                onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
              />
              <button
                className="icon-btn"
                aria-label={`Move ${c.name} earlier`}
                title="Move earlier"
                disabled={i === 0}
                onClick={() => void moveTaskCategory(c.id!, -1)}
              >
                ↑
              </button>
              <button
                className="icon-btn"
                aria-label={`Move ${c.name} later`}
                title="Move later"
                disabled={i === categories.length - 1}
                onClick={() => void moveTaskCategory(c.id!, 1)}
              >
                ↓
              </button>
              <button
                className="icon-btn"
                aria-label={`Delete ${c.name}`}
                title={categories.length <= 1 ? 'You need at least one category' : `Delete ${c.name}`}
                disabled={categories.length <= 1}
                onClick={() => setDeleting(c)}
              >
                <Icon name="trash" size={16} />
              </button>
            </div>
            <div className="row between manage-cat-meta">
              <ColorPicker value={c.color} onChange={(color) => void updateTaskCategory(c.id!, { color })} />
              <span className="muted small manage-count">
                {counts?.get(c.id!) ?? 0} task{(counts?.get(c.id!) ?? 0) === 1 ? '' : 's'}
              </span>
            </div>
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

function DeleteCategoryDialog({
  category,
  categories,
  taskCount,
  onClose,
}: {
  category: TaskCategory;
  categories: TaskCategory[];
  taskCount: number;
  onClose: () => void;
}) {
  const others = categories.filter((c) => c.id !== category.id);
  const [mode, setMode] = useState<'move' | 'delete'>('move');
  const [target, setTarget] = useState(others[0]?.id);
  const [err, setErr] = useState('');
  return (
    <Modal title={`Delete “${category.name}”?`} onClose={onClose}>
      {taskCount > 0 ? (
        <div className="stack">
          <p>
            {category.name} has {taskCount} task{taskCount === 1 ? '' : 's'} (open and completed), plus any recurring
            tasks in it. What should happen to them?
          </p>
          <label className="radio-row">
            <input type="radio" name="del-mode" checked={mode === 'move'} onChange={() => setMode('move')} />
            <span>Move them to</span>
            <CategorySelect
              value={target}
              categories={others}
              onChange={(id) => {
                setTarget(id);
                setMode('move');
              }}
            />
          </label>
          <label className="radio-row">
            <input type="radio" name="del-mode" checked={mode === 'delete'} onChange={() => setMode('delete')} />
            <span>Delete them permanently</span>
          </label>
        </div>
      ) : (
        <p>
          {category.name} has no tasks. Any recurring tasks in it will move to {others.find((o) => o.id === target)?.name}.
        </p>
      )}
      {err && <p className="err small">{err}</p>}
      <div className="row">
        <button
          className="btn btn-danger"
          onClick={async () => {
            try {
              await deleteTaskCategory(category.id!, taskCount > 0 && mode === 'delete' ? null : (target ?? others[0].id!));
              onClose();
            } catch (e) {
              setErr((e as Error).message);
            }
          }}
        >
          Delete category
        </button>
        <button className="btn" onClick={onClose}>
          Cancel
        </button>
      </div>
    </Modal>
  );
}

function RecurringSection({
  today,
  category,
  categories,
}: {
  today: string;
  category: TaskCategory;
  categories: TaskCategory[];
}) {
  const all = useLiveQuery(() => db.recurring.toArray(), []);
  const items = (all ?? []).filter((r) => categoryOf(r.categoryId, categories)?.id === category.id);
  const [title, setTitle] = useState('');
  const [priority, setPriority] = useState<Priority>('med');
  const [kind, setKind] = useState<RecurringTask['kind']>('daily');
  const [weekdays, setWeekdays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [confirmId, setConfirmId] = useState<number | null>(null);

  const add = async (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    if (kind === 'weekdays' && weekdays.length === 0) return;
    await db.recurring.add({
      title: title.trim(),
      priority,
      category: '',
      categoryId: category.id,
      kind,
      weekdays: kind === 'daily' ? [] : [...weekdays].sort(),
      active: true,
      createdAt: Date.now(),
    });
    setTitle('');
    await syncTasks(today);
  };

  return (
    <section className="card">
      <h2>Recurring in {category.name}</h2>
      <form className="recurring-form" onSubmit={add}>
        <div className="row wrap">
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Stretch for 10 minutes"
            aria-label="Recurring task title"
            className="grow"
          />
          <select value={priority} onChange={(e) => setPriority(e.target.value as Priority)} aria-label="Priority">
            <option value="high">High</option>
            <option value="med">Med</option>
            <option value="low">Low</option>
          </select>
        </div>
        <div className="row wrap">
          <select value={kind} onChange={(e) => setKind(e.target.value as RecurringTask['kind'])} aria-label="Repeat">
            <option value="daily">Every day</option>
            <option value="weekdays">On specific days</option>
          </select>
          {kind === 'weekdays' && (
            <div className="weekday-picker">
              {WEEKDAY_NAMES.map((n, i) => (
                <button
                  type="button"
                  key={n}
                  className={weekdays.includes(i) ? 'on' : ''}
                  aria-pressed={weekdays.includes(i)}
                  onClick={() => setWeekdays((w) => (w.includes(i) ? w.filter((x) => x !== i) : [...w, i]))}
                >
                  {n.slice(0, 2)}
                </button>
              ))}
            </div>
          )}
          <button className="btn btn-primary" type="submit">
            Add recurring
          </button>
        </div>
      </form>
      {items.length > 0 ? (
        <ul className="plain-list">
          {items.map((r) => (
            <li key={r.id} className={`row between wrap ${r.active ? '' : 'paused'}`}>
              <span>
                <span className={`prio prio-${r.priority}`} /> {r.title}
                <span className="muted small">
                  {' · '}
                  {r.kind === 'daily' ? 'every day' : r.weekdays.map((d) => WEEKDAY_NAMES[d]).join(', ')}
                </span>
              </span>
              <span className="row">
                <CategorySelect
                  value={categoryOf(r.categoryId, categories)?.id}
                  categories={categories}
                  onChange={(id) => void db.recurring.update(r.id!, { categoryId: id })}
                />
                <button
                  className="btn btn-small"
                  onClick={async () => {
                    await db.recurring.update(r.id!, { active: !r.active });
                    await syncTasks(today);
                  }}
                >
                  {r.active ? 'Pause' : 'Resume'}
                </button>
                {confirmId === r.id ? (
                  <button className="link-btn small danger-text" onClick={() => void db.recurring.delete(r.id!)}>
                    Stop repeating?
                  </button>
                ) : (
                  <button
                    className="icon-btn"
                    aria-label="Delete recurring task"
                    title="Stop repeating (past tasks are kept)"
                    onClick={() => setConfirmId(r.id!)}
                  >
                    <Icon name="trash" size={16} />
                  </button>
                )}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <Empty>No recurring tasks in {category.name}.</Empty>
      )}
    </section>
  );
}
