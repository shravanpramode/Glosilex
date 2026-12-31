import type { RetryNotice } from '../shared/types.js';

/** What a running tool uses to talk back to the page, and to know when to stop. */
export interface Run {
  signal: AbortSignal;
  progress(step: string): void;
  retry(notice: RetryNotice): void;
  partial(data: unknown): void;
}

export const silentRun = (signal: AbortSignal = AbortSignal.timeout(285_000)): Run =>
  ({ signal, progress() {}, retry() {}, partial() {} });

/** Fill {{name}} slots. The value is inserted as is, so "$" in a price is safe. */
export function fill(template: string, values: Record<string, string>): string {
  return Object.entries(values).reduce((t, [k, v]) => t.replace(`{{${k}}}`, () => v), template);
}
