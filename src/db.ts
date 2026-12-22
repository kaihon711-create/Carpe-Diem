import Dexie, { type Table } from 'dexie';
import { migrateLibrary } from './lib/migrate';
import type { RankedStory } from '../server/storyPlugin';

export type { RankedStory, StoryArticle } from '../server/storyPlugin';

export type Priority = 'high' | 'med' | 'low';

export interface Task {
  id?: number;
  title: string;
  priority: Priority;
  /** Free-text label from before category hubs. Kept as-is (shown as a tag if it isn't the hub's name). */
  category: string;
  /** The category hub (tab) this task belongs to. */
  categoryId?: number;
  dueDate?: string; // YYYY-MM-DD
  date: string; // the day this task is listed on (YYYY-MM-DD)
  originalDate: string; // the day it was first created for
  carriedOver: boolean;
  completed: boolean;
  completedDate?: string; // YYYY-MM-DD
  recurringId?: number;
  createdAt: number;
}

export interface RecurringTask {
  id?: number;
  title: string;
  priority: Priority;
  category: string; // legacy free-text label
  categoryId?: number;
  kind: 'daily' | 'weekdays';
  weekdays: number[]; // 0 = Sunday ... 6 = Saturday
  active: boolean;
  createdAt: number;
}

export type ArticleStatus = 'to-read' | 'read';

export interface Article {
  id?: number;
  title: string;
  url: string;
  source: string;
  tags: string[];
  date: string; // date added / published
  status: ArticleStatus;
  readDate?: string;
  rating: number; // 0 = unrated, 1-5
  notes: string;
  createdAt: number;
}

export type BookStatus = 'want' | 'reading' | 'finished' | 'abandoned';

export interface BookQuote {
  text: string;
  page?: number;
}

export interface BookReflection {
  keyIdeas: string; // one idea per line
  disagreed: string;
  changedThinking: string;
  apply: string;
}

export type Reread = 'yes' | 'maybe' | 'no' | null;

export interface Book {
  id?: number;
  title: string;
  author: string;
  /** Legacy single genre from v1/v2. Kept as-is; it was copied into a category on upgrade. */
  genre: string;
  totalPages: number;
  currentPage: number;
  status: BookStatus; // 'finished' is the "Read" shelf
  startDate?: string;
  finishDate?: string;
  rating: number;
  notes: string;
  quotes: BookQuote[];
  createdAt: number;
  // v3
  updatedAt: number;
  categoryIds: number[];
  themes: string[];
  subjects: string[]; // from Open Library
  coverUrl?: string;
  olKey?: string; // Open Library work key, e.g. /works/OL123W
  publishYear?: number;
  reflection: BookReflection;
  wouldReread: Reread;
  recommendTo: string;
}

/** A task category hub, shown as a tab on the Tasks page. */
export interface TaskCategory {
  id?: number;
  name: string;
  color: string; // key into TASK_COLORS ('' = no color)
  order: number;
  createdAt: number;
}

export interface Category {
  id?: number;
  name: string;
  createdAt: number;
}

/** A dated entry in a book's reflection journal. */
export interface JournalEntry {
  id?: number;
  bookId: number;
  date: string;
  text: string;
  createdAt: number;
}

export type RecAction = 'not-interested' | 'already-read' | 'added';

/** What you did with a recommendation, so it isn't suggested again. */
export interface RecFeedback {
  id?: number;
  key: string; // normalized "title|author"
  title: string;
  author: string;
  action: RecAction;
  at: number;
}

export interface ReadingLog {
  id?: number;
  bookId: number;
  date: string;
  pages: number; // pages read in this entry
}

export interface WordProgress {
  wordId: string;
  status: 'learning' | 'known';
  stage: number; // index into REVIEW_INTERVALS for the next review
  nextReview?: string; // YYYY-MM-DD, set while learning
  lastReviewed: string;
  timesMissed: number;
}

export interface Setting {
  key: string;
  value: unknown;
}

// ---------- Daily briefing ----------

export interface FeedSource {
  url: string;
  name: string;
}

export interface NewsTopic {
  id?: number;
  name: string;
  enabled: boolean;
  order: number;
  sources: FeedSource[];
  include: string[]; // keep only stories mentioning one of these (if any)
  exclude: string[]; // drop stories mentioning any of these
}

export interface Story {
  id: string; // hash of the normalized link
  topicId: number;
  title: string;
  link: string;
  source: string;
  feedUrl: string;
  publishedAt: number; // epoch ms (fetch time if the feed gave none)
  summary: string;
  fetchedAt: number;
}

export type SignalKind = 'hide' | 'more' | 'less-source' | 'save';

export interface StorySignal {
  id?: number;
  kind: SignalKind;
  storyId: string;
  topicId: number;
  source: string;
  terms: string[];
  at: number;
}

