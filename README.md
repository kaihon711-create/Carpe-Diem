# Carpe Diem

A personal dashboard for your day: tasks, a word and a concept to learn, books, a curated morning news briefing, and articles you're reading. Your data lives in your browser. There's no account and no cloud server. A small local helper, started by the same `npm run dev`, fetches news feeds.

## Run it

You need Node.js 18 or newer (`brew install node` on a Mac).

```bash
cd daily-hub        # the folder keeps its original name
npm install        # first time only
npm run dev
```

Open http://localhost:5173.

**On your phone:** with your phone on the same Wi-Fi as your computer, open the `Network:` address that `npm run dev` prints (e.g. `http://192.168.1.20:5173`). Note that the phone keeps its **own** separate data; use Export/Import to move data between devices.

Other commands:

| Command | What it does |
| --- | --- |
| `npm run build` | Type-check and build a static site into `dist/` |
| `npm run preview` | Serve the built `dist/` folder |
| `npm run typecheck` | Type-check only |
| `npm run icons` | Re-render the salmon PNG icons from `assets/salmon.svg` |

> The news briefing needs the local helper that `npm run dev` (or `npm run preview`) starts. A static copy of `dist/` on another web host will show everything except fresh news.

## Your data

- Everything is saved in your browser's IndexedDB (via [Dexie](https://dexie.org)), under the database name `daily-hub`. (That's the app's original name; it stays as-is so your saved data keeps loading.)
- Data is per browser and per device. Clearing site data in your browser deletes it.
- **Back up regularly:** go to **Settings → Export JSON** to download `carpe-diem-backup-YYYY-MM-DD.json`. It includes Stories of the Day (each day's pick and its ranked stories), task categories, workouts (groups, exercises, targets, every rep entry and logged session), concept days, known and saved concepts, notes, saved research, AI deep dives, and fun fact days with skipped and saved facts (cached search results are left out; they refill on their own). Use **Import JSON** to restore it. Importing *replaces* all current data. Backups from older versions (including `daily-hub-backup-…` files) still import: missing sections are left empty and old-style books are upgraded automatically.

## Colors and logo

- **Colors:** every color lives in one place, the two blocks at the top of `src/styles.css`: `:root` (light, warm yellow) and `[data-theme='dark']` (deep purple). Change a value there and the whole app follows. Each variable has a comment saying what it colors; text colors were chosen to pass WCAG AA contrast.
- **Corners and fonts:** every box has square corners, set by `--radius: 0` in the same block. Titles and headings use Montserrat (`--font-heading`, loaded from Google Fonts in `index.html`); everything else uses `--font-body`.
- **Logo:** the salmon is drawn in `assets/salmon.svg`. After editing it, run `npm run icons` to regenerate `public/salmon-128.png` (top nav), `public/favicon-32.png` (browser tab) and `public/apple-touch-icon.png` (phone home screen).

## How things work

- **Word of the day** is picked by date: the same date always shows the same word, and nothing repeats until the whole bank has been shown, then a new shuffled cycle begins.
- **Concept of the day** is picked at random the first time a date is opened, then saved, so it never changes for that date. It picks from concepts you haven't seen and haven't marked known, and avoids showing the same field two days running (and never three). The bank has 190 concepts, mostly philosophy, economics and psychology, plus decision theory, political theory and sociology.
  - **I know this, show another** marks the concept known and immediately shows a fresh one for today. Known concepts never come back unless you undo it under **Learn → Known concepts**.
  - **Save for later** adds it to **Learn → Saved**.
  - **Explore →** opens the concept's research page (see [Exploring a concept](#exploring-a-concept)).
- **Fun fact of the day** sits under the word of the day. Like the concept, it's picked the first time a date is opened and saved, so a date always shows the same fact. It never picks the same topic as the day before. The bank has over 200 facts in ten topics (history, science, nature, language, economics, art, geography, food, technology and the human body), each with a source link.
  - **I knew this, show another** shows a different fact for today; the skipped one never comes back.
  - **Save** adds it to **Learn → Fun facts**, which also lists every past fact by date.
- **Archive** (Learn page) lists every word since the first day you opened the app, and every concept day that was saved. Days from before the concept upgrade show the concept from the original collection that appeared that day. Days you didn't open the app have no concept.
- **Spaced repetition:** "Review again" schedules a word for tomorrow. In the Review tab, each "Got it" pushes it out further: **1 → 3 → 7 → 14 days**, after which it's marked known. "Review again" during a review starts it over at 1 day. "Got it" on a word card marks it known right away.
- **Quiz:** 5 multiple-choice questions from words you've already seen (fewer in your first days).
- **Tasks** are grouped into categories, shown as tabs on the Tasks page (Daily, Classes, Creative and Career to start). Each tab shows its open tasks and their count, and the app remembers which tab you used last.
  - **+** adds a category, with an optional color. **Edit** renames, recolors, reorders (↑ ↓) or deletes them. Deleting asks whether to move its tasks to another category or delete them. You can't delete the last category.
  - New tasks go into the open tab; the category menu next to the box changes that.
  - Checking a task fades it out after about a second, with a **Task completed · Undo** message for 5 seconds. Completed tasks stay saved: **Show completed** at the bottom of each tab lists them, to restore or delete for good.
  - The Today page lists today's open tasks from every category, each tagged with its category.
  - Unfinished tasks from earlier days move to today automatically and get a "carried over" tag. Recurring tasks (every day, or chosen weekdays) belong to a category and are created each day they're due. A missed recurring task stays on its original day instead of piling up. The streak on the Today page counts consecutive days on which you completed at least one task.
  - **Upgrading:** the first time this version opens, every existing task and recurring task is filed into a category. A task whose old free-text category clearly fits one (e.g. "school" → Classes, "work" → Career, "writing" → Creative) goes there; everything else goes into Daily. The old label is kept and still shows as a small tag. No task is changed otherwise.
- **Workouts** has its own tab after Tasks, with one tab per workout group: **Everyday**, **Pull**, **Push** and **Legs** to start. **+** adds a group (a daily rep counter like Everyday, or an exercise log like Pull). **Edit** renames, reorders (↑ ↓) or deletes groups; deleting asks whether to move its exercises to another group of the same kind or delete them with their history. You can't delete the last group. The app remembers the last tab you used.
  - **Everyday (daily rep counter):** each movement shows today's reps in large type, its target, a progress bar and "Last session: X reps (date)". Log with the big **+1 / +5 / +10** buttons, or type any number (e.g. a set of 25) and tap **Add**. A negative number subtracts. **Undo last** removes the latest entry, and **Today's entries** lists them with times to edit or delete. The count starts again at 0 after midnight (local time); every day's entries stay saved, and **History** shows each day's total against that day's target, with a chart. Reaching the target turns the card green and offers **Set next target**, pre-filled with about +10% (rounded to 5), which you can change. **Edit target** is always there.
  - **Pull / Push / Legs (exercise logs):** each exercise is logged as *sets × reps* (with optional weight), *total reps in a session*, or *timed holds* (type `45` or `1:15`). It can be "each arm" / "each leg", and a weight can be **added** (+45 lbs on bodyweight) or a **load** (195 lbs). A free-text note holds anything else. Each card shows the target, the last session and its date, and **Log session**, which opens a form pre-filled with the target: if you hit it exactly, just tap **Save**. Afterwards **Set next target** suggests +5 lbs (+2.5 kg) for weighted sets, +1 rep for bodyweight sets and session totals, or +5 seconds for holds, and you can change it. Sessions that hit or beat the target are marked green ✓. **History** lists each session (and lets you delete one) with a line chart of the best set weight, total reps or longest hold.
  - Add, edit, reorder (**Reorder**, then ↑ ↓), move to another group, or delete exercises and movements. Deleting an exercise also deletes what was logged for it, and the dialog says how many entries that is.
  - **Units:** lbs by default; switch to kg in **Settings → Workouts**. Weights are always stored in pounds and converted for display, so switching back and forth changes nothing.
  - The Today page has a small **Today's workout** card with progress on the Everyday movements.
  - The default program (your current targets) is set up the first time this version opens, and after importing a backup from before Workouts existed.
- **Books:** "Update" on a book's progress bar logs the pages read since the last update. Those logs drive pages-read-this-year and the reading streak. Reaching the last page moves the book to the Read shelf. See [Books](#books-shelves-reflections-and-recommendations) below.

## Daily news briefing

**Where:** the **Briefing** page (full briefing), a **Morning Briefing** card on Today (top story per topic), and **News Settings** (topics, feeds, filters), which you reach from the Briefing, News or Settings page.

**When it updates:** the first time you open the app each day, it fetches every enabled topic's feeds and builds *Today's Briefing*. **Refresh** fetches again at any time.

**What goes in:**
- Only stories published in the last **48 hours**.
- Duplicates are removed: the same link, or near-identical headlines across feeds and topics.
- Up to **5 stories per topic**, with at most 2 from any one source when there's enough choice.

Each story shows its headline, source, time published, a short summary and a **Read ↗** link that opens in a new tab.

**Curation buttons** (they shape future briefings):

| Button | Effect |
| --- | --- |
| **Save** | Adds the story to your News tracker (to read, tagged with the topic). Counts as a mild "more like this". |
| **More like this** | Stories sharing key words with this headline, and stories from this source, rank higher. |
| **Less from *source*** | Stories from that source rank much lower. Press again to undo. |
| **Hide** | Removes the story (and keeps it out of future briefings). Undo appears at the bottom of the topic. |

Ranking is freshness first (newer is better), adjusted by those signals. Signals are saved in the browser with the rest of your data and included in Export/Import.

**Offline:** fetched stories and each day's briefing are cached in IndexedDB for 30 days. Pick a past date from the dropdown on the Briefing page to reread it without a connection. If a refresh fails, the last briefing stays on screen.

### How the fetching works

Browsers can't read most RSS feeds directly (CORS), so `server/feedPlugin.ts` adds a small endpoint to the Vite dev server: `POST /api/feeds` with `{ "urls": [...] }`. It fetches each feed in Node and parses it with [rss-parser](https://github.com/rbren/rss-parser). It allows 12 seconds per feed, fetches 6 at a time, and caches results for 5 minutes. It returns clean titles, links, dates and short summaries. A failed feed doesn't stop the others; failures show as "N feeds failed" on the Briefing page.

### Default topics and feeds

All of these were checked and returned recent stories in December 2026:

| Topic | Feeds |
| --- | --- |
| AI | The Verge AI, MIT Technology Review AI, TechCrunch AI, Ars Technica AI |
| Sustainable Energy | Canary Media, CleanTechnica, Electrek, Inside Climate News |
| Startups | TechCrunch Startups, Hacker News (front page, via hnrss.org), Crunchbase News |
| Fashion | Business of Fashion, Vogue, Fashionista, WWD |
| Stocks | CNBC Markets (Investing), MarketWatch Top Stories, Seeking Alpha Market Currents |

(Vogue Business and Yahoo Finance were swapped for Vogue and Seeking Alpha because their feeds no longer work.) Deleted a default topic by accident? **News Settings → Restore missing default topics**.

### Add a topic and a feed

1. Open **News Settings**: the link is at the top of the Briefing page.
2. Type a name in **New topic** (e.g. *Space*) and press **Add topic**. Its panel opens.
3. Paste an RSS or Atom URL into **Feed URL** (e.g. `https://www.space.com/feeds/all`) and press **Add feed**. The app fetches it first. If it works, the feed is added under its own name (or the name you typed) with a story count. If not, you'll see why (e.g. "HTTP 404").
4. Optional **keyword filters**:
   - **Include** keeps only stories that mention one of the words.
   - **Exclude** drops stories that mention any of them.
   - Words of 4+ letters also match longer forms ("launch" catches "launches"). Short words like "AI" or "EV" must match exactly.
5. Use **↑ / ↓** to set where the topic appears, and the switch to turn a topic on or off.
6. Go back to the Briefing and press **Refresh**.

**Finding a feed URL:** many sites link one as "RSS". Otherwise try adding `/feed`, `/rss` or `/feed.xml` to the site or section address. For WordPress sites, `/category/<name>/feed/` usually works. **Test feeds** in a topic's panel re-checks all its feeds at once.

## Story of the Day

One news story a day, chosen for **global significance** rather than your topics. It sits in a coral banner (gold in the dark theme) at the top of the **Briefing** and **News** pages.

**What the banner shows:** the headline (links to the best source), a summary, "Why it matters" and "Reactions so far" (with an API key, see below), a coverage badge such as "Covered by 16 outlets in 10 countries" (hover it to see how it was counted), when the story broke, and a **Read** link. **Coverage** opens 5–10 articles on the story from different outlets and regions, each in a new tab, so you can compare perspectives.

**Buttons:**
- **Save** adds it to your News tracker (to read, tagged `story of the day`).
- **Not significant to me, show next** swaps in the next-ranked story. **Back to the top story** undoes that.
- **Refresh** ranks the stories again with the latest news.

**When it's picked:** once a day, alongside the morning briefing, without holding the briefing up. The pick is saved per date, so on the Briefing page you can pick a past date and see that day's story. Every 2 hours or so while the app is open, it checks quietly whether another story has clearly overtaken the pick: **50% more coverage** and a higher score. If one has, a small **Developing:** line appears under the banner; the pick itself doesn't change. **Past Stories of the Day** are listed at the bottom of the News page.

### How the ranking works

`server/storyPlugin.ts` adds a local endpoint, `POST /api/story`. On each run it:

1. **Fetches 21 global headline feeds** as well as your topic feeds: Reuters, AP, BBC World, Al Jazeera, The Guardian, NPR, DW, France 24, NHK World, South China Morning Post, The Hindu, ABC Australia, The New York Times, CBC, Le Monde, The Straits Times, The Japan Times, Times of India, Africanews, MercoPress and Euronews. Each feed was tested. Reuters, AP and NHK World have no working public RSS any more, so they come through Google News searches of their own sites. These feeds are only used for ranking; the stories don't appear in your briefing.
2. **Groups articles from the last 36 hours** that are about the same event. It compares headlines by their distinctive words, weighting rare words and names of people, companies and places most. An article joins a group only if it matches a good share of that group, so loosely related stories don't chain together. 40 articles on one event count as one story.
3. **Scores each story out of 100**, from these factors:

   | Factor | Weight | Measures |
   |---|---|---|
   | Outlets | 36% | distinct outlets covering it (the most important) |
   | Spread | 20% | regions, plus GDELT's countries and languages |
   | Top headlines | 14% | outlets that have it among their top 10 headlines |
   | Velocity | 12% | how much of the coverage is from the last 6 hours, plus GDELT's last 12 h vs the 12 h before |
   | Reactions | 10% | coverage mentioning responses from governments, markets, companies or public figures |
   | Your topics | 5% | a small bonus if it matches AI, Sustainable Energy, Startups, Fashion, Stocks (or a topic you added) |

4. **Checks worldwide coverage with GDELT** for the 6 best stories. [GDELT DOC 2.0](https://blog.gdeltproject.org/gdelt-doc-2-0-api-debuts/) is free and needs no key. It returns how many articles, sites, countries and languages ran the story, and how fast it's growing. GDELT allows one request every 5 seconds and sometimes refuses even that. When it does, the app stops asking for 10 minutes and ranks from the feeds alone.
5. **Optional Claude check** (only if `ANTHROPIC_API_KEY` is set; see [Setting up the API key](#setting-up-the-api-key)). It sends the top 5 stories' headlines and outlet names (nothing else) to Claude. Claude:
   - confirms the grouping and drops headlines that don't belong;
   - picks the most globally significant story;
   - writes a neutral 2–3 sentence summary, "Why it matters" and "Reactions so far".

   It is told to use only what the headlines say, not to add facts, and not to take sides on political stories. A run is one paid API call: once each morning and once each time you press Refresh. The developing checks never use Claude. Without a key, the score alone decides, and the summary is the lead article's own feed summary.

Results are cached for 20 minutes. A feed, GDELT or Claude failing never breaks the banner: it uses whatever worked, and if nothing worked it says so and offers **Try again**.

**Checking the ranking:** every run prints the top 5 and their factor scores (0–100 each) to the terminal running `npm run dev`. Picks and refreshes also print them to the browser console. For example:

```
[story] 6:45:24 PM · 38/38 feeds · GDELT on · Claude off (No ANTHROPIC_API_KEY in .env: ranked by score alone.)
  1.  82.2  US lawmakers pass bill tightening AI chip exports to China
      15 outlets, 7 regions, 16 articles, GDELT 62 sites/10 countries/3 langs | outlets 93 spread 63 top 100 velocity 88 reactions 67 topic 100
  2.  66.3  Security Council picks top official Catherine Pollard as interim UN chief
      7 outlets, 5 regions, 10 articles | outlets 58 spread 83 top 80 velocity 90 reactions 67 topic 0
  ...
```

**Tuning:** all the weights and thresholds are in one file, `server/storyConfig.ts`. The global feed list is there too. The weights are `WEIGHTS`; `SCALE` sets how many outlets, regions and so on count as full marks; `CLUSTER` controls the grouping (raise `similarity` if unrelated stories get merged, lower it if one event splits in two); and there are the GDELT settings, the 50% "developing" rule and the cache time. Save the file and the dev server picks it up; press **Refresh** on the banner to re-rank.

## Books: shelves, reflections and recommendations

The Books page has three tabs: **Library**, **Insights** and **Recommended for me**.

### Library

- **Shelves:** Currently Reading, Want to Read, Read, plus Abandoned and All.
- **Categories:** press **Categories** to create, rename or delete your own (Business, Philosophy, Fiction…). A book can be in any number of them. Deleting a category never deletes books.
- **Filter and sort** by category, author, minimum rating and search (title, author, theme, subject). Sort by date finished, rating, author, title, date added or recent activity. Clicking a category chip on a card filters by it.
- **Adding a book:** type a title in the Open Library box and press Enter, then pick a result. The cover, author, page count and subjects fill in, and you can edit any of them before saving. Open Library is free and needs no key; if it's unreachable, just type the details.

### Reflection (each book's page)

Click a book's title to open its page. Everything there saves automatically.

- **Rating**, **Would I reread it?** (Yes / Maybe / No) and **Who would I recommend it to?**
- **Themes:** free-form tags such as `habits`, `leadership` or `climate`. Press Enter or type a comma to add one.
- **Prompts (all optional):** key ideas (one per line), what I disagreed with, how it changed my thinking, how I'll apply it.
- **Favorite quotes**, each with an optional page number.
- **Journal:** dated entries you can add over time, and edit or delete later.

### Insights

Collects every key idea and quote from every book in one list. Search it, show only ideas or only quotes, and filter by theme or category.

### Recommended for me (uses Claude)

Press **Refresh recommendations**. The local server sends your library to Claude (model `claude-opus-5-5`) through the Anthropic API. That includes titles, shelves, ratings, categories, themes, reflections, recent journal entries and your Want to Read list. You get back:

- a **reading profile**: recurring themes, what you rate highly, and blind spots;
- **about 10 suggestions**, grouped as *More of what you loved*, *Fills a gap* and one *Stretch pick*. Each comes with a category and a "why" that refers to your own books and reflections.

Each suggestion has three buttons:

- **Want to Read** adds the book, with its cover and page count from Open Library.
- **Already read** puts it on your Read shelf and opens it so you can rate it.
- **Not interested** remembers your choice.

Books you've dismissed, already read, or already have in your library are never suggested again. *Show handled suggestions* lets you undo a choice.

Results are saved and stay until you press Refresh again: nothing is regenerated automatically, and each refresh is one paid API call (usually a few cents). It takes about 30–90 seconds.

#### Setting up the API key

You need an API key from an Anthropic Console account, which is separate from a claude.ai subscription. The account needs API credits.

1. Go to <https://console.anthropic.com/settings/keys> and sign in or create an account. Click **Create key** and copy the key; it starts with `sk-ant-`. Add credits under **Settings → Billing** if you haven't already.
2. In the `daily-hub` folder (the one containing `package.json`), copy `.env.example` to a new file named `.env`:

   ```bash
   cp .env.example .env
   ```

   Open `.env` and paste your key after the `=`:

   ```
   ANTHROPIC_API_KEY=sk-ant-your-key-here
   ```

3. Press **Refresh recommendations**. You don't need to restart, because the server re-reads `.env` on each refresh.

How the key is kept safe:

- `.env` is listed in `.gitignore`, so it won't end up in a git commit.
- Only the local Vite server reads `.env`. The browser never receives the key, and the dev server refuses to serve the `.env` file itself.
- Refreshing only works from this computer (localhost). Another device on your Wi-Fi can view your saved recommendations but can't spend your API credits.

If something is wrong, the page says what: no key found, key rejected, out of credits, rate limited, or no internet. To stop using the feature, delete `.env` or the key in the Console.

## Exploring a concept

Every concept card (on Today and in the archive) has an **Explore →** button. It opens a page with:

| Section | Source | Notes |
| --- | --- | --- |
| Research papers | [OpenAlex](https://openalex.org) (Semantic Scholar as a fallback) | **Foundational** = most cited papers older than five years; **Recent** = most cited from the last five years. Open-access papers get a **Free PDF** label. |
| Encyclopedia and explainers | Wikipedia, Stanford Encyclopedia of Philosophy, Internet Encyclopedia of Philosophy | The Wikipedia summary is shown inline. SEP/IEP entries appear only when one matches the concept; otherwise there's a search link. |
| Books | Open Library | The concept's own further-reading books first, then books about the idea. **Add to Want to Read** puts one on your shelf with its cover. |
| Videos and podcasts | YouTube, Apple Podcasts, Listen Notes | Search links (these would need paid API keys to embed), plus podcast episodes from Apple's free search. |
| In the news | Google News | Recent articles that use the exact phrase. |
| Go deeper with AI | Claude (optional) | Runs only when you click. A deeper explanation, the main schools of thought, connections to books you've read and reflected on, and three questions. Uses the same `ANTHROPIC_API_KEY` as [book recommendations](#setting-up-the-api-key); each run is one paid API call. |

- **My notes:** a notes box per concept that saves as you type. Notes show in the archive and are included in Export/Import.
- **Save** next to any paper, book, video, podcast, article or encyclopedia entry adds it to **Learn → Saved → Saved research**, grouped by concept.
- **Caching:** results are stored on this device for 7 days, so a page you've opened loads instantly and works offline. **Refresh** fetches fresh results. The AI result is kept until you press **Regenerate**.
- **Privacy:** all outside requests go through the local server started by `npm run dev`; the browser only talks to it. None of these sources needs an account or a key.
- **If a source fails,** only that section shows a message (with **Try again**); the rest of the page works.
- **Optional:** OpenAlex gives keyless users a small free daily allowance, which is plenty for personal use. If you ever see "rate limited" on papers, you can get a free key at <https://openalex.org> and add `OPENALEX_API_KEY=…` to `.env`.

### Upgrading from the old Books page

Your existing books are upgraded automatically the first time you open the new version, and nothing is removed:

| Before | After |
| --- | --- |
| Status: want / reading / finished / abandoned | The Want to Read / Currently Reading / Read / Abandoned shelves (the same values underneath) |
| Genre | A category with that name, and the book is assigned to it. The original genre field is also kept. |
| Quotes (plain text) | Quotes with an optional page number |
| Notes, rating, dates, pages, reading log | Unchanged |

## Adding your own words, concepts and facts

The banks are plain JSON files:

- `src/data/words.json`
- `src/data/concepts.json`
- `src/data/facts.json`

Add entries to the array. Each `id` must be unique and should never change, because your review progress is stored by id.

**Word:**

```json
{
  "id": "petrichor",
  "word": "petrichor",
  "pronunciation": "PET-rih-kor",
  "partOfSpeech": "noun",
  "definition": "The pleasant, earthy smell after rain falls on dry ground.",
  "example": "We opened the windows to let in the petrichor."
}
```

**Concept:**

```json
{
  "id": "chestertons-fence",
  "title": "Chesterton's Fence",
  "field": "Philosophy",
  "originator": "G. K. Chesterton, 1929",
  "explanation": "Four to six sentences explaining the idea...",
  "example": "A concrete, everyday example.",
  "counterpoint": "The strongest objection or limitation.",
  "whyItMatters": "One line on why it's useful to know.",
  "relatedConcepts": ["lindy-effect", "perverse-incentives"],
  "furtherReading": [
    { "title": "The Thing", "author": "G. K. Chesterton", "year": 1929 },
    { "title": "Wikipedia: G. K. Chesterton — Chesterton's fence", "url": "https://en.wikipedia.org/wiki/G._K._Chesterton#Chesterton's_Fence" }
  ]
}
```

- Required: `id`, `title`, `field`, `explanation`, `whyItMatters`. Everything else is optional, but fill it in when you can.
- `field` can be anything. The existing ones are Philosophy, Economics, Psychology, Decision Theory, Political Theory and Sociology.
- `relatedConcepts` holds 2–3 `id`s of other concepts in the file; they show as links on the card.
- `furtherReading` holds 1–2 books or articles (`title`, optional `author` and `year`) plus at least one link (`url`) to a reputable reference such as the [Stanford Encyclopedia of Philosophy](https://plato.stanford.edu) or Wikipedia. Books with an author are also looked up on the Explore page.
- `src/data/concepts-legacy.json` is the original collection, kept only so the archive can show what appeared on days before the upgrade. Don't edit it.

**Fun fact:**

```json
{
  "id": "history-023",
  "fact": "One to three sentences stating the fact.",
  "category": "History",
  "why": "Optional: one line on why it's interesting.",
  "source": { "title": "Great Stink — Wikipedia", "url": "https://en.wikipedia.org/wiki/Great_Stink" }
}
```

- Required: `id`, `fact`, `category`, `source` (with `title` and `url`). `why` is optional.
- `category` is one of History, Science, Nature, Language, Economics, Art, Geography, Food, Technology or Human body. A new name works too: it simply joins the rotation.
- Only add facts you can back with a reputable source (an encyclopedia, museum, university, journal or major publication). The `url` should be the page that actually states the fact.

Save the file and the running dev server reloads automatically. If JSON is new to you, watch for commas between entries and straight double quotes `"` (not curly quotes). If the page goes blank, the terminal running `npm run dev` will show the line with the error.

> **Note:** words rotate by date, so adding words reshuffles which word lands on which date (review progress is unaffected because it's keyed by `id`). New concepts and facts simply join the pool for future days; past concept and fact days are saved and don't change.

## Project layout

```
.env.example         copy to .env and add ANTHROPIC_API_KEY (for recommendations, Go deeper, Story of the Day)
assets/salmon.svg    logo source drawing
scripts/make-icons.mjs  renders the logo PNGs into public/ (npm run icons)
public/              salmon-128.png, favicon-32.png, apple-touch-icon.png
server/
  feedPlugin.ts      local /api/feeds endpoint (fetch + rss-parser), mounted in Vite
  recsPlugin.ts      local /api/recommendations endpoint (Claude via @anthropic-ai/sdk)
  explorePlugin.ts   local /api/explore endpoints: papers, encyclopedias, books, podcasts, Go deeper
  storyPlugin.ts     local /api/story endpoint: global feeds, grouping, scoring, GDELT, Claude check
  storyConfig.ts     Story of the Day weights, thresholds and global feed list (edit to tune)
src/
  App.tsx            nav + routes
  db.ts              Dexie schema and data types (v3 adds categories, journal, recFeedback;
                     v4 adds conceptDays, conceptStatus, savedResearch, exploreCache, conceptAI;
                     v5 adds factDays, factStatus; v6 adds taskCategories and a categoryId on tasks;
                     v7 adds workoutGroups, exercises, repEntries, workoutSessions; v8 adds storyDays)
  styles.css         all styles; color variables for both themes at the top
  data/              words.json, concepts.json, facts.json, concepts-legacy.json (original concepts, for old archive days)
  lib/
    daily.ts         deterministic word picker; concept bank lookups
    concepts.ts      concept of the day: saved assignments, field rotation, known/saved, notes
    explore.ts       Explore page fetching, 7-day cache, saved research, Want to Read, Go deeper
    srs.ts           spaced repetition (1/3/7/14 days)
    tasks.ts         rollover + recurring task generation
    taskCategories.ts  category hubs: defaults, upgrade of existing tasks, add/rename/reorder/delete
    facts.ts         fun fact of the day: saved assignments, topic rotation, skip/save
    workouts.ts      workout groups and exercises: default program, units, targets, suggestions
    books.ts         shelves, categories, page updates and reading stats
    migrate.ts       upgrades old-style books (also used when importing old backups)
    openLibrary.ts   Open Library search for covers, authors, pages and subjects
    recs.ts          builds the library summary, caches recommendations, handles the buttons
    backup.ts        JSON export/import
    briefing.ts      default topics, fetching, de-duplication, ranking, curation
    storyOfDay.ts    Story of the Day: daily pick per date, refresh, show next, developing check, save
    useBriefing.ts   React hooks for the briefing and curation state
    dates.ts         local-date helpers and streaks
    hooks.ts         today's date, settings hooks
  components/        Story of the Day banner and archive, cards, book form, tag input, task item, progress bar, modal, icons
  pages/             Today, Briefing, Tasks, Workouts, News, NewsSettings, Books, BookDetail,
                     Insights, Recommendations, Learn, Explore, Settings
```
