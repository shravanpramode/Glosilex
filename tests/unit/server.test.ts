import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
// @ts-ignore plain JavaScript helper
import { startFake } from '../fake/upstream.mjs';
import { handleTool } from '../../server/handler';
import { plainMath, setFirstWait, stripFences } from '../../server/answerModel';
import { DEFAULT_ANSWER_MODEL, LIMITS } from '../../server/config';
import { fromProvider } from '../../server/errors';
import { resetLimits, spend } from '../../server/limits';
import { fill } from '../../server/run';
import { detectJurisdiction } from '../../server/search';
import { sourcesNotFound } from '../../server/citations';

let fake: any;
const KEY = 'test-gemini-key-not-real-0001';
const ASK = { question: 'What ECCN applies to this chip?', jurisdictions: ['SCOMET_INDIA', 'EAR_US'] };
const CLASSIFY = { productInput: 'FPGA costing $& $1,000', jurisdictions: ['SCOMET_INDIA', 'EAR_US'] };
const CONTRACT = { contractText: 'Test contract.', contractName: 'Test', reviewScope: ['Export Control Compliance', 'Re-Export Restrictions'], jurisdictions: ['SCOMET_INDIA', 'EAR_US'] };
const ICP = { icpText: '', companyName: 'Test Co', jurisdictions: ['SCOMET_INDIA', 'EAR_US'] };

