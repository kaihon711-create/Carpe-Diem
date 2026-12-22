import { useCallback, useEffect, useRef, useState } from 'react';
import { db, type Priority, type Task, type TaskCategory } from '../db';
import { formatShort } from '../lib/dates';
import { categoryOf } from '../lib/taskCategories';
import { Icon } from './Icon';

export async function toggleTask(task: Task, today: string) {
  const completed = !task.completed;
  await db.tasks.update(task.id!, { completed, completedDate: completed ? today : undefined });
}

/** How long a checked task stays visible (fading) and how long the Undo message stays. */
const FADE_MS = 1000;
const UNDO_MS = 5000;

/**
 * Checking a task: it's saved as completed at once, fades out over ~1 s, then leaves the list.
 * A "Task completed · Undo" message stays for ~5 s. `fading` holds tasks still visible while fading.
 */
export function useCompletion(today: string) {
  const [fading, setFading] = useState<Set<number>>(() => new Set());
  const [toast, setToast] = useState<{ id: number; title: string } | null>(null);
  const timers = useRef<number[]>([]);
  const toastTimer = useRef<number | undefined>(undefined);

  useEffect(
    () => () => {
      timers.current.forEach((t) => window.clearTimeout(t));
      window.clearTimeout(toastTimer.current);
    },
    [],
  );

  const complete = useCallback(
    async (task: Task) => {
      const id = task.id!;
      setFading((s) => new Set(s).add(id));
      await db.tasks.update(id, { completed: true, completedDate: today });
      timers.current.push(
        window.setTimeout(() => setFading((s) => {
          const n = new Set(s);
          n.delete(id);
          return n;
        }), FADE_MS),
      );
      window.clearTimeout(toastTimer.current);
      setToast({ id, title: task.title });
      toastTimer.current = window.setTimeout(() => setToast(null), UNDO_MS);
    },
    [today],
  );

  const undo = useCallback(async () => {
    if (!toast) return;
    await db.tasks.update(toast.id, { completed: false, completedDate: undefined });
    setFading((s) => {
      const n = new Set(s);
      n.delete(toast.id);
      return n;
    });
    window.clearTimeout(toastTimer.current);
    setToast(null);
  }, [toast]);

  const toastEl = toast ? (
    <div className="toast" role="status" aria-live="polite">
      <span>Task completed</span>
      <span aria-hidden="true">·</span>
      <button className="link-btn" onClick={() => void undo()}>
        Undo
      </button>
    </div>
  ) : null;

  /** Open tasks plus any that are still fading out. */
  const visible = (tasks: Task[]) => tasks.filter((t) => !t.completed || fading.has(t.id!));

  return { complete, fading, visible, toastEl };
}

export function CategorySelect({
  value,
  categories,
  onChange,
}: {
  value: number | undefined;
  categories: TaskCategory[];
  onChange: (id: number) => void;
}) {
  return (
    <select value={value ?? ''} onChange={(e) => onChange(Number(e.target.value))} aria-label="Category">
      {categories.map((c) => (
        <option key={c.id} value={c.id}>
          {c.name}
        </option>
      ))}
    </select>
  );
}

export function CatDot({ color }: { color: string }) {
  return color ? <span className="cat-dot" style={{ background: `var(--cat-${color})` }} aria-hidden="true" /> : null;
}

