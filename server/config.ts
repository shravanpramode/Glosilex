import { ToolError } from './errors.js';

// ── The one setting that picks the answering model ───────────────────────────
// Set ANSWER_MODEL in the server settings to change it. A name starting with
// "claude-" uses Claude; a name starting with "gemini-" uses Gemini.
export const DEFAULT_ANSWER_MODEL = 'gemini-3.5-flash-lite';

// Search must keep using the model the stored rules were indexed with.
export const EMBEDDING_MODEL = 'gemini-embedding-001';
export const EMBEDDING_SIZE = 768;

export const LIMITS = {
  bodyBytes: 2_000_000,
  questionChars: 4_000,
  productChars: 8_000,
  documentChars: 150_000,
  contractChars: 200_000,
  earlierAnalysisChars: 150_000,
  nameChars: 300,
  /** Longest answer the model may write, thinking included. Caps the cost of one call. */
  outputTokens: 32_000,
  /** Attempts per AI call when the service is busy: waits of about 2, 6 and 18 seconds. */
  attempts: 4,
  callMs: 120_000,
  /** Vercel stops a function at 300 s; we stop first so the visitor gets a message. */
  runMs: 285_000,
  /** Points per visitor per window. A question costs 1; a full document run costs 4. */
  visitorPoints: 40,
  /** Points for everyone together, per running copy of the server. */
  totalPoints: 400,
  windowMs: 10 * 60_000,
};

const read = (...names: string[]) => names.map(n => process.env[n]?.trim()).find(Boolean);

export const answerModel = () => read('ANSWER_MODEL') ?? DEFAULT_ANSWER_MODEL;

function need(what: string, ...names: string[]): string {
  const value = read(...names);
  if (!value) throw new ToolError('not_configured', `${what} is not set (${names.join(' or ')})`);
  return value;
}

export const geminiKey = () => need('Gemini key', 'GEMINI_API_KEY');
export const claudeKey = () => need('Claude key', 'ANTHROPIC_API_KEY');
// The database address and its public ("anon") key are not secret; the page uses them too.
// The page's own settings come first, so page and server can never use two databases.
export const databaseUrl = () => need('Database address', 'VITE_SUPABASE_URL', 'SUPABASE_URL');
export const databaseKey = () => need('Database public key', 'VITE_SUPABASE_ANON_KEY', 'SUPABASE_ANON_KEY');
