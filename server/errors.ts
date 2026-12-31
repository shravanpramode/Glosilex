import type { ErrorCode } from '../shared/types.js';

// Plain messages a visitor can act on. No provider text reaches the page.
const MESSAGES: Record<ErrorCode, string> = {
  no_credit: 'Answers are paused because the AI account behind this site has run out of credit. Trying again will not help until it is topped up. Nothing is wrong with your question.',
  bad_key: 'Answers are paused because the AI service did not accept this site’s key. Trying again will not help until the site owner fixes it.',
  not_configured: 'Answers are not set up on this copy of the site yet. The site owner needs to add its settings.',
  busy: 'The AI service is busy right now. Please wait a minute or two and try again.',
  timeout: 'This took longer than the time allowed, so it was stopped. Please try again. A shorter document also helps.',
  too_large: 'That is too much text for one request. Please shorten it and try again.',
  bad_request: 'The request was not complete. Please check your entries and try again.',
  too_many_requests: 'You have sent many requests in a short time. Please wait a few minutes and try again.',
  search_failed: 'The rule library could not be searched, so no answer was given. Please try again in a minute.',
  no_rules: 'No matching rules were found, so no answer was given. Try naming the product, the country or the rule.',
  bad_output: 'The AI service returned an incomplete result, so it was not shown. Please try again.',
  refused: 'The AI service declined to answer this one. Try rewording the question.',
  network: 'The site could not be reached. Please check your connection and try again.',
  unknown: 'Something went wrong on our side. Please try again.',
};

const STATUS: Partial<Record<ErrorCode, number>> = {
  bad_request: 400, too_large: 413, too_many_requests: 429, no_credit: 503, not_configured: 503,
};

export class ToolError extends Error {
  readonly status: number;
  /** `detail` is for the server log only. Never put visitor text or a key in it. */
  constructor(readonly code: ErrorCode, readonly detail = '', message = MESSAGES[code]) {
    super(message);
    this.name = 'ToolError';
    this.status = STATUS[code] ?? 500;
  }
}

/** Problems that a second attempt cannot fix. They stop the whole run at once. */
export const isFinal = (e: unknown) =>
  e instanceof ToolError && ['no_credit', 'bad_key', 'not_configured', 'timeout'].includes(e.code);

/**
 * Turn a Gemini or Claude failure into one of our codes.
 *
 * Credit is checked first and by wording as well as by number: Google reports
 * an empty prepaid balance with a "quota" status that otherwise looks like a
 * short-lived rate limit. That is why the old code retried it six times.
 */
export function fromProvider(err: any): ToolError {
  if (err instanceof ToolError) return err;
  const status = Number(err?.status) || 0;
  const text = String(err?.message ?? err ?? '');
  const detail = `provider status ${status || 'none'} (${err?.name ?? 'Error'})`;

  if (status === 402 || /prepay|credits? (are |is )?depleted|credit balance|billing_error/i.test(text)) return new ToolError('no_credit', detail);
  if (err?.name === 'AbortError' || err?.name === 'TimeoutError' || /abort|timed? ?out/i.test(`${err?.name} ${text}`)) return new ToolError('timeout', detail);
  if (status === 401 || status === 403 || /API key not valid|API_KEY_INVALID/i.test(text)) return new ToolError('bad_key', detail);
  if ([408, 429, 500, 502, 503, 504, 529].includes(status)) return new ToolError('busy', detail);
  if (/fetch failed|ECONN|network|connection error/i.test(text)) return new ToolError('busy', detail);
  return new ToolError('unknown', detail);
}
