import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import { useToday } from '../lib/hooks';
import { wordForDate } from '../lib/daily';
import { useConceptOfDay } from '../lib/concepts';
import { useFactOfDay } from '../lib/facts';
import { dueWords } from '../lib/srs';
import { sortTasks } from '../lib/tasks';
import { WordCard } from '../components/WordCard';
import { ConceptCard } from '../components/ConceptCard';
import { FactCard } from '../components/FactCard';
import { QuickAddTask, TaskItem, useCompletion } from '../components/TaskItem';
import { useTaskCategories } from '../lib/taskCategories';
import { BookProgress } from '../components/BookProgress';
import { BriefingCard } from '../components/BriefingCard';
import { Empty, PageDate } from '../components/ui';
import { Icon } from '../components/Icon';
import { useTaskStats } from './Tasks';
import { setArticleStatus } from './News';
import { TodaysWorkoutCard } from './Workouts';

export default function TodayPage() {
  const today = useToday();
  const word = wordForDate(today);
  const conceptDay = useConceptOfDay(today);
  const factDay = useFactOfDay(today);
  const tasks = useLiveQuery(() => db.tasks.where('date').equals(today).toArray(), [today]);
  const taskStats = useTaskStats(today);
  const due = useLiveQuery(() => dueWords(today), [today]);
  const reading = useLiveQuery(() => db.books.where('status').equals('reading').toArray(), []);
  const queue = useLiveQuery(
    () => db.articles.where('status').equals('to-read').reverse().sortBy('createdAt').then((a) => a.slice(0, 5)),
    [],
  );

  const categories = useTaskCategories() ?? [];
  const { complete, fading, visible, toastEl } = useCompletion(today);
  // Today's open tasks from every category, each labelled with its category.
  const sorted = visible(sortTasks(tasks ?? []));

  return (
    <div className="page">
      <header className="page-head">
        <PageDate />
      </header>

      {due && due.length > 0 && (
        <Link to="/learn" className="banner">
          <Icon name="spark" /> {due.length} word{due.length === 1 ? '' : 's'} due for review →
        </Link>
      )}

      <div className="grid-2 learn-cards">
        <div className="learn-col">
          <WordCard word={word} />
          {factDay?.fact ? (
            <FactCard fact={factDay.fact} date={today} />
          ) : (
            <article className="card fact-card">
              <h3 className="fact-title">Fun fact</h3>
              <p className="muted">{factDay === undefined ? 'Loading…' : 'You’ve seen every fact. New ones arrive with updates.'}</p>
            </article>
          )}
        </div>
        {conceptDay?.concept ? (
          <ConceptCard concept={conceptDay.concept} date={today} />
        ) : (
          <article className="card concept-card">
            <div className="eyebrow">Concept of the day</div>
            <p className="muted">{conceptDay === undefined ? 'Loading…' : 'You’ve marked every concept as known. Bring some back from Learn → Known.'}</p>
          </article>
        )}
      </div>

      <BriefingCard today={today} />

      <section className="card">
        <div className="row between">
          <h2>Today’s tasks</h2>
          <span className="muted small row">
            {taskStats?.doneToday ?? 0} done · <Icon name="flame" size={14} /> {taskStats?.streak ?? 0}
          </span>
        </div>
        <QuickAddTask today={today} categories={categories} defaultCategoryId={categories[0]?.id} compact />
        {sorted.length === 0 ? (
          <Empty>Nothing open today.</Empty>
        ) : (
          <ul className="task-list">
            {sorted.map((t) => (
              <TaskItem
                key={t.id}
                task={t}
                today={today}
                categories={categories}
                showCategory
                leaving={fading.has(t.id!)}
                onComplete={complete}
              />
            ))}
          </ul>
        )}
        <Link to="/tasks" className="link-btn">
          Manage tasks →
        </Link>
      </section>

      <TodaysWorkoutCard today={today} />

      <div className="grid-2">
        <section className="card">
          <h2>Currently reading</h2>
          {reading && reading.length > 0 ? (
            reading.map((b) => (
              <div key={b.id} className="reading-item">
                <div>
                  <strong>{b.title}</strong> <span className="muted small">{b.author}</span>
                </div>
                <BookProgress book={b} today={today} />
              </div>
            ))
          ) : (
            <Empty>
              No book in progress. <Link to="/books">Add one →</Link>
            </Empty>
          )}
        </section>

        <section className="card">
          <h2>Saved to read</h2>
          {queue && queue.length > 0 ? (
            <ul className="plain-list">
              {queue.map((a) => (
                <li key={a.id} className="row between">
                  <span className="grow ellipsis">
                    {a.url ? (
                      <a href={a.url} target="_blank" rel="noreferrer noopener">
                        {a.title}
                      </a>
                    ) : (
                      a.title
                    )}
                    {a.source && <span className="muted small"> · {a.source}</span>}
                  </span>
                  <button className="btn btn-small" onClick={() => setArticleStatus(a, 'read', today)}>
                    Read ✓
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>
              Your reading queue is empty. <Link to="/news">Save an article →</Link>
            </Empty>
          )}
        </section>
      </div>
      {toastEl}
    </div>
  );
}