async function call(tool: string, body: unknown, headers: Record<string, string> = {}) {
  const response = await handleTool(tool, new Request(`http://site.test/api/${tool}`, {
    method: 'POST', headers: { host: 'site.test', origin: 'http://site.test', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  }));
  const events = (await response.text()).trim().split('\n').map(l => JSON.parse(l));
  return { status: response.status, events, last: events.at(-1), of: (type: string) => events.filter(e => e.type === type) };
}
const sent = (to: string) => fake.calls().filter((c: any) => c.to === to);

beforeAll(async () => {
  fake = await startFake();
  Object.assign(process.env, { GOOGLE_GEMINI_BASE_URL: fake.url, ANTHROPIC_BASE_URL: fake.url, GEMINI_API_KEY: KEY, ANTHROPIC_API_KEY: 'test-claude-key', VITE_SUPABASE_URL: fake.url, VITE_SUPABASE_ANON_KEY: 'test-public-key', SUPABASE_URL: 'http://127.0.0.1:9', SUPABASE_ANON_KEY: 'other-database' });
  setFirstWait(5);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterAll(() => fake.close());
beforeEach(() => { fake.setMode({}); resetLimits(); delete process.env.ANSWER_MODEL; process.env.GEMINI_API_KEY = KEY; vi.mocked(console.error).mockClear(); });

describe('answers', () => {
  it('Ask returns an answer whose citation is one of the rules search found', async () => {
    const { last } = await call('ask', ASK);
    expect(last.type).toBe('result');
    const cited = last.data.answer.match(/\[Source: ([^,]+)/)[1];
    expect(last.data.chunks.map((c: any) => c.document_name)).toContain(cited);
    expect(last.data.model).toBe(DEFAULT_ANSWER_MODEL);
  });
  it('warns when the answer cites a document search did not return, and only then', async () => {
    expect((await call('ask', ASK)).last.data.answer).not.toContain('Check this answer');
    fake.setMode({ gemini: 'unseen_source' });
    expect((await call('ask', ASK)).last.data.answer).toMatch(/^Check this answer: it cites TEST_NEVER_FOUND,/);
  });
  it('tells the model which documents were found', async () => {
    await call('ask', ASK);
    expect(sent('gemini').at(-1).system).toContain('DOCUMENTS FOUND FOR THIS QUESTION: TEST_EAR_Part774.');
  });
  it('tells Contracts which documents were found, wherever it writes citations', async () => {
    await call('contracts', CONTRACT);
    for (const start of ['Retrieve required', 'Assess adequacy', 'Generate clause']) {
      const step = sent('gemini').find((c: any) => c.user?.startsWith(start));
      expect(step.system, start).toMatch(/DOCUMENTS FOUND FOR THIS QUESTION: [^.]*TEST_EAR_Part774/);
    }
  });
  it('Contracts names the clause that cites a document search did not return, and only then', async () => {
    expect((await call('contracts', CONTRACT)).last.data.citationWarning).toBeUndefined();
    fake.setMode({ gemini: 'unseen_source' });
    const { citationWarning } = (await call('contracts', CONTRACT)).last.data;
    expect(citationWarning).toMatch(/^Check these clauses: Re-Export Restrictions \(TEST_NEVER_FOUND\)\. /);
  });
  it('does not warn about the visitor\'s own file or an earlier analysis', () => {
    const answer = '[Source: UPLOADED DOCUMENT, Section: 2] [Source: deal_terms.pdf, Section: 1] [Source: SEEN_EARLIER, Section: 1; Source: NOT_SEEN, Section: 2]';
    expect(sourcesNotFound(answer, [], 'x [Source: SEEN_EARLIER, Section: 1]')).toEqual(['NOT_SEEN']);
  });
  it('searches with gemini-embedding-001 at 768 numbers', async () => {
    await call('ask', ASK);
    const embed = sent('gemini').find((c: any) => c.embed);
    expect(embed.path).toContain('gemini-embedding-001');
    expect(embed.size).toBe(768);
    expect(sent('search')[0].args.query_embedding).toBe(768);
  });
  it('names a current model, not the closed gemini-2.5-flash', async () => {
    await call('ask', ASK);
    const paths = sent('gemini').filter((c: any) => !c.embed).map((c: any) => c.path);
    expect(paths.every((p: string) => p.includes('gemini-3.5-flash-lite'))).toBe(true);
  });
  it.each([['classify', CLASSIFY, 'finalDetermination'], ['contracts', CONTRACT, 'clauseAudit'], ['icp', ICP, 'gapAnalysis'], ['report', { moduleType: 'icp', report: { a: 1 } }, 'summary']] as const)(
    '%s runs to a result', async (tool, body, field) => {
      const { last } = await call(tool, body);
      expect(last.type).toBe('result');
      expect(last.data[field]).toBeTruthy();
    });
  it('a short follow-up reuses stored rules by id and ignores rule text sent by the page', async () => {
    await call('ask', { question: 'And for India?', jurisdictions: ['EAR_US'], previous: { topic: 'chips', jurisdictions: ['EAR_US'], chunkIds: ['rule-ear-1'], chunks: [{ content: 'FORGED RULE' }] } });
    expect(sent('search')).toHaveLength(0);
    expect(sent('rules_by_id')).toHaveLength(1);
    expect(JSON.stringify(fake.calls())).not.toContain('FORGED RULE');
  });
  it('ICP grades the original document against both rule sets, not a summary of it', async () => {
    const icpText = '8. RECORDKEEPING\nRecords are kept for 7 years. Cost: $& $1.\n14. SCREENING\nLast line.';
    await call('icp', { ...ICP, icpText });
    for (const step of ['Map against SCOMET', 'Map against EAR']) {
      expect(sent('gemini').find((c: any) => c.user === step).system).toContain(icpText);
    }
  });
  it('continues a stopped run from its last finished step', async () => {
    const first = await call('classify', CLASSIFY);
    const partial = first.of('partial').find(e => e.data.lastCompletedStep === 3).data;
    fake.setMode({});
    const { last } = await call('classify', { ...CLASSIFY, partial });
    expect(last.type).toBe('result');
    expect(sent('search')).toHaveLength(0);
    expect(sent('gemini')).toHaveLength(2);
  });
});

describe('model setting', () => {
  it.each(['claude-haiku-5-5', 'claude-sonnet-5-6'])('%s writes the answer while Gemini still does the search', async model => {
    process.env.ANSWER_MODEL = model;
    const { last } = await call('ask', ASK);
    expect(last.data.model).toBe(model);
    expect(sent('claude').every((c: any) => c.body.model === model)).toBe(true);
    expect(sent('claude')[0].body).not.toHaveProperty('temperature');
    expect(sent('gemini').every((c: any) => c.embed)).toBe(true);
  });
  it('classify also works on Claude', async () => {
    process.env.ANSWER_MODEL = 'claude-haiku-5-5';
    expect((await call('classify', CLASSIFY)).last.type).toBe('result');
  });
  it('Claude out of credit and Claude refusal each give their own message', async () => {
    process.env.ANSWER_MODEL = 'claude-haiku-5-5';
    fake.setMode({ claude: 'no_credit' });
    expect((await call('ask', ASK)).last.code).toBe('no_credit');
    fake.setMode({ claude: 'refusal' });
    expect((await call('ask', ASK)).last.code).toBe('refused');
  });
});

describe('failures', () => {
  it.each(['no_credit_402', 'no_credit_429'])('%s stops every tool after one call, with no retry', async gemini => {
    for (const [tool, body] of [['ask', ASK], ['classify', CLASSIFY], ['contracts', CONTRACT], ['icp', ICP]] as const) {
      fake.setMode({ gemini });
      const { last, of } = await call(tool, body);
      expect(last).toMatchObject({ type: 'error', code: 'no_credit' });
      expect(of('retry')).toHaveLength(0);
      expect(sent('gemini')).toHaveLength(1);
    }
  });
  it('a busy service is tried again and then answers', async () => {
    fake.setMode({ gemini: 'busy_once' });
    const { last, of } = await call('ask', ASK);
    expect(of('retry')).toHaveLength(1);
    expect(last.type).toBe('result');
  });
  it('a service that stays busy gives up after the set number of attempts', async () => {
    fake.setMode({ gemini: 'busy' });
    const { last } = await call('icp', ICP);
    expect(last.code).toBe('busy');
    expect(sent('gemini')).toHaveLength(LIMITS.attempts);
  });
  it.each([['broken_json', 'bad_output'], ['cut_off', 'bad_output'], ['bad_key', 'bad_key']])('%s never becomes a result', async (gemini, code) => {
    for (const [tool, body] of [['classify', CLASSIFY], ['contracts', CONTRACT], ['icp', ICP]] as const) {
      fake.setMode({ gemini });
      expect((await call(tool, body)).last, tool).toMatchObject({ type: 'error', code });
    }
  });
  it('a contract where no clause was assessed is an error, not "all adequate"', async () => {
    fake.setMode({ gemini: 'no_clauses' });
    expect((await call('contracts', CONTRACT)).last).toMatchObject({ type: 'error', code: 'bad_output' });
  });
  it.each([['empty', 'no_rules'], ['down', 'search_failed']])('search %s: no tool answers without rules', async (search, code) => {
    for (const [tool, body] of [['ask', ASK], ['classify', CLASSIFY], ['contracts', CONTRACT], ['icp', ICP]] as const) {
      fake.setMode({ search });
      expect((await call(tool, body)).last.code).toBe(code);
    }
  });
  it('a missing key says "not set up", not "try again"', async () => {
    delete process.env.GEMINI_API_KEY;
    expect((await call('ask', ASK)).last.code).toBe('not_configured');
  });
  it('messages and logs never carry the key or the visitor text', async () => {
    fake.setMode({ gemini: 'bad_key' });
    const { events } = await call('ask', { ...ASK, question: 'SECRET-PRODUCT-NAME' });
    const seen = JSON.stringify(events) + JSON.stringify(vi.mocked(console.error).mock.calls);
    expect(seen).not.toContain(KEY);
    expect(seen).not.toContain('SECRET-PRODUCT-NAME');
    expect(seen, 'the provider can quote the request, so its words stay out too').not.toContain('Please pass a valid API key');
  });
  it('sorts provider errors by kind', () => {
    expect(fromProvider({ status: 429, message: 'slow down' }).code).toBe('busy');
    expect(fromProvider({ status: 429, message: 'prepayment credits are depleted' }).code).toBe('no_credit');
    expect(fromProvider({ status: 403, message: 'x' }).code).toBe('bad_key');
    expect(fromProvider(Object.assign(new Error('aborted'), { name: 'AbortError' })).code).toBe('timeout');
  });
});

describe('protection', () => {
  const noAi = () => expect(fake.calls()).toHaveLength(0);
  it('refuses other sites, and callers that send no origin', async () => {
    expect((await call('ask', ASK, { origin: 'https://other.example' })).status).toBe(400);
    expect((await call('ask', ASK, { origin: '' })).status).toBe(400);
    noAi();
  });
  it('refuses oversized text and oversized bodies', async () => {
    expect((await call('ask', { ...ASK, question: 'x'.repeat(LIMITS.questionChars + 1) })).status).toBe(413);
    expect((await call('contracts', { ...CONTRACT, contractText: 'x'.repeat(LIMITS.contractChars + 1) })).status).toBe(413);
    expect((await call('ask', 'x'.repeat(LIMITS.bodyBytes + 1))).status).toBe(413);
    noAi();
  });
  it.each([['not json', 'ask'], [{}, 'ask'], [{ ...ASK, jurisdictions: ['MARS'] }, 'ask'], [ASK, 'constructor'], [{ ...CLASSIFY, partial: { lastCompletedStep: 99 } }, 'classify']])('refuses a bad request %#', async (body, tool) => {
    expect((await call(tool as string, body)).status).toBe(400);
    noAi();
  });
  it('stops one visitor after their limit and leaves others alone', async () => {
    const from = (ip: string) => ({ 'x-forwarded-for': ip });
    for (let i = 0; i < LIMITS.visitorPoints; i++) spend('1.1.1.1', 1);
    expect((await call('ask', ASK, from('1.1.1.1'))).status).toBe(429);
    noAi();
    expect((await call('ask', ASK, from('2.2.2.2'))).last.type).toBe('result');
  });
  it('has a limit for everyone together, and both reset after the window', () => {
    const visitors = LIMITS.totalPoints / LIMITS.visitorPoints;
    for (let v = 0; v < visitors; v++) spend(`v${v}`, LIMITS.visitorPoints, 1_000);
    expect(() => spend('new', 1, 1_000)).toThrow(/many requests/);
    expect(() => spend('new', 1, 1_000 + LIMITS.windowMs)).not.toThrow();
  });
  it('stops paying for AI calls when the visitor leaves', async () => {
    fake.setMode({ slowMs: 40 });
    // Classify, because its first step is an AI call; ICP starts with a search.
    const response = await handleTool('classify', new Request('http://site.test/api/classify', { method: 'POST', headers: { host: 'site.test', origin: 'http://site.test' }, body: JSON.stringify(CLASSIFY) }));
    const reader = response.body!.getReader();
    await reader.read();
    await reader.cancel();
    await new Promise(r => setTimeout(r, 250));
    expect(sent('gemini').length).toBeLessThanOrEqual(1);
  });
});

describe('small parts', () => {
  it('keeps "$" in inserted text', () => expect(fill('a {{x}} b', { x: '$& $1 $$' })).toBe('a $& $1 $$ b'));
  it('removes code fences', () => expect(stripFences('```json\n{"a":1}\n```')).toBe('{"a":1}'));
  it.each([
    [String.raw`dose $\ge 5 \times 10^5\text{ Rads (Si)}$ or more`, 'dose ≥ 5 × 10⁵ Rads (Si) or more'],
    [JSON.stringify({ a: String.raw`$5 \times 10^{-3}$` }), '{"a":"5 × 10⁻³"}'],
    ['costs $400,000 and $5 more', 'costs $400,000 and $5 more'],
    [JSON.stringify({ a: '$5\nand $6' }), JSON.stringify({ a: '$5\nand $6' })],
    [String.raw`$\frac{1}{2} \times 3$`, String.raw`$\frac{1}{2} \times 3$`],
  ])('shows math as plain text: %s', (raw, plain) => expect(plainMath(raw)).toBe(plain));
  it('an answer with raw math reaches the visitor as plain text', async () => {
    fake.setMode({ gemini: 'raw_math' });
    expect((await call('ask', ASK)).last.data.answer).toContain('limit is ≥ 5 × 10⁵ rads');
  });
  it('picks ITAR only when asked', () => {
    expect(detectJurisdiction('Is this on the USML?')).toEqual(['ITAR_US']);
    expect(detectJurisdiction('Can I ship this chip?')).toEqual(['SCOMET_INDIA', 'EAR_US']);
  });
  it.each(['a chip for military use', 'a sensor for nuclear research', 'a linear amplifier', 'bismuth wafers'])(
    'a word inside another word does not pick a rule set: %s', q => expect(detectJurisdiction(q)).toEqual(['SCOMET_INDIA', 'EAR_US']));
  it.each([['Two ECCNs?', 'EAR_US'], ['ITAR, please', 'ITAR_US'], ['Under SCOMET?', 'SCOMET_INDIA'], ['defense articles', 'ITAR_US']])(
    'a whole word does: %s', (q, set) => expect(detectJurisdiction(q)).toEqual([set]));
});
