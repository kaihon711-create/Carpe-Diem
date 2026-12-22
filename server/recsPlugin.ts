import type { IncomingMessage, ServerResponse } from 'node:http';
import { loadEnv, type Plugin, type Connect, type ResolvedConfig } from 'vite';
import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod';

/**
 * Local backend for "Recommended for me", mounted inside the Vite dev/preview server.
 *
 *   GET  /api/recommendations/status  ->  { configured: boolean }
 *   POST /api/recommendations         { library: LibraryPayload }  ->  RecsResponse
 *
 * The Anthropic API key is read from ANTHROPIC_API_KEY in the project's .env file
 * (re-read on every request, so adding the key doesn't need a restart). It stays
 * in Node: it is never sent to the browser.
 */

export const MODEL = 'claude-opus-5-5';

// ---------- Shapes shared with the page (imported there with `import type`) ----------

export interface LibraryBook {
  title: string;
  author: string;
  shelf: 'read' | 'reading' | 'want' | 'abandoned';
  rating?: number;
  finished?: string;
  categories: string[];
  themes: string[];
  subjects: string[];
  wouldReread?: string;
  recommendTo?: string;
  keyIdeas?: string;
  disagreed?: string;
  changedThinking?: string;
  apply?: string;
  quotes?: string[];
  notes?: string;
  journal?: string[];
}

export interface LibraryPayload {
  books: LibraryBook[];
  categories: string[];
  notInterested: string[]; // "Title — Author"
  alreadyRead: string[];
}

const RecSchema = z.object({
  title: z.string(),
  author: z.string(),
  why: z.string().describe('2–3 sentences that name specific books, ratings, themes or reflections of this reader.'),
  category: z.string().describe("Best-fitting category; reuse one of the reader's own category names when one fits."),
  kind: z.enum(['loved', 'gap', 'stretch']),
});

const ResultSchema = z.object({
  profile: z.object({
    summary: z.string().describe('2–3 sentences describing this reader.'),
    recurringThemes: z.array(z.string()),
    ratesHighly: z.string().describe('What the books they rate highly have in common.'),
    blindSpots: z.array(z.string()),
  }),
  recommendations: z.array(RecSchema),
});

export type Recommendation = z.infer<typeof RecSchema>;
export type ReadingProfile = z.infer<typeof ResultSchema>['profile'];
export interface RecsResponse {
  profile: ReadingProfile;
  recommendations: Recommendation[];
  model: string;
}

// ---------- Prompt ----------

const SYSTEM = `You recommend books to one reader, based on their personal reading library: what they've read, how they rated it, their written reflections and themes, what they're reading now, and what's on their Want to Read list.

Return about 10 recommendations, in this mix:
- 5 of kind "loved": more of what they clearly loved (high ratings, "would reread", enthusiastic reflections).
- 4 of kind "gap": fill a real gap in their reading — a perspective, field, era, or form they haven't covered but that connects to their interests.
- exactly 1 of kind "stretch": a well-regarded book outside their usual topics that this particular reader could still enjoy, with the reason why.

Rules:
- Only recommend real, published books, with the author's usual name. Prefer books you are confident exist.
- Never recommend a book that appears anywhere in their library (any shelf) or in the "not interested" or "already read" lists — including other editions of those.
- "why" must be specific to this reader: name at least one of their books and refer to their rating, a theme, or something they wrote in a reflection or journal. Write to the reader as "you". Keep it to 2–3 sentences.
- For "category", reuse one of the reader's own category names when one fits; otherwise give a short new one (1–2 words).
- Their Want to Read list shows intent: use it to understand their taste, but don't recommend those books.

Also write a short reading profile: a 2–3 sentence summary, recurring themes, what the books they rate highly have in common, and blind spots (areas they rarely read that they might value). Be honest and concrete, not flattering. If the library is small, say less rather than guessing.`;

function buildUserMessage(lib: LibraryPayload) {
  return `Here is my reading library as JSON. Please analyze it and recommend books for me.\n\n${JSON.stringify(lib, null, 1)}`;
}

// ---------- HTTP ----------

let config: ResolvedConfig | null = null;

/** Read a variable from the project's .env (re-read each time) or the environment. */
export function envValue(name: string): string | undefined {
  const prefix = name.slice(0, name.indexOf('_') + 1);
  const env = config ? loadEnv(config.mode, config.envDir || config.root, prefix) : {};
  const v = (env[name] ?? process.env[name] ?? '').trim();
  return v || undefined;
}