/** Snapshot of a concept from the original (pre-upgrade) bank, kept so old archive days still show it. */
export interface LegacyConcept {
  id: string;
  title: string;
  field: string;
  explanation: string;
  whyItMatters: string;
}

/** Which concept was shown on a date. Saved once, so a day never changes after the fact. */
export interface ConceptDay {
  date: string; // YYYY-MM-DD
  conceptId: string; // id in concepts.json, or 'legacy:<id>' for days before the upgrade
  skipped: string[]; // concepts dismissed with "I know this, show another" on this date
  assignedAt: number;
  legacy?: LegacyConcept;
}

/** Per-concept flags and notes. */
export interface ConceptStatus {
  conceptId: string;
  knownAt?: number; // "I know this": never picked again
  savedAt?: number; // "Save for later"
  notes?: string;
  notesUpdatedAt?: number;
}

export type ResearchKind = 'paper' | 'book' | 'video' | 'podcast' | 'article' | 'reference';

/** A link saved from a concept's Explore page. */
export interface SavedResearch {
  id?: number;
  conceptId: string;
  kind: ResearchKind;
  title: string;
  url: string;
  detail?: string; // authors · year, source · date, etc.
  savedAt: number;
}

/** Cached Explore results (7 days). Not exported: it can always be fetched again. */
export interface ExploreCacheRow {
  key: string; // `${conceptId}:${section}`
  fetchedAt: number;
  data: unknown;
}

/** Cached "Go deeper with AI" result per concept. Exported, since it cost an API call. */
export interface ConceptAI {
  conceptId: string;
  generatedAt: number;
  model: string;
  result: unknown;
}

/** Which fun fact was shown on a date. Saved once, so a day never changes after the fact. */
export interface FactDay {
  date: string; // YYYY-MM-DD
  factId: string; // id in facts.json
  skipped: string[]; // facts dismissed with "I knew this, show another" on this date
  assignedAt: number;
}

/** Per-fact flags. */
export interface FactStatus {
  factId: string;
  knownAt?: number; // "I knew this": never shown again
  savedAt?: number; // "Save": listed under Learn → Saved facts
}

// ---------- Workouts ----------

/** A tab on the Workouts page. 'counter' groups hold daily rep counters (Everyday); 'log' groups hold exercise logs. */
export interface WorkoutGroup {
  id?: number;
  name: string;
  kind: 'counter' | 'log';
  order: number;
  createdAt: number;
}

export type ExerciseType = 'counter' | 'sets' | 'total' | 'hold';

/** A target. Weights are always stored in pounds; holds in seconds. */
export interface ExerciseTarget {
  sets?: number;
  reps?: number;
  weight?: number;
  seconds?: number;
  total?: number;
}

export interface Exercise {
  id?: number;
  groupId: number;
  name: string;
  type: ExerciseType;
  target: ExerciseTarget | null; // null = no target yet
  perSide: '' | 'arm' | 'leg'; // "each arm" / "each leg"
  weightMode: 'none' | 'added' | 'load'; // +45 lbs added to bodyweight, or a 195 lbs load
  notes: string;
  order: number;
  createdAt: number;
}

/** One tap or typed number on a daily rep counter. A day's total is the sum of its entries. */
export interface RepEntry {
  id?: number;
  exerciseId: number;
  date: string; // YYYY-MM-DD, local time
  reps: number; // can be negative (a correction)
  at: number;
  target?: number; // the movement's target when this was logged
}

export interface SessionSet {
  reps?: number;
  weight?: number; // pounds
  seconds?: number;
}

/** A logged session of a Pull / Push / Legs exercise. */
export interface WorkoutSession {
  id?: number;
  exerciseId: number;
  date: string;
  sets: SessionSet[]; // sets × reps and holds
  total?: number; // total reps in a session
  target: ExerciseTarget | null; // the target at the time
  hit?: boolean; // met or beat that target
  notes: string;
  createdAt: number;
}

export interface Briefing {
  date: string; // YYYY-MM-DD
  builtAt: number;
  topics: { topicId: number; name: string; storyIds: string[] }[];
  errors: { url: string; source: string; error: string }[];
}

/** One day's Story of the Day: the ranked candidates and which one is shown. */
export interface StoryDay {
  date: string; // YYYY-MM-DD
  pickedAt: number;
  checkedAt: number; // last "developing" check
  stories: RankedStory[]; // best first, as ranked when picked
  currentKey: string; // the story shown (changes with "show next")
  dismissed: string[]; // keys passed over with "Not significant to me"
  developing?: { headline: string; link: string; source: string; outlets: number; at: number };
  ai: { used: boolean; model?: string; note?: string };
  gdelt: { used: boolean; note?: string };
  feeds: { checked: number; ok: number; failed: { name: string; error: string }[] };
}

