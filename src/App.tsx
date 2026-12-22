import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { db } from './db';
import { TodayContext, useTodayClock } from './lib/hooks';
import TodayPage from './pages/Today';
import TasksPage from './pages/Tasks';
import NewsPage from './pages/News';
import BooksPage from './pages/Books';
import BookDetail from './pages/BookDetail';
import Insights from './pages/Insights';
import Recommendations from './pages/Recommendations';
import LearnPage from './pages/Learn';
import SettingsPage from './pages/Settings';
import BriefingPage from './pages/Briefing';
import NewsSettingsPage from './pages/NewsSettings';
import { ensureDefaultTopics, ensureTodaysBriefing } from './lib/briefing';
import { backfillLegacyConceptDays } from './lib/concepts';
import { ensureTaskCategories } from './lib/taskCategories';
import { ensureWorkouts } from './lib/workouts';
import WorkoutsPage from './pages/Workouts';
import ExplorePage from './pages/Explore';

const NAV: { to: string; label: string }[] = [
  { to: '/', label: 'Today' },
  { to: '/briefing', label: 'Briefing' },
  { to: '/tasks', label: 'Tasks' },
  { to: '/workouts', label: 'Workouts' },
  { to: '/news', label: 'News' },
  { to: '/books', label: 'Books' },
  { to: '/learn', label: 'Learn' },
  { to: '/settings', label: 'Settings' },
];

export function getTheme(): 'light' | 'dark' {
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
}

export function setTheme(t: 'light' | 'dark') {
  document.documentElement.dataset.theme = t;
  localStorage.setItem('dh-theme', t);
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', getComputedStyle(document.documentElement).getPropertyValue('--bg').trim());
}

export default function App() {
  const today = useTodayClock();
  const [theme, setThemeState] = useState(getTheme());
  const { pathname } = useLocation();
  const navList = useRef<HTMLUListElement>(null);

  // On narrow screens the nav scrolls sideways: keep the current page's link in view.
  useEffect(() => {
    const ul = navList.current;
    const a = ul?.querySelector<HTMLElement>('a.active');
    if (!ul || !a || ul.scrollWidth <= ul.clientWidth) return;
    ul.scrollTo({ left: a.offsetLeft - ul.offsetLeft - (ul.clientWidth - a.offsetWidth) / 2 });
  }, [pathname]);

  useEffect(() => {
    db.settings
      .get('startDate')
      .then((row) => (row ? undefined : db.settings.put({ key: 'startDate', value: today })))
      // Keep the concept archive's pre-upgrade days (old concept bank) as they were.
      .then(() => backfillLegacyConceptDays(today))
      // File every task under a category hub (sets up Daily, Classes, Creative, Career the first time).
      .then(() => ensureTaskCategories())
      // Set up the default workout program the first time.
      .then(() => ensureWorkouts());
    // Ask the browser not to evict our data under storage pressure.
    void navigator.storage?.persist?.();
  }, [today]);

  // First open of the day: set up default topics, then fetch today's briefing.
  useEffect(() => {
    void ensureDefaultTopics().then(ensureTodaysBriefing);
  }, [today]);

  const toggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    setThemeState(next);
  };

  return (
    <TodayContext.Provider value={today}>
      <div className="shell">
        <header className="topbar">
          <nav className="nav" aria-label="Main">
            <Link to="/" className="brand" aria-label="Carpe Diem home">
              <img className="logo" src="/salmon-128.png" width={36} height={36} alt="" />
              <span className="brand-name">Carpe Diem</span>
            </Link>
            <ul ref={navList}>
              {NAV.map((n) => (
                <li key={n.to}>
                  <NavLink to={n.to} end={n.to === '/'}>
                    {n.label}
                  </NavLink>
                </li>
              ))}
            </ul>
            <button className="theme-toggle" onClick={toggleTheme} aria-label="Toggle dark mode">
              {theme === 'dark' ? 'Light' : 'Dark'}
            </button>
          </nav>
        </header>
        <main className="main">
          <Routes>
            <Route path="/" element={<TodayPage />} />
            <Route path="/tasks" element={<TasksPage />} />
            <Route path="/workouts" element={<WorkoutsPage />} />
            <Route path="/briefing" element={<BriefingPage />} />
            <Route path="/news-settings" element={<NewsSettingsPage />} />
            <Route path="/news" element={<NewsPage />} />
            <Route path="/books" element={<BooksPage />} />
            <Route path="/books/insights" element={<Insights />} />
            <Route path="/books/recommended" element={<Recommendations />} />
            <Route path="/books/:id" element={<BookDetail />} />
            <Route path="/learn" element={<LearnPage />} />
            <Route path="/learn/concept/:id" element={<ExplorePage />} />
            <Route
              path="/settings"
              element={
                <SettingsPage
                  theme={theme}
                  onTheme={(t) => {
                    setTheme(t);
                    setThemeState(t);
                  }}
                />
              }
            />
          </Routes>
        </main>
      </div>
    </TodayContext.Provider>
  );
}
