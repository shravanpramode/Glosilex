import type { ErrorCode, RetryNotice, ToolEvent } from '../../shared/types';

/** A failure with a message that is ready to show to the visitor. */
export class ToolFailure extends Error {
  constructor(readonly code: ErrorCode, message: string) { super(message); this.name = 'ToolFailure'; }
}

export interface Listeners<P = unknown> {
  onProgress?: (step: string) => void;
  onRetry?: (notice: RetryNotice) => void;
  onPartial?: (partial: P) => void;
}

const OFFLINE = 'The site could not be reached, or the connection dropped. Please check your connection and try again.';
const TOO_MANY = 'You have sent many requests in a short time. Please wait up to 10 minutes and try again.';

/** Call one of our server functions and pass its progress on as it arrives. */
export async function callTool<R, P = unknown>(tool: string, input: unknown, on: Listeners<P> = {}): Promise<R> {
  let response: Response;
  try {
    response = await fetch(`/api/${tool}`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input),
    });
  } catch { throw new ToolFailure('network', OFFLINE); }

  const handle = (line: string): { done: R } | undefined => {
    let event: ToolEvent;
    try { event = JSON.parse(line); } catch { throw new ToolFailure('unknown', 'Something went wrong on our side. Please try again.'); }
    if (event.type === 'progress') on.onProgress?.(event.step);
    else if (event.type === 'retry') on.onRetry?.(event);
    else if (event.type === 'partial') on.onPartial?.(event.data as P);
    else if (event.type === 'error') throw new ToolFailure(event.code, event.message);
    else if (event.type === 'result') return { done: event.data as R };
  };

  const reader = response.body?.pipeThrough(new TextDecoderStream()).getReader();
  let waiting = '';
  while (reader) {
    const { value, done } = await reader.read().catch(() => { throw new ToolFailure('network', OFFLINE); });
    waiting += value ?? '';
    const lines = waiting.split('\n');
    waiting = done ? '' : lines.pop()!;
    for (const line of lines) {
      const result = line.trim() ? handle(line) : undefined;
      if (result) return result.done;
    }
    if (done) break;
  }
  // Our own server explains itself above. This 429 came from Vercel's firewall, in Vercel's format.
  if (response.status === 429) throw new ToolFailure('too_many_requests', TOO_MANY);
  throw new ToolFailure('network', OFFLINE);
}

export const failureMessage = (err: unknown) =>
  err instanceof ToolFailure ? err.message : 'Something went wrong on this page. Please try again.';

export const retryMessage = (n: RetryNotice) =>
  `The AI service is busy. Trying again in ${Math.max(1, Math.round(n.delayMs / 1000))}s (attempt ${n.attempt} of ${n.maxAttempts})`;
