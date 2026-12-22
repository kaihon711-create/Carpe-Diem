/**
 * Story of the Day: every number you might want to tune lives here.
 * The server re-reads nothing at runtime; save this file and the dev server reloads it.
 */

// ---------- Scoring weights ----------
// Each factor is scaled to 0–1, multiplied by its weight, and summed. The total is shown as 0–100.
// Weights don't have to add up to 1, but keeping them near 1 makes scores easy to read.
export const WEIGHTS = {
  /** Distinct outlets covering the story (our feeds, plus GDELT's count of news sites). Most important. */
  outlets: 0.36,
  /** Spread across world regions (our feeds) and countries/languages (GDELT). */
  spread: 0.2,
  /** In several outlets' top headlines (first items of their front-page / world feeds). */
  topHeadlines: 0.14,
  /** How fast coverage is coming in: recent share of articles, and GDELT's last 12h vs the 12h before. */
  velocity: 0.12,
  /** Coverage mentions responses from governments, markets, companies or public figures. */
  reactions: 0.1,
  /** Small bonus when the story matches one of your news topics. Global significance comes first. */
  topicBonus: 0.05,
};

// ---------- Scaling ----------
export const SCALE = {
  /** Outlets (from our own feeds) at which the outlets factor reaches 1. */
  outletsFull: 12,
  /** GDELT distinct news sites at which its part of the outlets factor reaches 1. */
  gdeltSitesFull: 150,
  /** World regions (out of the regions our feeds cover) at which the region part of spread reaches 1. */
  regionsFull: 6,
  /** GDELT countries and languages at which they count as fully spread. */
  gdeltCountriesFull: 40,
  gdeltLanguagesFull: 12,
  /** An article counts as a "top headline" if it is in this many first items of a front-page feed. */
  topHeadlineRank: 10,
  /** Top-headline appearances at which the factor reaches 1. */
  topHeadlinesFull: 5,
  /** Distinct kinds of reaction (government, markets, companies, public figures) for a full score. */
  reactionKindsFull: 3,
  /** "Recent" for the velocity factor. */
  recentHours: 6,
};

// ---------- Clustering ----------
export const CLUSTER = {
  /** Articles older than this are ignored. */
  windowHours: 36,
  /** Two headlines are about the same event when their weighted word overlap is at least this (0–1). */
  similarity: 0.42,
  /** …and they share at least this many meaningful words, one of them a name (person, place, company). */
  minShared: 2,
  /** When the only shared words are two names, the match must be at least this strong. */
  namesOnlySimilarity: 0.6,
  /** A headline joins a story only if it matches at least this share of the story's articles. */
  joinShare: 0.34,
  /** Two stories merge when at least this share of their article pairs match. */
  mergeShare: 0.15,
  /** …or when the words shared by this share of each story's headlines mostly overlap. */
  coreShare: 0.4,
  /** A story needs at least this many distinct outlets to be considered. */
  minOutlets: 2,
};

// ---------- GDELT (free, no key) ----------
export const GDELT = {
  enabled: true,
  /** How many of the best feed-scored stories get a GDELT coverage check (GDELT allows 1 request per 5 s). */
  checkTop: 6,
  spacingMs: 6_500,
  timeoutMs: 25_000,
};

/** "Developing" line: another story's coverage must exceed the pick's by this factor (1.5 = 50% more). */
export const DEVELOPING_FACTOR = 1.5;

/** How long a full ranking is cached on the server before feeds are fetched again (unless refreshed). */
export const CACHE_MINUTES = 20;

// ---------- Global headline feeds ----------
// Used only for finding and ranking stories (their articles show up only as part of a chosen story).
// All checked working in Dec 2026. Reuters and AP no longer offer public RSS, so their stories come
// through Google News searches of their sites, as does NHK World (its own English feed is gone).
// `front` marks feeds whose order reflects the outlet's own editorial ranking (used for "top headlines").

export interface GlobalFeed {
  name: string;
  url: string;
  region: string;
  country: string;
  front: boolean;
  /** Some sites block browser-like user agents but allow plain RSS readers. */
  plainAgent?: boolean;
}

const gnews = (site: string, days = 1) =>
  `https://news.google.com/rss/search?q=site:${site}+when:${days}d&hl=en-US&gl=US&ceid=US:en`;