class DailyHubDB extends Dexie {
  tasks!: Table<Task, number>;
  recurring!: Table<RecurringTask, number>;
  articles!: Table<Article, number>;
  books!: Table<Book, number>;
  readingLog!: Table<ReadingLog, number>;
  wordProgress!: Table<WordProgress, string>;
  settings!: Table<Setting, string>;
  newsTopics!: Table<NewsTopic, number>;
  stories!: Table<Story, string>;
  signals!: Table<StorySignal, number>;
  briefings!: Table<Briefing, string>;
  categories!: Table<Category, number>;
  journal!: Table<JournalEntry, number>;
  recFeedback!: Table<RecFeedback, number>;
  conceptDays!: Table<ConceptDay, string>;
  conceptStatus!: Table<ConceptStatus, string>;
  savedResearch!: Table<SavedResearch, number>;
  exploreCache!: Table<ExploreCacheRow, string>;
  conceptAI!: Table<ConceptAI, string>;
  factDays!: Table<FactDay, string>;
  factStatus!: Table<FactStatus, string>;
  taskCategories!: Table<TaskCategory, number>;
  workoutGroups!: Table<WorkoutGroup, number>;
  exercises!: Table<Exercise, number>;
  repEntries!: Table<RepEntry, number>;
  workoutSessions!: Table<WorkoutSession, number>;
  storyDays!: Table<StoryDay, string>;

  constructor() {
    // Database name stays 'daily-hub' (the app's old name): renaming it would orphan all saved data.
    super('daily-hub');
    this.version(1).stores({
      tasks: '++id, date, completedDate, recurringId',
      recurring: '++id',
      articles: '++id, status, source, date, readDate, *tags',
      books: '++id, status, finishDate',
      readingLog: '++id, bookId, date',
      wordProgress: 'wordId, status, nextReview',
      settings: 'key',
    });
    this.version(2).stores({
      newsTopics: '++id, order',
      stories: 'id, topicId, publishedAt, fetchedAt',
      signals: '++id, kind, storyId, source',
      briefings: 'date',
    });
    this.version(3)
      .stores({
        books: '++id, status, finishDate, *categoryIds, *themes',
        categories: '++id, name',
        journal: '++id, bookId, date',
        recFeedback: '++id, key, action',
      })
      .upgrade((tx) => migrateLibrary(tx.table('books'), tx.table('categories')));
    // v4: saved daily concept assignments, known/saved flags and notes, Explore data.
    // Past days are filled in from the old concept bank by backfillLegacyConceptDays() on start-up.
    this.version(4).stores({
      conceptDays: 'date, conceptId',
      conceptStatus: 'conceptId, knownAt, savedAt',
      savedResearch: '++id, conceptId, kind, url',
      exploreCache: 'key, fetchedAt',
      conceptAI: 'conceptId',
    });
    // v5: fun fact of the day (new tables only; nothing existing changes).
    this.version(5).stores({
      factDays: 'date, factId',
      factStatus: 'factId, knownAt, savedAt',
    });
    // v6: task category hubs. Existing tasks get a categoryId from ensureTaskCategories() on start-up
    // (also run after importing a backup); their old free-text category is kept untouched.
    this.version(6).stores({
      tasks: '++id, date, completedDate, recurringId, categoryId',
      taskCategories: '++id, order',
    });
    // v7: workouts (new tables only). The default groups and exercises come from ensureWorkouts().
    this.version(7).stores({
      workoutGroups: '++id, order',
      exercises: '++id, groupId, order',
      repEntries: '++id, exerciseId, date',
      workoutSessions: '++id, exerciseId, date',
    });
    // v8: Story of the Day, one row per date (new table only).
    this.version(8).stores({
      storyDays: 'date',
    });
  }
}

export const db = new DailyHubDB();

export const TABLE_NAMES = [
  'tasks',
  'recurring',
  'articles',
  'books',
  'readingLog',
  'wordProgress',
  'settings',
  'newsTopics',
  'stories',
  'signals',
  'briefings',
  'categories',
  'journal',
  'recFeedback',
  'conceptDays',
  'conceptStatus',
  'savedResearch',
  'conceptAI',
  'factDays',
  'factStatus',
  'taskCategories',
  'workoutGroups',
  'exercises',
  'repEntries',
  'workoutSessions',
  'storyDays',
] as const;
// Not in TABLE_NAMES (so not exported or replaced on import): exploreCache.

export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  const row = await db.settings.get(key);
  return row === undefined ? fallback : (row.value as T);
}

export function setSetting(key: string, value: unknown) {
  return db.settings.put({ key, value });
}
