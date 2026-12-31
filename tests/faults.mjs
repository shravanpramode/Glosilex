// Proves the server tests can fail. For each fault: copy the code, break one
// thing, run the tests on the copy, and check that a test notices.
// Usage: npm run test:faults
import { spawn } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const FAULTS = [
  // [what is broken, file, original text, broken text, part of the test name that must fail]
  ['empty balance is treated as "busy" and tried again', 'server/errors.ts', "return new ToolError('no_credit', detail);", "return new ToolError('busy', detail);", 'credit'],
  ['every failure is tried again', 'server/answerModel.ts', "problem.code !== 'busy' || attempt", 'attempt', 'credit'],
  ['a busy service is never tried again', 'server/answerModel.ts', "problem.code !== 'busy' || attempt >= LIMITS.attempts", 'true', 'busy'],
  ['broken JSON is accepted', 'server/answerModel.ts', 'if (!prompt.json) return text;', 'return text;', 'broken_json'],
  ['AI calls go on after the visitor leaves', 'server/answerModel.ts', 'AbortSignal.any([run.signal, AbortSignal.timeout(LIMITS.callMs)])', 'AbortSignal.timeout(LIMITS.callMs)', 'visitor leaves'],
  ['temperature is sent to Claude', 'server/answerModel.ts', "output_config: { effort: 'medium' },", "output_config: { effort: 'medium' }, temperature: 0.1,", 'Claude'],
  ['a Claude refusal is ignored', 'server/answerModel.ts', "message.stop_reason === 'refusal'", 'false', 'refusal'],
  ['the closed model is the default', 'server/config.ts', "DEFAULT_ANSWER_MODEL = 'gemini-3.5-flash-lite'", "DEFAULT_ANSWER_MODEL = 'gemini-2.5-flash'", 'current model'],
  ['the embedding size changes', 'server/config.ts', 'EMBEDDING_SIZE = 768', 'EMBEDDING_SIZE = 1536', '768'],
  ['other sites may call the tools', 'server/handler.ts', 'if (from !== host)', 'if (false)', 'other sites'],
  ['no limit on text length', 'server/handler.ts', 'if (value.length > max)', 'if (false)', 'oversized'],
  ['no limit on request size', 'server/handler.ts', 'if (size > LIMITS.bodyBytes)', 'if (false)', 'oversized'],
  ['no limit per visitor', 'server/limits.ts', 'if (mine.points + points > LIMITS.visitorPoints)', 'if (false)', 'one visitor'],
  ['no limit for everyone together', 'server/limits.ts', 'if (total.points + points > LIMITS.totalPoints)', 'if (false)', 'everyone together'],
  ['an answer is given with no rules behind it', 'server/search.ts', 'if (!all.length)', 'if (false)', 'rules'],
  ['a failed search is hidden', 'server/search.ts', "if (error) throw new ToolError('search_failed'", "if (error) return []; if (false) throw new ToolError('search_failed'", 'search down'],
  ['a contract nobody assessed is shown', 'server/tools/contracts.ts', 'if (!adequacyAssessment.length)', 'if (false)', 'no clause was assessed'],
  ['a citation nobody searched for is not pointed out', 'server/tools/ask.ts', 'if (missing.length)', 'if (false)', 'did not return'],
  ['the model is not told which documents it has', 'server/citations.ts', 'DOCUMENTS FOUND FOR THIS QUESTION: ${given}.', '', 'which documents were found'],
  ['a word inside a word picks a rule set', 'server/search.ts', "`\\\\b(${words.join('|')})s?\\\\b`", "`(${words.join('|')})`", 'inside another word'],
  ['ICP grades something other than the document', 'server/tools/icp.ts', "const icpText = input.icpText.trim() || 'No ICP provided';", "const icpText = input.icpText.trim().slice(0, 40) || 'No ICP provided';", 'original document'],
  ['Contracts hides a citation search did not return', 'server/tools/contracts.ts', 'citationWarning: clauseCitationWarning(finalResult.clauseAudit, allChunks),', '', 'names the clause'],
  ['the clause check is not told which documents it has', 'server/tools/contracts.ts', '() => step2Response)}${onlyTheseDocuments(allChunks)}', '() => step2Response)}', 'wherever it writes'],
  ['raw math symbols reach the visitor', 'server/answerModel.ts', 'const text = plainMath(await withRetry(run, signal => ask(model, prompt, signal)));', 'const text = await withRetry(run, signal => ask(model, prompt, signal));', 'raw math'],
  ['the server prefers a different database than the page', 'server/config.ts', "'VITE_SUPABASE_URL', 'SUPABASE_URL'", "'SUPABASE_URL', 'VITE_SUPABASE_URL'", 'rules search found'],
  ['Resume starts from the beginning', 'server/tools/classify.ts', 'partial: partialData } = input;', 'partial: _p } = input; const partialData = undefined as any;', 'continues'],
  ['the log repeats what the provider said', 'server/errors.ts', "(${err?.name ?? 'Error'})`", "(${err?.name ?? 'Error'}) ${text}`", 'logs'],
];

const root = '.test-faults';
rmSync(root, { recursive: true, force: true });

const runCopy = (fault, n) => new Promise(resolve => {
  const [what, file, from, to, expected] = fault;
  const dir = join(root, String(n));
  mkdirSync(dir, { recursive: true });
  for (const part of ['server', 'shared', 'api', 'tests/unit', 'tests/fake', 'vitest.config.ts', 'package.json', 'tsconfig.json']) cpSync(part, join(dir, part), { recursive: true });
  const path = join(dir, file);
  const code = readFileSync(path, 'utf8');
  if (code.split(from).length !== 2) return resolve({ what, ok: false, note: 'the text to break was not found exactly once' });
  writeFileSync(path, code.replace(from, () => to));
  const child = spawn(process.execPath, ['../../node_modules/vitest/vitest.mjs', 'run', '--reporter=json', '--outputFile=result.json'], { cwd: dir });
  let out = '';
  child.stdout.on('data', d => { out += d; });
  child.on('close', () => {
    try {
      const report = JSON.parse(readFileSync(join(dir, 'result.json'), 'utf8'));
      const failed = report.testResults.flatMap(f => f.assertionResults).filter(t => t.status === 'failed').map(t => t.title);
      const seen = failed.filter(t => t.toLowerCase().includes(expected.toLowerCase()));
      resolve({ what, ok: seen.length > 0, note: seen.length ? `${failed.length} failed, e.g. "${seen[0]}"` : `not noticed by the right test (${failed.length} failed: ${failed.join('; ')})` });
    } catch { resolve({ what, ok: false, note: `the tests did not run: ${out.slice(0, 200)}` }); }
  });
});

const queue = FAULTS.map((f, i) => [f, i]);
let missed = 0;
await Promise.all(Array.from({ length: 4 }, async () => {
  for (let next = queue.shift(); next; next = queue.shift()) {
    const { what, ok, note } = await runCopy(...next);
    if (!ok) missed++;
    console.log(`${ok ? 'caught' : 'MISSED'}  ${what}\n          ${note}`);
  }
}));
rmSync(root, { recursive: true, force: true });
console.log(`${FAULTS.length - missed} of ${FAULTS.length} faults were caught.`);
process.exit(missed ? 1 : 0);