export function apiKey(): string | undefined {
  const env = config ? loadEnv(config.mode, config.envDir || config.root, 'ANTHROPIC_') : {};
  const key = (env.ANTHROPIC_API_KEY ?? process.env.ANTHROPIC_API_KEY ?? '').trim();
  return key && !key.includes('your-key') ? key : undefined;
}

export function send(res: ServerResponse, status: number, body: unknown) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

export function readBody(req: IncomingMessage, max = 2 * 1024 * 1024): Promise<string> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > max) {
        reject(new Error('Request too large'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

/** Only this computer may spend your API credits (the dev server is also reachable on your LAN). */
export function isLocal(req: IncomingMessage) {
  const a = req.socket.remoteAddress ?? '';
  return a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1';
}

const NO_KEY =
  'No Anthropic API key found. Add ANTHROPIC_API_KEY=… to the .env file in the daily-hub folder (see the README), then press Refresh recommendations again.';

async function recommend(lib: LibraryPayload, key: string): Promise<RecsResponse> {
  const client = new Anthropic({ apiKey: key });
  const msg = await client.beta.messages.parse({
    model: MODEL,
    max_tokens: 16000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default', // if the model declines, the API retries on a suitable fallback model
    thinking: { type: 'adaptive' },
    output_config: { effort: 'high', format: betaZodOutputFormat(ResultSchema) },
    system: SYSTEM,
    messages: [{ role: 'user', content: buildUserMessage(lib) }],
  });
  if (msg.stop_reason === 'refusal') throw new Error('Claude declined to answer this request. Try again later.');
  if (msg.stop_reason === 'max_tokens') throw new Error('The answer was cut off. Please try again.');
  const out = msg.parsed_output;
  if (!out) throw new Error('Claude’s answer couldn’t be read. Please try again.');
  return { ...out, model: msg.model };
}

const handler: Connect.NextHandleFunction = async (req, res) => {
  const path = (req.url ?? '/').split('?')[0];
  if (req.method === 'GET' && path === '/status') {
    return send(res, 200, { configured: Boolean(apiKey()), local: isLocal(req), model: MODEL });
  }
  if (req.method !== 'POST' || (path !== '/' && path !== '')) return send(res, 404, { error: 'Not found' });
  if (!isLocal(req)) return send(res, 403, { error: 'Recommendations can only be refreshed from this computer (localhost).' });
  if (!(req.headers['content-type'] ?? '').includes('application/json')) return send(res, 415, { error: 'Expected JSON.' });

  const key = apiKey();
  if (!key) return send(res, 400, { error: NO_KEY, code: 'no-key' });

  let lib: LibraryPayload;
  try {
    lib = JSON.parse(await readBody(req)).library;
    if (!lib || !Array.isArray(lib.books)) throw new Error();
  } catch {
    return send(res, 400, { error: 'Bad request body.' });
  }

  try {
    send(res, 200, await recommend(lib, key));
  } catch (e) {
    sendAnthropicError(res, e);
  }
};

/** Turn an Anthropic SDK error into a friendly JSON response (shared with the Explore endpoint). */
export function sendAnthropicError(res: ServerResponse, e: unknown) {
  if (e instanceof Anthropic.AuthenticationError) {
    return send(res, 401, { error: 'Anthropic rejected the API key in .env. Check it was copied in full, or create a new key, then try again.', code: 'bad-key' });
  }
  if (e instanceof Anthropic.PermissionDeniedError) {
    return send(res, 403, { error: 'This API key isn’t allowed to use the model. Check your Anthropic Console workspace settings.' });
  }
  if (e instanceof Anthropic.RateLimitError) {
    return send(res, 429, { error: 'Rate limited by the Anthropic API. Wait a minute and try again.' });
  }
  if (e instanceof Anthropic.BadRequestError && /credit balance/i.test(e.message)) {
    return send(res, 402, { error: 'Your Anthropic account is out of API credits. Add credits under Billing in the Anthropic Console, then try again.' });
  }
  if (e instanceof Anthropic.APIConnectionError) {
    return send(res, 502, { error: 'Couldn’t reach the Anthropic API. Check your internet connection and try again.' });
  }
  if (e instanceof Anthropic.APIError) {
    return send(res, 502, { error: `The Anthropic API returned an error (${e.status ?? 'unknown'}): ${e.message}` });
  }
  send(res, 500, { error: (e as Error).message || 'Something went wrong.' });
}

export function recsPlugin(): Plugin {
  return {
    name: 'daily-hub-recommendations',
    configResolved(c) {
      config = c;
    },
    configureServer(server) {
      server.middlewares.use('/api/recommendations', handler);
    },
    configurePreviewServer(server) {
      server.middlewares.use('/api/recommendations', handler);
    },
  };
}
