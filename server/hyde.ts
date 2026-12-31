import { callModel, isFinal } from './answerModel.js';
import type { Run } from './run.js';

// HyDE ("hypothetical document embedding"): write a short passage that looks
// like the rule we want, then search for rules that resemble it.
const HYDE_SYSTEM = `You are a regulatory document assistant. 
Given a compliance topic, generate a realistic 3-4 sentence excerpt from 
an actual regulatory guideline or control list that would be authoritative 
on that topic. Write it as if it were an excerpt from the real document — 
use formal regulatory language with clause-style numbering where appropriate. 
Do NOT add any explanation or preamble. Output only the excerpt text.`;

export async function hypotheticalRule(run: Run, topic: string): Promise<string> {
  try {
    return (await callModel(run, { system: HYDE_SYSTEM, user: topic, temperature: 0.2 })).trim();
  } catch (err) {
    // No credit or no key: stop now. Anything else: search with the topic itself.
    if (isFinal(err)) throw err;
    return topic;
  }
}
