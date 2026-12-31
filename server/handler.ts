import { LIMITS } from './config.js';
import { ToolError, fromProvider } from './errors.js';
import { spend } from './limits.js';
import { JURISDICTIONS } from './search.js';
import { runAsk } from './tools/ask.js';
import { runClassification } from './tools/classify.js';
import { runContractReview } from './tools/contracts.js';
import { runIcpReview } from './tools/icp.js';
import { runReport } from './tools/report.js';
import type { Run } from './run.js';
import type { ToolEvent } from '../shared/types.js';

type Body = Record<string, any>;

// ── Input checks. Nothing here is trusted because "the page sent it". ───────
const bad = (what: string) => new ToolError('bad_request', what);

function text(body: Body, name: string, max: number, required = false): string {
  const value = body[name] ?? '';
  if (typeof value !== 'string') throw bad(`${name} is not text`);
  if (required && !value.trim()) throw bad(`${name} is empty`);
  if (value.length > max) throw new ToolError('too_large', `${name} is over ${max} characters`);
  return value;
}

function list(value: unknown, name: string, allowed?: string[]): string[] {
  if (!Array.isArray(value) || !value.length || value.length > 30) throw bad(`${name} is not a list`);
  if (!value.every(v => typeof v === 'string' && v.length <= LIMITS.nameChars && (!allowed || allowed.includes(v)))) throw bad(`${name} has an unknown entry`);
  return value;
}

function partial(body: Body, lastStep: number): any {
  const p = body.partial;
  if (p == null) return undefined;
  if (typeof p !== 'object' || !(p.lastCompletedStep >= 1 && p.lastCompletedStep <= lastStep)) throw bad('partial');
  return p;
}

function previous(body: Body) {
  const p = body.previous;
  if (!p) return null;
  const ids = Array.isArray(p.chunkIds) ? p.chunkIds.filter((id: unknown) => typeof id === 'string' && /^[\w-]{1,64}$/.test(id)).slice(0, 40) : [];
  return { topic: text(p, 'topic', LIMITS.questionChars), jurisdictions: list(p.jurisdictions, 'jurisdictions', JURISDICTIONS), chunkIds: ids };
}

const CLASSIC_PAIR = ['SCOMET_INDIA', 'EAR_US'];

const TOOLS: Record<string, { points: number; start: (body: Body) => (run: Run) => Promise<unknown> }> = {
  ask: {
    points: 1,
    start: b => {
      const input = {
        question: text(b, 'question', LIMITS.questionChars, true),
        jurisdictions: list(b.jurisdictions, 'jurisdictions', JURISDICTIONS),
        documentText: text(b, 'documentText', LIMITS.documentChars),
        earlierAnalysis: text(b, 'earlierAnalysis', LIMITS.earlierAnalysisChars),
        previous: previous(b),
      };
      return run => runAsk(run, input);
    },
  },
  classify: {
    points: 4,
    start: b => {
      const input = {
        productInput: text(b, 'productInput', LIMITS.productChars),
        documentText: text(b, 'documentText', LIMITS.documentChars),
        jurisdictions: list(b.jurisdictions, 'jurisdictions', CLASSIC_PAIR),
        partial: partial(b, 4),
      };
      if (!input.productInput.trim() && !input.documentText.trim()) throw bad('no product');
      return run => runClassification(run, input);
    },
  },
  contracts: {
    points: 4,
    start: b => {
      const input = {
        contractText: text(b, 'contractText', LIMITS.contractChars, true),
        contractName: text(b, 'contractName', LIMITS.nameChars, true),
        reviewScope: list(b.reviewScope, 'reviewScope'),
        jurisdictions: list(b.jurisdictions, 'jurisdictions', CLASSIC_PAIR),
        partial: partial(b, 4),
      };
      return run => runContractReview(run, input);
    },
  },
  icp: {
    points: 4,
    start: b => {
      const input = {
        icpText: text(b, 'icpText', LIMITS.contractChars),
        companyName: text(b, 'companyName', LIMITS.nameChars, true),
        jurisdictions: list(b.jurisdictions, 'jurisdictions', CLASSIC_PAIR),
        partial: partial(b, 6),
      };
      return run => runIcpReview(run, input);
    },
  },
  report: {
    points: 1,
    start: b => {
      if (!['classification', 'icp', 'contract', 'combined'].includes(b.moduleType)) throw bad('moduleType');
      if (!b.report || JSON.stringify(b.report).length > LIMITS.documentChars) throw new ToolError('too_large', 'report');
      return run => runReport(run, { moduleType: b.moduleType, report: b.report });
    },
  },
};

