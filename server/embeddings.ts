import { GoogleGenAI } from '@google/genai';
import { EMBEDDING_MODEL, EMBEDDING_SIZE, geminiKey } from './config.js';
import { withRetry } from './answerModel.js';
import { ToolError } from './errors.js';
import type { Run } from './run.js';

/** Turn text into the 768 numbers that the rule search compares. */
export async function embedText(run: Run, text: string): Promise<number[]> {
  const ai = new GoogleGenAI({ apiKey: geminiKey() });
  const values = await withRetry(run, async signal => {
    const result = await ai.models.embedContent({
      model: EMBEDDING_MODEL,
      contents: [text],
      config: { outputDimensionality: EMBEDDING_SIZE, abortSignal: signal },
    });
    return result.embeddings?.[0]?.values;
  });
  if (values?.length !== EMBEDDING_SIZE) throw new ToolError('search_failed', 'embedding had the wrong size');
  return values;
}
