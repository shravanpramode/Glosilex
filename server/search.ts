import { createClient } from '@supabase/supabase-js';
import { databaseKey, databaseUrl } from './config.js';
import { embedText } from './embeddings.js';
import { ToolError } from './errors.js';
import type { Run } from './run.js';
import type { RuleChunk } from '../shared/types.js';

export const JURISDICTIONS = ['SCOMET_INDIA', 'EAR_US', 'ITAR_US'];

const database = () => createClient(databaseUrl(), databaseKey(), { auth: { persistSession: false, autoRefreshToken: false } });

export function detectJurisdiction(queryText: string): string[] {
  const scomet = ['scomet', 'dgft', 'ftdr', 'category 7', 'category 1', 'category 2', 'mea india'];
  const ear = ['ear', 'bis', 'eccn', 'ear99', 'ccl', 'entity list', 'chips act', 'bureau of industry', 'us export'];
  const itar = ['itar', 'usml', 'ddtc', 'munitions', 'defense article', 'defence article',
    'technical data', 'commodity jurisdiction', 'state department', 'brokering',
    'defense service', 'defence service', 'taa', 'manufacturing license agreement'];
  // Whole words only: "military" contains "itar" and "nuclear" contains "ear", and
  // each used to switch the search to a rule set nobody had asked for.
  const has = (words: string[]) => new RegExp(`\\b(${words.join('|')})s?\\b`, 'i').test(queryText);

  const matched: string[] = [];
  if (has(scomet)) matched.push('SCOMET_INDIA');
  if (has(ear)) matched.push('EAR_US');
  if (has(itar)) matched.push('ITAR_US');
  // ITAR is deliberately NOT in the fallback. It covers defense articles only,
  // and its many pieces would crowd out the EAR and SCOMET text that answers an
  // ordinary dual-use question. It joins when the question asks for it, or when
  // the visitor ticks it.
  return matched.length ? matched : ['SCOMET_INDIA', 'EAR_US'];
}

/** One search. `textForMeaning` is embedded; `words` drives the keyword half. */
export async function searchRules(
  run: Run, opts: { textForMeaning: string; words: string; jurisdictions: string[]; count: number },
): Promise<RuleChunk[]> {
  const embedding = await embedText(run, opts.textForMeaning);
  const { data, error } = await database().rpc('hybrid_search', {
    query_embedding: embedding,
    query_text: opts.words,
    jurisdiction_filter: opts.jurisdictions,
    match_count: opts.count,
  }).abortSignal(run.signal);
  if (error) throw new ToolError('search_failed', `hybrid_search failed (${error.code || 'no code'})`);
  // An answer with no rules behind it sounds just as sure of itself, so finding
  // nothing stops the run. A blocked read also looks like "nothing found" here:
  // that once hid the whole library for three months without one error.
  if (!data?.length) throw new ToolError('no_rules', `0 rules for ${opts.jurisdictions.join(', ')}`);
  return data;
}

/**
 * Search each rule set on its own, then join the results. One shared search
 * makes the sets compete for the same places, so ticking MORE sets gave a WORSE
 * answer. A set with no match is skipped; a failure is not hidden.
 */
export async function searchPerJurisdiction(run: Run, text: string, jurisdictions: string[]): Promise<RuleChunk[]> {
  const count = jurisdictions.length === 1 ? 12 : 8;
  const found = await Promise.all(jurisdictions.map(j =>
    searchRules(run, { textForMeaning: text, words: text, jurisdictions: [j], count }).catch(err => {
      if (err instanceof ToolError && err.code === 'no_rules') return [] as RuleChunk[];
      throw err;
    })));
  const all = found.flat();
  if (!all.length) throw new ToolError('no_rules', `0 rules for ${jurisdictions.join(', ')}`);
  return all;
}

/** Read stored rules again by id, so the page can never supply its own "rule" text. */
export async function rulesById(run: Run, ids: string[]): Promise<RuleChunk[]> {
  const { data, error } = await database().from('regulatory_chunks')
    .select('id, document_name, jurisdiction, category, section, clause_id, content')
    .in('id', ids).abortSignal(run.signal);
  return error ? [] : (data as RuleChunk[]);
}

export const formatRules = (chunks: RuleChunk[]) => chunks
  .map(c => `[Source: ${c.document_name} | Section: ${c.section} | Clause: ${c.clause_id}]\n${c.content}`)
  .join('\n\n');