async function readBody(request: Request): Promise<Body> {
  const tooLarge = () => new ToolError('too_large', 'request body');
  if (Number(request.headers.get('content-length')) > LIMITS.bodyBytes) throw tooLarge();
  const chunks: Uint8Array[] = [];
  let size = 0;
  // Count while reading: a caller can leave the length out or lie about it.
  for await (const chunk of (request.body ?? []) as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.byteLength;
    if (size > LIMITS.bodyBytes) throw tooLarge();
    chunks.push(chunk);
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (body && typeof body === 'object' && !Array.isArray(body)) return body;
  } catch { /* reported below */ }
  throw bad('body is not a JSON object');
}

/** Only our own pages may call these. Stops other sites from embedding the tools;
 *  a script can fake this header, which is what the limits are for. */
function checkOrigin(request: Request) {
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host') ?? new URL(request.url).host;
  let from = '';
  try { from = new URL(request.headers.get('origin') ?? '').host; } catch { /* missing or broken */ }
  if (from !== host) throw new ToolError('bad_request', 'other origin');
}

// Vercel sets this header itself, so a visitor cannot choose their own value.
const visitorOf = (request: Request) => (request.headers.get('x-forwarded-for') ?? 'unknown').split(',')[0].trim();

function logProblem(tool: string, problem: ToolError) {
  // Code and cause only: never the visitor's text, never a key.
  console.error(`[glosilex] ${tool} stopped: ${problem.code} (${problem.detail})`);
}

export async function handleTool(tool: string, request: Request): Promise<Response> {
  let work: (run: Run) => Promise<unknown>;
  try {
    if (!Object.hasOwn(TOOLS, tool)) throw bad('unknown tool');
    checkOrigin(request);
    const body = await readBody(request);
    work = TOOLS[tool].start(body);
    spend(visitorOf(request), TOOLS[tool].points);
  } catch (err) {
    const problem = err instanceof ToolError ? err : new ToolError('bad_request', 'unreadable request');
    logProblem(tool, problem);
    return Response.json({ type: 'error', code: problem.code, message: problem.message } satisfies ToolEvent,
      { status: problem.status, headers: { 'cache-control': 'no-store' } });
  }

  const visitorLeft = new AbortController();
  request.signal?.addEventListener('abort', () => visitorLeft.abort(), { once: true });
  const signal = AbortSignal.any([visitorLeft.signal, AbortSignal.timeout(LIMITS.runMs)]);
  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: ToolEvent) => {
        try { controller.enqueue(encoder.encode(JSON.stringify(event) + '\n')); }
        catch { visitorLeft.abort(); }
      };
      try {
        send({ type: 'result', data: await work({
          signal,
          progress: step => send({ type: 'progress', step }),
          retry: notice => send({ type: 'retry', ...notice }),
          partial: data => send({ type: 'partial', data }),
        }) });
      } catch (err) {
        const problem = fromProvider(err);
        logProblem(tool, problem);
        send({ type: 'error', code: problem.code, message: problem.message });
      }
      try { controller.close(); } catch { /* visitor already left */ }
    },
    // The visitor closed the page: stop paying for the rest of the run.
    cancel() { visitorLeft.abort(); },
  });

  return new Response(stream, { headers: {
    'content-type': 'application/x-ndjson; charset=utf-8',
    'cache-control': 'no-store, no-transform',
    'x-accel-buffering': 'no',
  } });
}