export const GLOBAL_FEEDS: GlobalFeed[] = [
  { name: 'Reuters', url: gnews('reuters.com'), region: 'Europe', country: 'United Kingdom', front: false },
  { name: 'AP', url: gnews('apnews.com'), region: 'North America', country: 'United States', front: false },
  { name: 'BBC', url: 'https://feeds.bbci.co.uk/news/world/rss.xml', region: 'Europe', country: 'United Kingdom', front: true },
  { name: 'Al Jazeera', url: 'https://www.aljazeera.com/xml/rss/all.xml', region: 'Middle East', country: 'Qatar', front: true },
  { name: 'The Guardian', url: 'https://www.theguardian.com/world/rss', region: 'Europe', country: 'United Kingdom', front: true, plainAgent: true },
  { name: 'NPR', url: 'https://feeds.npr.org/1004/rss.xml', region: 'North America', country: 'United States', front: true },
  { name: 'DW', url: 'https://rss.dw.com/rdf/rss-en-all', region: 'Europe', country: 'Germany', front: true },
  { name: 'France 24', url: 'https://www.france24.com/en/rss', region: 'Europe', country: 'France', front: true },
  { name: 'NHK World', url: gnews('www3.nhk.or.jp/nhkworld', 2), region: 'East Asia', country: 'Japan', front: false },
  { name: 'South China Morning Post', url: 'https://www.scmp.com/rss/91/feed', region: 'East Asia', country: 'Hong Kong', front: true },
  { name: 'The Hindu', url: 'https://www.thehindu.com/news/international/feeder/default.rss', region: 'South Asia', country: 'India', front: true },
  { name: 'ABC Australia', url: 'https://www.abc.net.au/news/feed/51120/rss.xml', region: 'Oceania', country: 'Australia', front: true },
  { name: 'The New York Times', url: 'https://rss.nytimes.com/services/xml/rss/nyt/World.xml', region: 'North America', country: 'United States', front: true },
  { name: 'CBC', url: 'https://www.cbc.ca/webfeed/rss/rss-world', region: 'North America', country: 'Canada', front: true },
  { name: 'Le Monde', url: 'https://www.lemonde.fr/en/international/rss_full.xml', region: 'Europe', country: 'France', front: true },
  { name: 'The Straits Times', url: 'https://www.straitstimes.com/news/world/rss.xml', region: 'Southeast Asia', country: 'Singapore', front: true },
  { name: 'The Japan Times', url: 'https://www.japantimes.co.jp/feed/', region: 'East Asia', country: 'Japan', front: true },
  { name: 'Times of India', url: 'https://timesofindia.indiatimes.com/rssfeeds/296589292.cms', region: 'South Asia', country: 'India', front: true },
  { name: 'Africanews', url: 'https://www.africanews.com/feed/rss', region: 'Africa', country: 'Republic of the Congo', front: true },
  { name: 'MercoPress', url: 'https://en.mercopress.com/rss/', region: 'Latin America', country: 'Uruguay', front: true },
  { name: 'Euronews', url: 'https://www.euronews.com/rss', region: 'Europe', country: 'France', front: true },
];

// ---------- Reactions ----------
// Words in headlines and feed summaries that show who has responded. One point per kind found.
export const REACTION_PATTERNS: Record<string, RegExp> = {
  government:
    /\b(government|minister|ministry|president|prime minister|parliament|congress|senate|white house|kremlin|beijing|downing street|elysee|eu|european union|un|united nations|nato|security council|embassy|sanctions?|condemn(s|ed)?|welcom(es|ed)|vow(s|ed)?|retaliat\w*)\b/i,
  markets: /\b(markets?|stocks?|shares|investors?|oil prices?|bonds?|yields?|dow|s&p|nasdaq|nikkei|ftse|currency|rupee|yen|dollar|euro|futures)\b/i,
  companies: /\b(company|companies|ceo|firm|firms|industry|nvidia|apple|microsoft|google|amazon|tesla|meta|openai|samsung|tsmc|boeing|chipmakers?)\b/i,
  figures: /\b(said|says|told|statement|spokes(man|woman|person)|leader|pope|secretary-general|activists?|critics?|react\w*|respond\w*|urg(es|ed))\b/i,
};

// ---------- Your topics ----------
// Words that tie a story to one of your news topics (for the small topic bonus). Topics you add
// yourself also match on their own name and their "include" keywords.
export const TOPIC_KEYWORDS: Record<string, string[]> = {
  AI: ['AI', 'artificial intelligence', 'OpenAI', 'Anthropic', 'chatbot', 'machine learning', 'Nvidia', 'AI chips'],
  'Sustainable Energy': ['solar', 'wind power', 'renewable', 'clean energy', 'battery', 'EV', 'electric vehicle', 'climate', 'emissions', 'nuclear power'],
  Startups: ['startup', 'start-up', 'venture capital', 'funding round', 'IPO', 'unicorn', 'founder'],
  Fashion: ['fashion', 'luxury', 'LVMH', 'Gucci', 'Chanel', 'runway', 'apparel'],
  Stocks: ['stocks', 'shares', 'Wall Street', 'S&P 500', 'Nasdaq', 'Dow', 'markets', 'investors', 'earnings'],
};
