import { callModel } from '../answerModel.js';
import { answerModel } from '../config.js';
import { hypotheticalRule } from '../hyde.js';
import { GLOBAL_SYSTEM_PROMPT, QA_PROMPT } from '../prompts.js';
import { detectJurisdiction, formatRules, rulesById, searchPerJurisdiction } from '../search.js';
import type { Run } from '../run.js';
import type { AskInput, AskOutput, RuleChunk } from '../../shared/types.js';

// Adds the official terms for a topic, so search finds rules that use them.
const TOPICS: [string[], string][] = [
  [['fpga', 'programmable', 'logic device'], 'ECCN 3A001.a.7 SCOMET 8A301 field programmable logic device control threshold I/O count'],
  [['gan', 'amplifier', 'rf', 'microwave'], 'ECCN 3A001.b.4 GaN GaAs RF microwave power amplifier frequency SCOMET 3A'],
  [['scomet', 'india', 'dgft', 'category'], 'SCOMET Category 8A 6A 3A controlled item license DGFT India Foreign Trade Policy'],
  [['eccn', 'ear', 'bis', 'export control'], 'EAR Commerce Control List ECCN BIS Bureau of Industry Security license required'],
  [['satellite', 'space', 'mil-prf', 'radiation'], 'ECCN 9A515 space qualified radiation hardened satellite spacecraft microcircuit MIL-PRF-38535'],
  [['penalty', 'violation', 'enforcement'], 'EAR export violation penalty fine denial order BIS enforcement SCOMET DGFT penalty provision'],
  [['re-export', 'reexport', 'deemed export'], 'EAR deemed export re-export technology transfer foreign national 15 CFR Part 734'],
  [['icp', 'compliance program', 'internal'], 'Internal Compliance Program ICP export control program management commitment training audit DGFT BIS'],
  [['license exception', 'ear99', 'no license'], 'EAR license exception EAR99 no license required NLR LVS TMP STA BIS authorization'],
  [['country', 'embargo', 'sanction'], 'EAR country group D E embargo sanctioned country OFAC SCOMET destination prohibited'],
];

export function withOfficialTerms(question: string): string {
  const q = question.toLowerCase();
  return [question, ...TOPICS.filter(([words]) => words.some(w => q.includes(w))).map(([, terms]) => terms)].join('. ');
}

/** Documents the answer cites that the model was never given for this question. */
export function sourcesNotFound(answer: string, chunks: RuleChunk[], earlierAnalysis = ''): string[] {
  const cited = [...answer.matchAll(/Source:\s*([^|,;\]\n]+)/g)].map(m => m[1].trim());
  return [...new Set(cited)].filter(name =>
    !chunks.some(c => c.document_name === name)
    && !/uploaded|\.(pdf|docx?|txt)$/i.test(name) // the visitor's own file
    && !earlierAnalysis.includes(name));
}

const sameSet = (a: string[], b: string[]) => [...a].sort().join() === [...b].sort().join();

export async function runAsk(run: Run, input: AskInput): Promise<AskOutput> {
  const { question, documentText, earlierAnalysis, previous } = input;

  // Pick the rule sets for the visitor only while the default pair is ticked.
  // Once they change a tick, their choice stands.
  const jurisdictions = sameSet(input.jurisdictions, ['SCOMET_INDIA', 'EAR_US'])
    ? detectJurisdiction(question) : input.jurisdictions;

  let chunks: RuleChunk[] = [];
  let user = question;
  const shortFollowUp = previous?.chunkIds.length && question.split(' ').length < 8
    && sameSet(jurisdictions, previous.jurisdictions);
  if (shortFollowUp) {
    run.progress('search');
    chunks = await rulesById(run, previous.chunkIds);
    if (chunks.length) user = `Previous Topic: ${previous.topic}\nFollow-up Question: ${question}`;
  }
  if (!chunks.length) {
    run.progress('prepare');
    const draft = await hypotheticalRule(run, `Export control regulatory answer for: ${withOfficialTerms(question)}`);
    run.progress('search');
    chunks = await searchPerJurisdiction(run, draft, jurisdictions);
  }

  run.progress('write');
  let system = `${GLOBAL_SYSTEM_PROMPT}\n\n${QA_PROMPT}`;
  if (documentText) system += `\n\nUPLOADED DOCUMENT:\n${documentText}`;
  if (earlierAnalysis) system += `\n\nPREVIOUS ANALYSIS CONTEXT (HIDDEN FROM USER):\n${earlierAnalysis}`;
  // The general instructions list every document in the library, so the model could
  // cite one it was not shown. Tell it which ones it has, then check in code.
  const given = [...new Set(chunks.map(c => c.document_name))].join(', ');
  system += `\n\nDOCUMENTS FOUND FOR THIS QUESTION: ${given}. Cite only these rule documents. The longer list of valid names above only shows how names are spelled.`;
  let answer = await callModel(run, { system, user, context: formatRules(chunks) });
  const missing = sourcesNotFound(answer, chunks, earlierAnalysis);
  if (missing.length) {
    answer = `Check this answer: it cites ${missing.join(', ')}, which the rule search did not return for this question. Treat any point that relies on it as unconfirmed.\n\n${answer}`;
  }

  return { answer, chunks, searchedJurisdictions: jurisdictions, model: answerModel() };
}
