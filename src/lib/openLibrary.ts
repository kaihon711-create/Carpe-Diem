/**
 * Open Library search (https://openlibrary.org/dev/docs/api/search).
 * Free, no key, and it allows browser requests (CORS), so it's called directly.
 */

export interface OLResult {
  key: string;
  title: string;
  author: string;
  pages?: number;
  year?: number;
  subjects: string[];
  coverUrl?: string;
}

const FIELDS = 'key,title,author_name,number_of_pages_median,first_publish_year,subject,cover_i';

// Subjects on Open Library are noisy; drop library-catalog junk.
const JUNK = /bestseller|reviewed|award|nyt|accessible|protected|lending|in library|open library|staff picks|long now|large type|translations|reading level|fiction, general|general$|^\d|[:=()/]|^[a-z]{2}\.|internet archive/i;

export function cleanSubjects(subjects: string[] = [], max = 8): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of subjects) {
    const s = raw.trim();
    const k = s.toLowerCase();
    if (!s || s.length > 40 || JUNK.test(s) || seen.has(k)) continue;
    seen.add(k);
    out.push(s);
    if (out.length >= max) break;
  }
  return out;
}

export function coverUrl(coverId?: number, size: 'S' | 'M' | 'L' = 'M') {
  return coverId ? `https://covers.openlibrary.org/b/id/${coverId}-${size}.jpg` : undefined;
}

export async function searchOpenLibrary(query: string, author = '', limit = 8, signal?: AbortSignal): Promise<OLResult[]> {
  const params = new URLSearchParams({ title: query, fields: FIELDS, limit: String(limit) });
  if (author) params.set('author', author);
  let res: Response;
  try {
    res = await fetch(`https://openlibrary.org/search.json?${params}`, { signal });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new Error('Couldn’t reach Open Library. Check your connection, or fill the details in by hand.');
  }
  if (!res.ok) throw new Error(`Open Library returned an error (HTTP ${res.status}). Try again in a moment.`);
  const json = (await res.json()) as {
    docs: {
      key: string;
      title: string;
      author_name?: string[];
      number_of_pages_median?: number;
      first_publish_year?: number;
      subject?: string[];
      cover_i?: number;
    }[];
  };
  return json.docs.map((d) => ({
    key: d.key,
    title: d.title,
    author: (d.author_name ?? []).slice(0, 2).join(', '),
    pages: d.number_of_pages_median,
    year: d.first_publish_year,
    subjects: cleanSubjects(d.subject),
    coverUrl: coverUrl(d.cover_i),
  }));
}