export function TaskItem({
  task,
  today,
  categories,
  editable = false,
  showCategory = false,
  leaving = false,
  onComplete,
}: {
  task: Task;
  today: string;
  categories: TaskCategory[];
  editable?: boolean;
  showCategory?: boolean;
  leaving?: boolean;
  onComplete: (task: Task) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(task);
  const cat = categoryOf(task.categoryId, categories);

  if (editing) {
    return (
      <li className="task editing">
        <form
          className="task-edit"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!draft.title.trim()) return;
            await db.tasks.update(task.id!, {
              title: draft.title.trim(),
              priority: draft.priority,
              categoryId: draft.categoryId,
              dueDate: draft.dueDate || undefined,
            });
            setEditing(false);
          }}
        >
          <input
            value={draft.title}
            onChange={(e) => setDraft({ ...draft, title: e.target.value })}
            aria-label="Task title"
            autoFocus
          />
          <div className="row wrap">
            <select
              value={draft.priority}
              onChange={(e) => setDraft({ ...draft, priority: e.target.value as Priority })}
              aria-label="Priority"
            >
              <option value="high">High</option>
              <option value="med">Medium</option>
              <option value="low">Low</option>
            </select>
            <CategorySelect
              value={draft.categoryId ?? cat?.id}
              categories={categories}
              onChange={(id) => setDraft({ ...draft, categoryId: id })}
            />
            <input
              type="date"
              value={draft.dueDate ?? ''}
              onChange={(e) => setDraft({ ...draft, dueDate: e.target.value })}
              aria-label="Due date"
            />
            <button className="btn btn-primary" type="submit">
              Save
            </button>
            <button className="btn" type="button" onClick={() => setEditing(false)}>
              Cancel
            </button>
          </div>
        </form>
      </li>
    );
  }

  const overdue = task.dueDate && !task.completed && task.dueDate < today;
  // The old free-text label, shown only when it adds something beyond the hub's name.
  const legacyTag = task.category && task.category.toLowerCase() !== cat?.name.toLowerCase() ? task.category : '';
  return (
    <li className={`task ${task.completed ? 'done' : ''} ${leaving ? 'leaving' : ''}`}>
      <label className="task-check">
        <input
          type="checkbox"
          checked={task.completed}
          onChange={() => (task.completed ? void toggleTask(task, today) : onComplete(task))}
        />
        <span className={`prio prio-${task.priority}`} title={`${task.priority} priority`} />
        <span className="task-title">{task.title}</span>
      </label>
      <div className="task-meta">
        {showCategory && cat && (
          <span className="chip cat-chip">
            <CatDot color={cat.color} />
            {cat.name}
          </span>
        )}
        {task.carriedOver && !task.completed && (
          <span className="chip chip-warn" title={`From ${formatShort(task.originalDate)}`}>
            carried over
          </span>
        )}
        {task.recurringId && (
          <span className="chip" title="Recurring">
            <Icon name="repeat" size={12} />
          </span>
        )}
        {legacyTag && <span className="chip">{legacyTag}</span>}
        {task.dueDate && (
          <span className={`chip ${overdue ? 'chip-danger' : ''}`}>due {formatShort(task.dueDate)}</span>
        )}
        {editable && (
          <>
            <button
              className="icon-btn"
              onClick={() => {
                setDraft({ ...task, categoryId: task.categoryId ?? cat?.id });
                setEditing(true);
              }}
              aria-label="Edit task"
            >
              <Icon name="edit" size={16} />
            </button>
            <button className="icon-btn" onClick={() => db.tasks.delete(task.id!)} aria-label="Delete task">
              <Icon name="trash" size={16} />
            </button>
          </>
        )}
      </div>
    </li>
  );
}

/** Add a task for today. It goes into `defaultCategoryId` (the open tab) unless another category is picked. */
export function QuickAddTask({
  today,
  categories,
  defaultCategoryId,
  compact = false,
}: {
  today: string;
  categories: TaskCategory[];
  defaultCategoryId: number | undefined;
  compact?: boolean;
}) {
  const [title, setTitle] = useState('');
  const [priority, setPriority] = useState<Priority>('med');
  const [categoryId, setCategoryId] = useState(defaultCategoryId);
  const [dueDate, setDueDate] = useState('');

  // Switching tabs resets the category to the new tab.
  useEffect(() => setCategoryId(defaultCategoryId), [defaultCategoryId]);

  return (
    <form
      className="quick-add"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!title.trim()) return;
        await db.tasks.add({
          title: title.trim(),
          priority,
          category: '',
          categoryId: categoryId ?? categories[0]?.id,
          dueDate: dueDate || undefined,
          date: today,
          originalDate: today,
          carriedOver: false,
          completed: false,
          createdAt: Date.now(),
        });
        setTitle('');
        setDueDate('');
        setCategoryId(defaultCategoryId);
      }}
    >
      <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Add a task…" aria-label="New task" />
      <select value={priority} onChange={(e) => setPriority(e.target.value as Priority)} aria-label="Priority">
        <option value="high">High</option>
        <option value="med">Med</option>
        <option value="low">Low</option>
      </select>
      {categories.length > 0 && (
        <CategorySelect value={categoryId} categories={categories} onChange={setCategoryId} />
      )}
      {!compact && (
        <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} aria-label="Due date" />
      )}
      <button className="btn btn-primary" type="submit" aria-label="Add task">
        <Icon name="plus" size={16} />
      </button>
    </form>
  );
}
