import { GoogleGenAI, FinishReason } from '@google/genai';
import Anthropic from '@anthropic-ai/sdk';
import { LIMITS, answerModel, claudeKey, geminiKey } from './config.js';
import { ToolError, fromProvider, isFinal } from './errors.js';
import type { Run } from './run.js';

interface Prompt {
  system: string;
  user: string;
  /** Rule text found by search. Added after the instructions. */
  context?: string;
  temperature?: number;
  json?: boolean;
}

const JSON_ONLY = '\n\nReturn only valid JSON. No code fences and no text before or after it.';

const systemText = (p: Prompt) =>
  (p.context ? `${p.system}\n\nRETRIEVED CONTEXT:\n${p.context}` : p.system);

async function askGemini(model: string, p: Prompt, signal: AbortSignal): Promise<string> {
  const ai = new GoogleGenAI({ apiKey: geminiKey() });
  const response = await ai.models.generateContent({
    model,
    contents: p.user,
    config: {
      systemInstruction: systemText(p),
      temperature: p.temperature ?? 0.1,
      maxOutputTokens: LIMITS.outputTokens,
      responseMimeType: p.json ? 'application/json' : undefined,
      abortSignal: signal,
    },
  });
  const reason = response.candidates?.[0]?.finishReason;
  if (reason === FinishReason.MAX_TOKENS) throw new ToolError('bad_output', 'answer hit the length cap');
  const text = response.text ?? '';
  if (!text.trim()) {
    const blocked = response.promptFeedback?.blockReason || (reason && reason !== FinishReason.STOP);
    throw new ToolError(blocked ? 'refused' : 'bad_output', `empty answer, reason ${reason ?? 'none'}`);
  }
  return text;
}

async function askClaude(model: string, p: Prompt, signal: AbortSignal): Promise<string> {
  // Our own loop does the retrying, so the visitor sees it and a credit error stops at once.
  const client = new Anthropic({ apiKey: claudeKey(), maxRetries: 0 });
  // Current Claude models reject `temperature`; effort is the control instead.
  const message = await client.messages.stream({
    model,
    max_tokens: LIMITS.outputTokens,
    output_config: { effort: 'medium' },
    system: systemText(p) + (p.json ? JSON_ONLY : ''),
    messages: [{ role: 'user', content: p.user }],
  }, { signal }).finalMessage();

  // A refusal is reported, not quietly answered by a different model: a
  // compliance answer has to say which model wrote it, and G2 compares models.
  if (message.stop_reason === 'refusal') throw new ToolError('refused', 'Claude refusal');
  if (message.stop_reason === 'max_tokens') throw new ToolError('bad_output', 'answer hit the length cap');
  const text = message.content.map(b => (b.type === 'text' ? b.text : '')).join('');
  if (!text.trim()) throw new ToolError('bad_output', 'empty answer');
  return text;
}

const SYMBOLS: Record<string, string> = { ge: '≥', geq: '≥', le: '≤', leq: '≤', times: '×', approx: '≈', cdot: '·', mu: 'µ', pm: '±' };
/** Models sometimes write "$\\ge 5 \\times 10^5$"; the page would show it raw. Turns it into "≥ 5 × 10⁵". */
export const plainMath = (text: string) =>
  text.replace(/\$([^$\n]{0,80}\\(?:geq?|leq?|times|approx|cdot|mu|pm|text|mathrm)(?![a-z])[^$\n]{0,80})\$/g, (whole, inner: string) => {
    const plain = inner
      .replace(/\\{1,2}(?:text|mathrm)\{([^}]*)\}/g, '$1')
      .replace(/\\{1,2}(geq?|leq?|times|approx|cdot|mu|pm)(?![a-z])/g, (_m, name: string) => SYMBOLS[name])
      .replace(/\^\{?(-?\d+)\}?/g, (_m, n: string) => [...n].map(c => (c === '-' ? '⁻' : '⁰¹²³⁴⁵⁶⁷⁸⁹'[Number(c)])).join(''));
    return plain.includes('\\') ? whole : plain; // something unknown: leave it as it was
  });

export const stripFences = (raw: string) =>
  raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();

const wait = (ms: number, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
  if (signal.aborted) return reject(new ToolError('timeout', 'run stopped'));
  const stop = () => { clearTimeout(timer); reject(new ToolError('timeout', 'run stopped')); };
  const timer = setTimeout(() => { signal.removeEventListener('abort', stop); resolve(); }, ms);
  signal.addEventListener('abort', stop, { once: true });
});

let firstWaitMs = 2_000;
/** Tests shorten the waits; nothing else should call this. */
export const setFirstWait = (ms: number) => { firstWaitMs = ms; };

/** Run one AI call. Only a busy service is tried again; everything else stops here. */
export async function withRetry<T>(run: Run, call: (signal: AbortSignal) => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await call(AbortSignal.any([run.signal, AbortSignal.timeout(LIMITS.callMs)]));
    } catch (err) {
      const problem = fromProvider(err);
      if (problem.code !== 'busy' || attempt >= LIMITS.attempts) throw problem;
      const delayMs = Math.round(firstWaitMs * 3 ** (attempt - 1) * (0.8 + Math.random() * 0.4));
      run.retry({ attempt: attempt + 1, maxAttempts: LIMITS.attempts, delayMs, reason: 'busy' });
      await wait(delayMs, run.signal);
    }
  }
}

/**
 * Ask the chosen model. With `json: true` the text returned is always valid
 * JSON: a broken reply is asked for once more, then reported as a failure.
 * Before, a broken reply was read as "no clauses found", and a contract that
 * was never assessed could be shown as low risk.
 */
export async function callModel(run: Run, prompt: Prompt): Promise<string> {
  const model = answerModel();
  const ask = model.startsWith('claude-') ? askClaude : model.startsWith('gemini-') ? askGemini : null;
  if (!ask) throw new ToolError('not_configured', 'ANSWER_MODEL must start with gemini- or claude-');

  for (let tries = 1; ; tries++) {
    const text = plainMath(await withRetry(run, signal => ask(model, prompt, signal)));
    if (!prompt.json) return text;
    const clean = stripFences(text);
    try { JSON.parse(clean); return clean; }
    catch { if (tries >= 2) throw new ToolError('bad_output', 'reply was not valid JSON'); }
  }
}

export { isFinal };
